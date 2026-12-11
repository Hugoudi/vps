/**
 * GET /api/welcome/auto-setup
 *
 * Configura automaticamente a conta do usuário ao entrar pela primeira vez:
 *  1. Busca histórico de contratos do CNPJ no PncpContratoCache
 *  1b. Se cache vazio, busca ativamente no PNCP Search API e popula o cache
 *  2. Extrai keywords do segmento (objeto + CNAE)
 *  3. Salva PncpKeyword automaticamente (ignora limite de plano no onboarding)
 *  4. Detecta concorrentes (outros CNPJs nos mesmos órgãos)
 *  5. Retorna payload completo para o dashboard reveal
 */

import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { trackOnboardingSetup, trackFirstAlert } from "@/lib/funnel-db";
import { extractMarcaModelo } from "@/lib/pncp";
import { syncAtasFromPncpCache } from "@/lib/welcome-sync-atas";
import { fetchCompetitorsFromPNCP } from "@/lib/welcome-competitors";
import { isJunkKeyword } from "@/lib/keyword-filter";
import { KEYWORD_STOPWORDS, isKeywordJunk } from "@/lib/keyword-stopwords";

export const runtime     = "nodejs";
export const maxDuration = 120;

// ── Busca ativa no PNCP Search API ──────────────────────────────────────────

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_V1     = "https://pncp.gov.br/api/pncp/v1";

async function searchContratosByCnpj(cnpj: string, pagina: number, tamPagina = 50, tipoDocumento = "contrato"): Promise<{ items: any[]; total: number }> {
  try {
    const cnpjLimpo = cnpj.replace(/\D/g, "");
    const params = new URLSearchParams({
      q: cnpjLimpo,
      tipos_documento: tipoDocumento,
      ordenacao: "-data",
      pagina: String(pagina),
      tam_pagina: String(tamPagina),
    });
    const res = await fetch(`${PNCP_SEARCH}?${params}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    if (!j) return { items: [], total: 0 };
    return { items: j.items ?? [], total: j.total ?? j.count ?? 0 };
  } catch { return { items: [], total: 0 }; }
}

function pncpContratoUrl(ctrl: string | null | undefined): string | null {
  if (!ctrl) return null;
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}`;
}

// Busca detalhes do contrato via API v1 (retorna numeroControlePncpCompra, fornecedor, processo, etc)
async function fetchContratoDetail(ctrl: string): Promise<any | null> {
  const m = ctrl.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const url = `${PNCP_V1}/orgaos/${m[1]}/contratos/${m[4]}/${parseInt(m[3], 10)}`;
  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(8_000),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch { return null; }
}

// Busca itens da compra (pregão) associada ao contrato — pagina até 5 páginas
async function fetchItensCompra(compraKey: string): Promise<any[] | null> {
  const m = compraKey.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const base = `${PNCP_V1}/orgaos/${m[1]}/compras/${m[4]}/${parseInt(m[3], 10)}/itens`;
  const all: any[] = [];
  try {
    for (let pagina = 1; pagina <= 5; pagina++) {
      const res = await fetch(`${base}?pagina=${pagina}&tamanhoPagina=50`, {
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(8_000),
        next: { revalidate: 3600 },
      });
      if (!res.ok) break;
      const j = await res.json().catch(() => null);
      const pageItems = Array.isArray(j) ? j : (j?.itens ?? j?.data ?? []);
      if (pageItems.length === 0) break;
      all.push(...pageItems);
      if (pageItems.length < 50) break;
    }
    return all.length > 0 ? all : null;
  } catch { return all.length > 0 ? all : null; }
}

async function fetchAndCacheContratosFromPNCP(cnpj: string): Promise<number> {
  console.log(`[fetchAndCache] Buscando contratos para CNPJ ${cnpj}...`);
  const first = await searchContratosByCnpj(cnpj, 1);
  console.log(`[fetchAndCache] Primeira página: ${first.items.length} itens, total: ${first.total}`);

  const totalPages = Math.min(Math.ceil(first.total / 50), 10);
  const extraResults = totalPages > 1
    ? await Promise.allSettled(Array.from({ length: totalPages - 1 }, (_, i) => searchContratosByCnpj(cnpj, i + 2)))
    : [];

  // ATAs e empenhos complementam o perfil: ata mostra fornecimento
  // recorrente, empenho mostra volume real. Menos páginas que contrato
  // porque o objeto tende a repetir o da compra-pai.
  const extras = await Promise.allSettled([
    ...Array.from({ length: 4 }, (_, i) => searchContratosByCnpj(cnpj, i + 1, 50, "ata")),
    ...Array.from({ length: 4 }, (_, i) => searchContratosByCnpj(cnpj, i + 1, 50, "empenho")),
  ]);

  const allItems = [
    ...first.items,
    ...extraResults.flatMap(r => r.status === "fulfilled" ? r.value.items : []),
    ...extras.flatMap(r => r.status === "fulfilled" ? r.value.items : []),
  ];
  if (allItems.length === 0) return 0;

  let inseridos = 0;
  const BATCH_SIZE = 5;
  for (let i = 0; i < allItems.length; i += BATCH_SIZE) {
    const batch = allItems.slice(i, i + BATCH_SIZE);

    // Busca detalhes + itens em paralelo para o lote
    const batchData = await Promise.all(batch.map(async (item) => {
      const numeroControlePNCP = item.numero_controle_pncp;
      if (!numeroControlePNCP) return null;

      const modalidade = item.modalidade_licitacao_nome ?? null;
      const isPregao = modalidade?.toLowerCase().includes("pregão") || modalidade?.toLowerCase().includes("pregao");
      const categoriaObjeto = isPregao ? "ATA" : "CONTRATO";

      // Busca detalhes do contrato via API v1
      const detail = await fetchContratoDetail(numeroControlePNCP);
      const numeroControlePncpCompra = detail?.numeroControlePncpCompra ?? null;
      const nomeFornecedor = detail?.nomeRazaoSocialFornecedor ?? item.nome_razao_social_fornecedor ?? null;
      const numeroContratoEmpenho = detail?.numeroContratoEmpenho ?? null;
      const processo = detail?.processo ?? null;
      const objetoCompleto = detail?.objetoContrato ?? item.description ?? item.title ?? null;

      // Busca itens da compra (pregão) se houver compra associada
      let itensCompra: any[] | null = null;
      let totalItens = 0;
      if (numeroControlePncpCompra) {
        itensCompra = await fetchItensCompra(numeroControlePncpCompra);
        totalItens = itensCompra?.length ?? 0;
      }

      const dataFields = {
        cnpjFornecedor:          cnpj,
        nomeFornecedor:          nomeFornecedor,
        nomeOrgao:               item.orgao_nome ?? null,
        cnpjOrgao:               item.orgao_cnpj ?? null,
        ufOrgao:                 (item.uf ?? "").toUpperCase() || null,
        municipioOrgao:          item.municipio_nome ?? null,
        tipoContratoId:          item.tipo_contrato_id ? Number(item.tipo_contrato_id) : null,
        tipoContratoNome:        item.tipo_contrato_nome ?? null,
        categoriaObjeto:         categoriaObjeto,
        objeto:                  objetoCompleto,
        valorGlobal:             Number(item.valor_global ?? 0) || null,
        dataPublicacao:          item.data_publicacao_pncp ? new Date(item.data_publicacao_pncp) : new Date(),
        dataVigenciaInicio:      item.data_inicio_vigencia ? new Date(item.data_inicio_vigencia) : null,
        dataVigenciaFim:         item.data_fim_vigencia ? new Date(item.data_fim_vigencia) : null,
        urlContrato:             pncpContratoUrl(numeroControlePNCP),
        numeroControlePncpCompra: numeroControlePncpCompra,
        numeroContratoEmpenho:   numeroContratoEmpenho,
        processo:                processo,
        itensCompra:             itensCompra ?? undefined,
        totalItensCompra:        totalItens || undefined,
        itensFetchedAt:          itensCompra ? new Date() : undefined,
      };
      const cleanFields = Object.fromEntries(Object.entries(dataFields).filter(([, v]) => v !== undefined));

      return { numeroControlePNCP, cleanFields };
    }));

    // Faz os upserts do lote
    for (const bd of batchData) {
      if (!bd) continue;
      try {
        await prisma.pncpContratoCache.upsert({
          where: { numeroControlePNCP: bd.numeroControlePNCP },
          update: bd.cleanFields as any,
          create: {
            numeroControlePNCP: bd.numeroControlePNCP,
            ...bd.cleanFields,
          } as any,
        });
        inseridos++;
      } catch { /* ignora duplicados */ }
    }
  }
  return inseridos;
}

// ── Extração de keywords ─────────────────────────────────────────────────────

const STOP_WORDS = new Set([
  "para", "com", "por", "dos", "das", "uma", "que", "seu", "sua",
  "este", "esta", "esse", "essa", "mais", "como", "ate", "sobre",
  "entre", "apos", "bem", "muito", "todo", "toda", "pelo", "pela",
  "nas", "nos", "num", "numa", "nem", "sem", "sob", "nao",
  "aquisicao", "contratacao", "fornecimento", "prestacao",
  "servico", "servicos", "material", "materiais",
  "produto", "produtos", "item", "itens", "contrato",
  "acordo", "termo", "compra", "objeto", "destinado",
  "conforme", "mediante", "sendo", "visando", "referente",
  "relativo", "outros", "outras", "sendo", "serao",
  // E1: stop words adicionais — palavras genéricas de órgão/contexto
  "municipal", "estadual", "federal", "publica", "publico",
  "secretaria", "prefeitura", "municipio", "universidade",
  "orgao", "orgaos", "entidade", "setor", "setores",
  "departamento", "diretoria", "administracao", "regiao",
  "distrito", "governo", "estado", "cidade", "brasileiro",
  "nacional", "geral", "especial", "executivo", "legislativo",
  "valor", "mensal", "anual", "trimestral", "semestral",
  "instalacao", "implantacao", "desenvolvimento", "execucao",
  "realizacao", "contratacao", "aquisicao", "locação",
  "prazo", "vigencia", "meses", "dias", "anos",
  "clausula", "condicoes", "condicao", "requisitos", "requisito",
  // E1: palavras que aparecem em boilerplate de registro de preços
  "futura", "futuro", "eventual", "eventuais",
  "registro", "precos", "preco", "preços", "preço",
  "formacao", "formação", "formalizacao", "formalização",
  "ata", "termo", "aditamento", "aditivo",
  "atendimento", "necessidade", "necessidades",
  "secretarias", "administracao", "publica", "publico",
  "municipios", "municipais", "estaduais", "federais",
  // E1: verbos/infinitivos que não são produtos
  "atender", "visando", "objetivando", "destinado", "destinada",
  "contribuir", "possibilitar", "garantir", "assegurar",
  "promover", "realizar", "executar", "fornecer",
  // E1: termos jurídicos/administrativos genéricos
  "clausula", "clausulas", "artigo", "artigos", "paragrafo",
  "inciso", "alinea", "lei", "decreto", "portaria",
  "resolucao", "deliberacao", "despacho",
]);
// Stopwords compartilhadas (boilerplate PNCP + termos administrativos)
for (const w of KEYWORD_STOPWORDS) STOP_WORDS.add(w);

// E1: mapa CNAE → keywords semânticas (segmento real do fornecedor)
const CNAE_KEYWORD_MAP: Record<string, string[]> = {
  // Saúde
  "1":    ["medicamento", "farmaco", "farmaceutico", "insumo hospitalar"],
  "86":   ["saude", "hospitalar", "medico", "enfermagem", "clinica"],
  "8690": ["saude", "medico", "clinica", "exame"],
  "4771": ["farmacia", "medicamento", "cosmetico", "higiene"],
  // Tecnologia
  "62":   ["software", "sistema", "tecnologia", "ti", "desenvolvimento"],
  "6201": ["software", "sistema", "aplicacao", "programa"],
  "6202": ["consultoria ti", "tecnologia", "sistema"],
  "6311": ["hospedagem", "data center", "nuvem", "infraestrutura"],
  // Construção
  "41":   ["construcao", "obra", "engenharia", "civil"],
  "4120": ["construcao", "edificacao", "obra"],
  "42":   ["infraestrutura", "pavimentacao", "obra", "engenharia"],
  "43":   ["acabamento", "instalacao", "reforma", "manutencao predial"],
  // Alimentação
  "10":   ["alimento", "alimenticio", "nutricao"],
  "109":  ["alimento", "laticinio", "carnes", "padaria"],
  "4721": ["alimento", "supermercado", "mercearia"],
  "56":   ["alimentacao", "refeicao", "cantina", "restaurantes"],
  "5620": ["cantina", "refeicao", "alimentacao escolar"],
  // Limpeza
  "81":   ["limpeza", "higiene", "conservacao", "predial"],
  "8121": ["limpeza", "conservacao predial", "faxina"],
  // Transporte
  "49":   ["transporte", "frota", "logistica", "frete"],
  "4930": ["transporte", "frota", "logistica"],
  // Segurança
  "80":   ["seguranca", "vigilancia", "monitoramento"],
  "8020": ["vigilancia", "seguranca", "guarda"],
  // Mobiliário
  "31":   ["movel", "mobiliario", "estofado"],
  "3101": ["movel", "mobiliario", "madeira"],
  // Papel/escritório
  "17":   ["papel", "papelaria", "embalagem"],
  "4761": ["papelaria", "escritorio", "suprimento"],
  // Equipamentos médicos
  "3250": ["equipamento medico", "aparelho hospitalar", "ortopedia"],
  // Eletroeletrônicos
  "26":   ["eletronico", "equipamento", "tecnologia"],
  "27":   ["eletrico", "equipamento", "iluminacao"],
  // Vestuário
  "14":   ["vestuario", "uniforme", "roupa"],
  "1412": ["uniforme", "vestuario", "trabalho"],
  // Combustível
  "4730": ["combustivel", "gasolina", "diesel"],
  "19":   ["combustivel", "derivado petroleo"],
};

// E1: sinônimos para normalizar keywords
const SYNONYMS: Record<string, string> = {
  "medicamentos": "medicamento",
  "farmacos": "farmaco",
  "servicos": "servico",
  "materiais": "material",
  "produtos": "produto",
  "itens": "item",
  "obras": "obra",
  "construcoes": "construcao",
  "alimentos": "alimento",
  "equipamentos": "equipamento",
  "moveis": "movel",
  "uniformes": "uniforme",
  "transportes": "transporte",
  "limpezas": "limpeza",
  "segurancas": "seguranca",
};

function extractKeywords(objects: string[], cnae?: string | null): string[] {
  const normalize = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ");

  const wordCount = new Map<string, number>();

  // E1: 1. Frequência de palavras nos objetos (com normalização de sinônimos)
  // Construído ANTES das keywords de CNAE para permitir a interseção abaixo.
  for (const text of objects) {
    const words = normalize(text)
      .split(/\s+/)
      .filter((w) => w.length >= 5 && !STOP_WORDS.has(w) && !isKeywordJunk(w) && !/^\d+$/.test(w));
    for (const word of words) {
      const norm = SYNONYMS[word] ?? word;
      wordCount.set(norm, (wordCount.get(norm) || 0) + 1);
    }
  }

  // E1: 2. Extrair keywords do CNAE (mais semântico)
  const cnaeKeywords = new Set<string>();
  if (cnae) {
    const cnaeNorm = cnae.toLowerCase().trim();
    const cnaeCode = cnaeNorm.match(/^(\d{2,4})/)?.[1] ?? "";
    // Tabela por código específico
    if (CNAE_KEYWORD_MAP[cnaeCode]) {
      CNAE_KEYWORD_MAP[cnaeCode].forEach((k) => cnaeKeywords.add(k));
    }
    // Tabela por classe (2 dígitos)
    const cnaeClass = cnaeCode.slice(0, 2);
    if (CNAE_KEYWORD_MAP[cnaeClass]) {
      CNAE_KEYWORD_MAP[cnaeClass].forEach((k) => cnaeKeywords.add(k));
    }
    // Palavras da descrição do CNAE (fallback) — SÓ entram se também
    // aparecerem nos objetos dos contratos históricos (interseção).
    // Isso evita termos de atividade econômica ("varejista", "congêneres")
    // que nunca aparecem em objetos de licitação.
    const cnaeWords = normalize(cnae)
      .split(/\s+/)
      .filter((w) => w.length >= 5 && !STOP_WORDS.has(w))
      .slice(0, 3);
    cnaeWords.forEach((w) => {
      const norm = SYNONYMS[w] ?? w;
      if ((wordCount.get(norm) ?? 0) > 0) cnaeKeywords.add(norm);
    });
  }

  // E1: 3. Combina: keywords do CNAE têm prioridade, depois frequência nos objetos.
  // Palavras repetidas (>=2 ocorrências) vêm primeiro — tokens de OCR/lixo
  // aparecem uma vez só e ficam como fallback.
  const sortedWords = Array.from(wordCount.entries()).sort((a, b) => b[1] - a[1]);
  const repeated = sortedWords.filter(([, c]) => c >= 2);
  const singles  = sortedWords.filter(([, c]) => c === 1);
  const top = [...repeated, ...singles].slice(0, 5).map(([w]) => w);

  // Adiciona keywords do CNAE no topo (se ainda não estão)
  const result: string[] = [];
  for (const k of cnaeKeywords) {
    if (!result.includes(k) && result.length < 5) result.push(k);
  }
  for (const w of top) {
    if (!result.includes(w) && result.length < 7) result.push(w);
  }

  return result.slice(0, 7);
}

// ── Handler ──────────────────────────────────────────────────────────────────

export async function GET() {
  const user = await getCurrentUser();
  if (!user?.organizationId) {
    // Retorna dados vazios se não autenticado (página pública)
    return NextResponse.json({ 
      empty: true, 
      reason: "no_auth",
      message: "Sessão não encontrada - continuando sem dados"
    });
  }

  const orgId = user.organizationId;

  // Pega CNPJ: primeiro tenta Organization.cnpj, senão Company.cnpj
  const [org, company] = await Promise.all([
    prisma.organization.findUnique({
      where:  { id: orgId },
      select: { cnpj: true, razaoSocial: true, name: true, onboardingUf: true },
    }),
    prisma.company.findFirst({
      where:   { organizationId: orgId },
      select:  { cnpj: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const cnpjRaw = (org?.cnpj || company?.cnpj || "").replace(/\D/g, "");
  const cnpj    = cnpjRaw.length >= 14 ? cnpjRaw : null;
  const empresa = org?.razaoSocial || org?.name || company?.name || "";

  if (!cnpj) {
    return NextResponse.json({ empty: true, reason: "no_cnpj", empresa });
  }

  // Busca histórico de contratos no cache local (rápido, sem chamar PNCP)
  const since    = new Date(Date.now() - 730 * 24 * 60 * 60 * 1000);
  let contratos = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: cnpj,
      dataPublicacao: { gte: since },
    },
    select: {
      objeto:                  true,
      valorGlobal:             true,
      nomeOrgao:               true,
      ufOrgao:                 true,
      cnpjOrgao:               true,
      cnaeFornecedor:          true,
      cnaeDescricaoFornecedor: true,
      segmento:                true,
      dataPublicacao:          true,
      categoriaObjeto:         true,
      numeroControlePNCP:      true,
      dataVigenciaInicio:      true,
      dataVigenciaFim:         true,
      totalItensCompra:        true,
      urlContrato:             true,
      numeroControlePncpCompra: true,
    },
    orderBy: { dataPublicacao: "desc" },
    take: 200,
  });

  if (contratos.length === 0) {
    // Cache vazio — busca ativamente no PNCP Search API e popula o cache
    console.log(`[auto-setup] Cache vazio para CNPJ ${cnpj}, buscando no PNCP...`);
    const importados = await fetchAndCacheContratosFromPNCP(cnpj);
    console.log(`[auto-setup] Importados ${importados} contratos do PNCP`);
    if (importados === 0) {
      console.log(`[auto-setup] Nenhum contrato encontrado no PNCP para ${cnpj}`);
      return NextResponse.json({ empty: true, reason: "no_history", cnpj, empresa });
    }
    // Re-busca no cache agora populado
    contratos = await prisma.pncpContratoCache.findMany({
      where: {
        cnpjFornecedor: cnpj,
        dataPublicacao: { gte: since },
      },
      select: {
        objeto:                  true,
        valorGlobal:             true,
        nomeOrgao:               true,
        ufOrgao:                 true,
        cnpjOrgao:               true,
        cnaeFornecedor:          true,
        cnaeDescricaoFornecedor: true,
        segmento:                true,
        dataPublicacao:          true,
        categoriaObjeto:         true,
        numeroControlePNCP:      true,
        dataVigenciaInicio:      true,
        dataVigenciaFim:         true,
        totalItensCompra:        true,
        urlContrato:             true,
        numeroControlePncpCompra: true,
      },
      orderBy: { dataPublicacao: "desc" },
      take: 200,
    });
    if (contratos.length === 0) {
      return NextResponse.json({ empty: true, reason: "no_history", cnpj, empresa });
    }
  }

  // Stats
  const valorTotal = contratos.reduce((s: number, c: any) => s + (c.valorGlobal || 0), 0);
  const orgaos     = [...new Set(contratos.map((c: any) => c.nomeOrgao).filter(Boolean))] as string[];
  const cnae       = contratos.find((c: any) => c.cnaeDescricaoFornecedor)?.cnaeDescricaoFornecedor;

  // Extrai keywords — dedup por compra: empenhos/atas repetem o objeto
  // do contrato-pai e inflariam a frequência. Uma palavra conta 1x por
  // compra distinta → "aparece em N compras" = recorrência real.
  const seenCompra = new Set<string>();
  const objects = contratos
    .filter((c: any) => {
      const key = c.numeroControlePncpCompra || `obj:${(c.objeto || "").toLowerCase().slice(0, 120)}`;
      if (seenCompra.has(key)) return false;
      seenCompra.add(key);
      return !!c.objeto;
    })
    .map((c: any) => c.objeto);
  const keywords = extractKeywords(objects, cnae);

  // Salva keywords (ignora limites de plano no onboarding)
  const existing    = await prisma.pncpKeyword.findMany({
    where:  { organizationId: orgId },
    select: { keyword: true },
  });
  const existingSet  = new Set(existing.map((k: any) => k.keyword.toLowerCase()));
  // Filtro anti-ruído: stopwords genéricas que matchariam milhares de
  // editais irrelevantes ("aquisição", "conforme", "material de consumo")
  const newKeywords  = keywords.filter((k) => !existingSet.has(k.toLowerCase()) && !isJunkKeyword(k));

  if (newKeywords.length > 0) {
    await prisma.pncpKeyword.createMany({
      data:            newKeywords.map((k) => ({
        organizationId: orgId,
        keyword: k,
        uf: null, // nacional — UF é escolha explícita, não herdada do cadastro
      })),
      skipDuplicates:  true,
    });
  }

  // Detecta concorrentes — busca fornecedores de TI nas mesmas compras/ATAs
  const empresaCnae = contratos.find((c: any) => c.cnaeFornecedor)?.cnaeFornecedor ?? undefined;

  const comprasKeys = [...new Set(
    contratos.map((c: any) => c.numeroControlePncpCompra).filter(Boolean)
  )] as string[];

  let concorrentes: any[] = [];
  try {
    concorrentes = await fetchCompetitorsFromPNCP(comprasKeys, cnpj, empresaCnae);
  } catch {
    // Falha silenciosa — concorrentes são complementares
  }

  // Busca TODOS os contratos/ATAs/homologações do CNPJ (sem limitar a 5)
  const todosContratos = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: cnpj,
      dataPublicacao: { gte: since },
    },
    select: {
      id:                      true,
      objeto:                  true,
      valorGlobal:             true,
      nomeOrgao:               true,
      ufOrgao:                 true,
      municipioOrgao:          true,
      categoriaObjeto:         true,
      numeroControlePNCP:      true,
      numeroContratoEmpenho:   true,
      processo:                true,
      nomeFornecedor:          true,
      dataPublicacao:          true,
      dataVigenciaInicio:      true,
      dataVigenciaFim:         true,
      totalItensCompra:        true,
      itensCompra:             true,
      urlContrato:             true,
      tipoContratoNome:        true,
    },
    orderBy: { dataPublicacao: "desc" },
    take: 500,
  });

  // Busca empenhos das ATAs da organização
  const orgAtas = await prisma.ata.findMany({
    where: { proposal: { bid: { organizationId: orgId } } },
    select: { id: true },
  });
  const orgAtaIds = orgAtas.map((a: any) => a.id);

  const todosEmpenhos = await prisma.commitment.findMany({
    where: { ataId: { in: orgAtaIds } },
    select: {
      id: true,
      numero: true,
      data: true,
      obs: true,
      status: true,
      ata: { select: { numero: true, secretaria: true, departamento: true, proposal: { select: { bid: { select: { orgao: true, title: true, description: true } } } } } },
      commitmentItem: { select: { quantity: true, valorTotal: true, valorUnitario: true, ataItem: { select: { valorUnitario: true, marca: true, modelo: true, quantidadeContratada: true, bidItem: { select: { description: true, unit: true } } } } } },
    },
    orderBy: { data: "desc" },
    take: 500,
  });

  // Top 5 ATAs recentes para exibir como resumo
  const atasRecentes = todosContratos
    .filter((c: any) => c.categoriaObjeto === "ATA")
    .slice(0, 5)
    .map((c: any) => ({
      orgao:         c.nomeOrgao ?? "Órgão",
      uf:            c.ufOrgao ?? "",
      objeto:        c.objeto?.substring(0, 120) ?? "",
      valor:         c.valorGlobal ?? 0,
      totalItens:    c.totalItensCompra ?? 0,
      dataPublicacao: c.dataPublicacao?.toISOString() ?? null,
      vigenciaInicio: c.dataVigenciaInicio?.toISOString() ?? null,
      vigenciaFim:    c.dataVigenciaFim?.toISOString() ?? null,
      url:           c.urlContrato ?? null,
    }));

  // Mapeia todos os contratos para o frontend com dados completos
  const todosContratosFront = todosContratos.map((c: any) => {
    // Parse dos itens de compra (JSON salvo no cache)
    let itens: any[] = [];
    try {
      itens = typeof c.itensCompra === "string" ? JSON.parse(c.itensCompra) : (c.itensCompra ?? []);
    } catch { itens = []; }

    // Extrai marca/modelo de cada item e do objeto
    const itensDetalhados = itens.map((item: any) => {
      const { marca, modelo } = extractMarcaModelo(item.descricao ?? "");
      return {
        numeroItem:     item.numeroItem ?? null,
        descricao:      item.descricao ?? "",
        marca:          marca,
        modelo:         modelo,
        valorUnitario:  item.valorUnitarioEstimado ?? item.valorUnitario ?? null,
        valorTotal:     item.valorTotal ?? null,
        quantidade:     item.quantidade ?? null,
        unidadeMedida:  item.unidadeMedida ?? null,
        situacao:       item.situacaoCompraItemNome ?? null,
        materialOuServico: item.materialOuServicoNome ?? null,
      };
    });

    const { marca: marcaObj, modelo: modeloObj } = extractMarcaModelo(c.objeto ?? "");

    return {
      id:              c.id,
      orgao:           c.nomeOrgao ?? "Órgão",
      uf:              c.ufOrgao ?? "",
      municipio:       c.municipioOrgao ?? "",
      objeto:          c.objeto ?? "",
      valor:           c.valorGlobal ?? 0,
      tipo:            c.categoriaObjeto === "ATA" ? "ATA" : (c.tipoContratoNome ?? "Contrato"),
      modalidade:      "",
      numeroContrato:  c.numeroContratoEmpenho ?? null,
      processo:        c.processo ?? null,
      fornecedor:      c.nomeFornecedor ?? null,
      totalItens:      c.totalItensCompra ?? 0,
      itens:           itensDetalhados,
      marcaPrincipal:  marcaObj,
      modeloPrincipal: modeloObj,
      dataPublicacao:  c.dataPublicacao?.toISOString() ?? null,
      vigenciaInicio:  c.dataVigenciaInicio?.toISOString() ?? null,
      vigenciaFim:     c.dataVigenciaFim?.toISOString() ?? null,
      url:             c.urlContrato ?? null,
      numeroControlePNCP: c.numeroControlePNCP ?? null,
    };
  });

  const totalAtas = todosContratos.filter((c: any) => c.categoriaObjeto === "ATA").length;
  const totalContratos = todosContratos.length - totalAtas;

  // Sincroniza ATAs do usuário (cria Bid → Proposal → Ata → AtaItem)
  let atasSync = { criadas: 0, atualizadas: 0, itens: 0 };
  try {
    const syncResult = await syncAtasFromPncpCache(orgId, cnpj);
    atasSync = {
      criadas: syncResult.atasCriadas,
      atualizadas: syncResult.atasAtualizadas,
      itens: syncResult.itensCriados,
    };
    console.log(`[auto-setup] ATAs sincronizadas: ${atasSync.criadas} criadas, ${atasSync.atualizadas} atualizadas, ${atasSync.itens} itens`);
  } catch (syncErr: any) {
    console.warn(`[auto-setup] Erro ao sincronizar ATAs: ${syncErr?.message ?? "erro"}`);
  }

  // Tracking de funil: onboarding completado + primeiro alerta
  if (user.organizationId) {
    trackOnboardingSetup(user.organizationId, user.id).catch(() => {});
    if (newKeywords.length > 0) {
      trackFirstAlert(user.organizationId, newKeywords[0]).catch(() => {});
    }
  }

  // Mapeia cada contrato pro registro interno (Ata/Bid da org) — o card do
  // /welcome abre a página interna do empenho/ata, não o PNCP externo.
  const ctrls = todosContratosFront.map((c: any) => c.numeroControlePNCP).filter(Boolean);
  if (ctrls.length) {
    const [orgBids, orgAtas] = await Promise.all([
      prisma.bid.findMany({
        where: { organizationId: orgId, pncpControle: { in: ctrls } },
        select: { id: true, pncpControle: true },
      }),
      prisma.ata.findMany({
        where: { pncpControle: { in: ctrls }, proposal: { bid: { organizationId: orgId } } },
        select: { id: true, pncpControle: true },
      }),
    ]);
    const bidByCtrl = new Map(orgBids.map((b: any) => [b.pncpControle, b.id]));
    const ataByCtrl = new Map(orgAtas.map((a: any) => [a.pncpControle, a.id]));
    for (const c of todosContratosFront as any[]) {
      const ctrl = c.numeroControlePNCP;
      if (!ctrl) continue;
      const ataId = ataByCtrl.get(ctrl);
      const bidId = bidByCtrl.get(ctrl);
      c.internalPath = ataId ? `/atas/${ataId}` : bidId ? `/bids/${bidId}` : null;
    }
  }

  return NextResponse.json({
    ok:      true,
    cnpj,
    empresa,
    stats: {
      contratos:             todosContratos.length,
      atas:                  totalAtas,
      contratosReais:        totalContratos,
      valorTotal:            Math.round(valorTotal),
      orgaos:                orgaos.length,
      keywordsConfiguradas:  newKeywords.length + existingSet.size,
      empenhos:              todosEmpenhos.length,
      atasSincronizadas:     atasSync.criadas + atasSync.atualizadas,
      itensSincronizados:    atasSync.itens,
    },
    keywords,
    keywordsNovas:  newKeywords.length,
    orgaos:         orgaos.slice(0, 5),
    concorrentes,
    atasRecentes,
    todosContratos: todosContratosFront,
    todosEmpenhos,
  });
}


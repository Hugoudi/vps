/**
 * lib/nicho.ts — Raio-X do Nicho / Mercado Regional
 *
 * Ferramenta de prospecção: dado um CNAE, CNPJ ou texto livre + UF/cidade,
 * devolve o panorama do mercado público daquele segmento na região:
 *
 *  - resumo: nº de contratos, valor total, ticket médio, órgãos e fornecedores
 *  - órgãos: quem compra, quanto compra e quando foi a última compra
 *  - fornecedores: quem vende hoje (concorrência do prospect)
 *  - produtos: itens com faixa de preço praticada (min/mediana/máx)
 *  - porMes: sazonalidade do volume
 *  - abertas: licitações em andamento casadas com o nicho
 *
 * Uso típico de prospecção: "você vende material de construção? Na sua UF o
 * governo comprou R$ 2,3M disso em 12 meses, desses órgãos, desses concorrentes."
 */
import { prisma } from "@/lib/db";
import { normalizeCidadeNome } from "@/lib/cidades";
import { fetchPcaUnits, fetchPcaItems, buildPcaUrl } from "@/lib/pncp";

// ── tipos ────────────────────────────────────────────────────────────────────

export interface NichoParams {
  q: string;                 // CNAE ("47.11-3/02"), CNPJ ou texto livre
  uf?: string | null;
  cidade?: string | null;
  meses?: number;            // janela histórica (padrão 12)
}

export interface NichoOrgao {
  nome: string; municipio: string | null; uf: string | null;
  compras: number; valorTotal: number; ultimaCompra: string | null;
}
export interface NichoFornecedor {
  cnpj: string | null; nome: string | null; cnae: string | null;
  vitorias: number; valorTotal: number; ufs: string[];
}
export interface NichoProduto {
  descricao: string; unidade: string | null;
  amostras: number; minimo: number; mediana: number; maximo: number;
}
export interface NichoMes { mes: string; contratos: number; valorTotal: number }
export interface NichoAberta {
  id: string; objeto: string; orgaoNome: string; municipio: string | null;
  uf: string | null; valorEstimado: number | null;
  dataEncerramento: string | null; modalidade: string | null;
}
export interface NichoPcaItem {
  descricao: string; valorTotal: number; dataDesejada: string | null;
  quantidade: number | null; unidade: string | null; categoria: string | null;
}
export interface NichoPcaOrgao {
  orgaoNome: string; orgaoCnpj: string; pcaUrl: string;
  totalPlanejado: number; itens: NichoPcaItem[];
}
export interface NichoPublicacao {
  objeto: string; orgaoNome: string; municipio: string | null; uf: string | null;
  valorEstimado: number | null; dataPublicacao: string | null;
  encerramento: string | null; modalidade: string | null; url: string | null;
  naCidade: boolean;
}
export interface NichoProspecto {
  cnpj: string; razaoSocial: string | null; nomeFantasia: string | null;
  uf: string | null; municipio: string | null;
  cnae: string | null; cnaeDescricao: string | null;
}

export interface NichoResult {
  query: string; modo: "CNAE" | "CNPJ" | "TEXTO";
  uf: string | null; cidade: string | null; meses: number;
  prospecto: NichoProspecto | null;
  resumo: {
    contratos: number; valorTotal: number; ticketMedio: number;
    orgaos: number; fornecedores: number;
  };
  orgaos: NichoOrgao[];
  fornecedores: NichoFornecedor[];
  produtos: NichoProduto[];
  porMes: NichoMes[];
  abertas: NichoAberta[];
  pca: NichoPcaOrgao[];
  licitacoes: { total: number; valorTotal: number; naCidade: number; itens: NichoPublicacao[] };
  cobertura: { contratosCache: number; publicacoesPncp: number };
}

// ── helpers ──────────────────────────────────────────────────────────────────

const digits = (s: string) => s.replace(/\D/g, "");
const norm = (s: string) => normalizeCidadeNome(s);
const stop = new Set(["de","da","do","das","dos","e","em","para","com","a","o","as","os","um","uma","no","na"]);

function tokens(s: string): string[] {
  return norm(s).split(" ").filter((t) => t.length >= 3 && !stop.has(t));
}

function detectModo(q: string): "CNAE" | "CNPJ" | "TEXTO" {
  const d = digits(q);
  if (d.length === 14) return "CNPJ";
  // CNAE: "4711-3/02", "4711302", "4711" ou prefixo — dígitos com máscara opcional
  if (/^\d{4}-?\d\/?\d{2}$/.test(q.trim()) || (d.length >= 4 && d.length <= 7 && /^\d[\d\-/]*$/.test(q.trim()))) return "CNAE";
  return "TEXTO";
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

type CacheRow = {
  numeroControlePNCP: string; dataPublicacao: Date | null; cnpjFornecedor: string | null;
  nomeFornecedor: string | null; cnaeFornecedor: string | null; cnaeDescricaoFornecedor: string | null;
  cnpjOrgao: string | null; nomeOrgao: string | null; ufOrgao: string | null; municipioOrgao: string | null;
  objeto: string | null; valorGlobal: number | null; segmento: string | null; categoriaObjeto: string | null;
};

// CNAE → termos genéricos que não devem virar keyword de matching PCA
const PCA_TOKENS_BANIDOS = new Set([
  "aquisicao", "contratacao", "registro", "preco", "precos", "servico", "servicos",
  "fornecimento", "empresa", "especializada", "futura", "eventual", "visando",
  "atendimento", "necessidade", "necessidades", "objeto", "item", "itens",
  "destinado", "destinados", "destinada", "suprimento", "geral", "diversos",
]);

async function resolveProspecto(cnpj: string): Promise<NichoProspecto | null> {
  const headers = { Accept: "application/json", "User-Agent": "LiciteAgora/1.0" };
  try {
    const res = await fetch(`https://publica.cnpj.ws/cnpj/${cnpj}`, { headers, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const j = await res.json();
      const est = j.estabelecimento;
      return {
        cnpj,
        razaoSocial: j.razao_social ?? null,
        nomeFantasia: est?.nome_fantasia ?? null,
        uf: est?.estado?.sigla ?? null,
        municipio: est?.cidade?.nome ?? null,
        cnae: est?.atividade_principal?.id ?? null,
        cnaeDescricao: est?.atividade_principal?.descricao ?? null,
      };
    }
  } catch {}
  try {
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { headers, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const j = await res.json();
      if (j.message) return null;
      return {
        cnpj,
        razaoSocial: j.razao_social ?? null,
        nomeFantasia: j.nome_fantasia ?? null,
        uf: j.uf ?? null,
        municipio: j.municipio ?? null,
        cnae: j.cnae_fiscal ? String(j.cnae_fiscal) : null,
        cnaeDescricao: j.cnae_fiscal_descricao ?? null,
      };
    }
  } catch {}
  return null;
}

/** Extrai as keywords dominantes dos objetos casados (para matching de PCA). */
function deriveKeywords(match: CacheRow[], max = 8): string[] {
  const freq = new Map<string, number>();
  for (const r of match) {
    for (const t of tokens(`${r.objeto ?? ""} ${r.categoriaObjeto ?? ""}`)) {
      if (PCA_TOKENS_BANIDOS.has(t) || /^\d+$/.test(t)) continue;
      freq.set(t, (freq.get(t) ?? 0) + 1);
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .filter(([, n]) => n >= 2)
    .slice(0, max)
    .map(([t]) => t);
}

// ── query principal ──────────────────────────────────────────────────────────

export async function searchNicho(params: NichoParams): Promise<NichoResult> {
  const q = params.q.trim();
  const meses = Math.min(Math.max(params.meses ?? 12, 1), 36);
  const modo = detectModo(q);
  const desde = new Date();
  desde.setMonth(desde.getMonth() - meses);

  // Modo CNPJ (prospecção): resolve o prospect na Receita e deriva CNAE + região.
  // O relatório analisa o NICHO dele na região dele — não só os contratos dele.
  let prospecto: NichoProspecto | null = null;
  if (modo === "CNPJ") prospecto = await resolveProspecto(digits(q));

  const uf = (params.uf?.toUpperCase() ?? null) ?? prospecto?.uf ?? null;
  const cidade = (params.cidade ?? null) ?? prospecto?.municipio ?? null;
  const cidadeNorm = cidade ? norm(cidade) : null;

  // Em modo CNPJ, a análise de mercado usa o CNAE do prospect
  const prospectCnpj = modo === "CNPJ" ? digits(q) : null;
  const qDigits = modo === "CNPJ" ? digits(prospecto?.cnae ?? "") : digits(q);
  const modoMatch = modo === "CNPJ" && qDigits.length >= 4 ? "CNAE" : modo;

  // 1. Candidatos no recorte UF + janela (filtro fino em JS — normalização/acentos)
  const cacheRows = await prisma.$queryRawUnsafe<CacheRow[]>(`
    SELECT "numeroControlePNCP","dataPublicacao","cnpjFornecedor","nomeFornecedor",
           "cnaeFornecedor","cnaeDescricaoFornecedor","cnpjOrgao","nomeOrgao","ufOrgao",
           "municipioOrgao","objeto","valorGlobal","segmento","categoriaObjeto"
    FROM "PncpContratoCache"
    WHERE "dataPublicacao" >= $1
      ${uf ? 'AND "ufOrgao" = $2' : ""}
  `, ...([desde, ...(uf ? [uf] : [])] as unknown[]));

  const tk = tokens(q);

  const match = cacheRows.filter((r) => {
    // cidade filtra só no modo TEXTO — em CNAE/CNPJ o recorte é a UF inteira
    // (a cidade do prospect é destacada via "órgãos da cidade" na UI)
    if (modoMatch === "TEXTO" && cidadeNorm && norm(r.municipioOrgao ?? "") !== cidadeNorm) return false;
    if (modoMatch === "CNPJ") return digits(r.cnpjFornecedor ?? "") === prospectCnpj;
    if (modoMatch === "CNAE") return digits(r.cnaeFornecedor ?? "").startsWith(qDigits);
    const hay = norm(`${r.objeto ?? ""} ${r.segmento ?? ""} ${r.categoriaObjeto ?? ""}`);
    return tk.every((t) => hay.includes(t));
  });

  // 2. Resumo
  const valorTotal = match.reduce((s, r) => s + (r.valorGlobal ?? 0), 0);
  const resumo = {
    contratos: match.length,
    valorTotal,
    ticketMedio: match.length ? valorTotal / match.length : 0,
    orgaos: new Set(match.map((r) => r.nomeOrgao).filter(Boolean)).size,
    fornecedores: new Set(match.map((r) => r.cnpjFornecedor).filter(Boolean)).size,
  };

  // 3. Órgãos compradores
  const orgMap = new Map<string, NichoOrgao>();
  for (const r of match) {
    const key = r.nomeOrgao ?? "?";
    const o = orgMap.get(key) ?? { nome: key, municipio: r.municipioOrgao, uf: r.ufOrgao, compras: 0, valorTotal: 0, ultimaCompra: null };
    o.compras++;
    o.valorTotal += r.valorGlobal ?? 0;
    const d = r.dataPublicacao?.toISOString() ?? null;
    if (d && (!o.ultimaCompra || d > o.ultimaCompra)) o.ultimaCompra = d;
    orgMap.set(key, o);
  }
  const orgaos = [...orgMap.values()].sort((a, b) => b.valorTotal - a.valorTotal).slice(0, 20);

  // 4. Fornecedores (concorrência do prospect)
  const forMap = new Map<string, NichoFornecedor>();
  for (const r of match) {
    if (!r.cnpjFornecedor) continue;
    const f = forMap.get(r.cnpjFornecedor) ?? {
      cnpj: r.cnpjFornecedor, nome: r.nomeFornecedor, cnae: r.cnaeFornecedor,
      vitorias: 0, valorTotal: 0, ufs: [],
    };
    f.vitorias++;
    f.valorTotal += r.valorGlobal ?? 0;
    if (r.ufOrgao && !f.ufs.includes(r.ufOrgao)) f.ufs.push(r.ufOrgao);
    forMap.set(r.cnpjFornecedor, f);
  }
  const fornecedores = [...forMap.values()].sort((a, b) => b.valorTotal - a.valorTotal).slice(0, 20);

  // 5. Sazonalidade por mês
  const mesMap = new Map<string, NichoMes>();
  for (const r of match) {
    if (!r.dataPublicacao) continue;
    const mes = r.dataPublicacao.toISOString().slice(0, 7);
    const m = mesMap.get(mes) ?? { mes, contratos: 0, valorTotal: 0 };
    m.contratos++;
    m.valorTotal += r.valorGlobal ?? 0;
    mesMap.set(mes, m);
  }
  const porMes = [...mesMap.values()].sort((a, b) => a.mes.localeCompare(b.mes));

  // 6. Produtos com faixa de preço — itens dos fornecedores do nicho (CNAE/CNPJ)
  //    ou itens que batem o texto (TEXTO).
  const produtos = await produtosDoNicho(modo, q, qDigits, tk, [...forMap.keys()], uf, cidadeNorm, desde);

  // 7. Licitações abertas casadas com o nicho
  const pcaKeywords = [
    ...new Set([
      ...(modoMatch === "TEXTO" ? tk : []),
      ...tokens(prospecto?.cnaeDescricao ?? ""),
      ...(modoMatch !== "TEXTO" ? deriveKeywords(match) : []),
    ]),
  ].filter((t) => !PCA_TOKENS_BANIDOS.has(t) && !/^\d+$/.test(t)).slice(0, 10);
  const abertasTk = modoMatch === "TEXTO" ? tk : pcaKeywords.slice(0, 4);
  const abertasCatalogo = await licitacoesAbertas(
    abertasTk, uf, cidadeNorm, modoMatch === "TEXTO",
  );

  // 7b. Licitações publicadas no PNCP — fonte VIVA por UF.
  //     O cache de contratos só guarda contratos/atas assinadas coletadas por
  //     CNPJ de fornecedor (esparsa por região). O /api/search/ do PNCP faz
  //     full-text + filtro de UF server-side sobre TODAS as publicações —
  //     é o que responde "quantas licitações houve no nicho na região".
  const licitacoes = { total: 0, valorTotal: 0, naCidade: 0, itens: [] as NichoPublicacao[] };
  const abertasVivas: NichoAberta[] = [];
  if (uf) {
    let pubs = await searchPncpPublicacoes(qBuscaPncp(modoMatch, q, pcaKeywords), uf, desde);
    // Se o par de keywords do CNAE ficar estreito demais, alarga pro token dominante
    if (pubs.itens.length < 10 && modoMatch !== "TEXTO" && pcaKeywords.length > 1) {
      const broad = await searchPncpPublicacoes(pcaKeywords[0], uf, desde);
      if (broad.itens.length > pubs.itens.length) pubs = broad;
    }
    licitacoes.total = pubs.total;
    const agora = Date.now();
    const abertasSeen = new Set(abertasCatalogo.map((a) => norm(`${a.objeto}|${a.orgaoNome}`)));

    for (const p of pubs.itens) {
      licitacoes.itens.push({
        objeto: p.objeto,
        orgaoNome: p.orgaoNome,
        municipio: p.municipio,
        uf: p.uf ?? uf,
        valorEstimado: p.valorEstimado,
        dataPublicacao: p.dataPublicacao,
        encerramento: p.encerramento,
        modalidade: p.modalidade,
        url: p.url,
        naCidade: !!(cidadeNorm && p.municipio && norm(p.municipio) === cidadeNorm),
      });
      // aberta = encerramento no futuro e não cancelada
      if (p.encerramento && new Date(p.encerramento).getTime() > agora) {
        const key = norm(`${p.objeto}|${p.orgaoNome}`);
        if (!abertasSeen.has(key)) {
          abertasSeen.add(key);
          abertasVivas.push({
            id: p.id ?? "", objeto: p.objeto, orgaoNome: p.orgaoNome,
            municipio: p.municipio, uf: p.uf ?? uf, valorEstimado: p.valorEstimado,
            dataEncerramento: p.encerramento, modalidade: p.modalidade,
          });
        }
      }
    }
    licitacoes.itens.sort((a, b) => (b.dataPublicacao ?? "").localeCompare(a.dataPublicacao ?? ""));
    licitacoes.valorTotal = licitacoes.itens.reduce((s, i) => s + (i.valorEstimado ?? 0), 0);
    licitacoes.naCidade = licitacoes.itens.filter((i) => i.naCidade).length;
    licitacoes.itens = licitacoes.itens.slice(0, 30);
  }
  const abertas = [...abertasCatalogo, ...abertasVivas].slice(0, 10);

  // 8. PCA — próximas compras planejadas. Órgãos do nicho + órgãos da cidade
  //    do prospect (a prefeitura dele pode planejar sem ter comprado antes).
  const orgaosAlvo = orgaosDe(match);
  if (prospecto && cidadeNorm) {
    for (const r of cacheRows) {
      if (!r.cnpjOrgao || norm(r.municipioOrgao ?? "") !== cidadeNorm) continue;
      if (!orgaosAlvo.some((o) => o.cnpj === r.cnpjOrgao)) {
        orgaosAlvo.push({ cnpj: r.cnpjOrgao, nome: r.nomeOrgao ?? "Órgão", valor: 0 });
      }
      if (orgaosAlvo.length >= 5) break;
    }
  }
  const pca = await pcaDaRegiao(orgaosAlvo, pcaKeywords);

  return {
    query: q, modo, uf, cidade, meses, prospecto, resumo, orgaos, fornecedores,
    produtos, porMes, abertas, pca, licitacoes,
    cobertura: { contratosCache: cacheRows.length, publicacoesPncp: licitacoes.total },
  };
}

/** Top órgãos do match com CNPJ (necessário pra consultar o PCA). */
function orgaosDe(match: CacheRow[]): { cnpj: string; nome: string; valor: number }[] {
  const map = new Map<string, { cnpj: string; nome: string; valor: number }>();
  for (const r of match) {
    if (!r.cnpjOrgao) continue;
    const o = map.get(r.cnpjOrgao) ?? { cnpj: r.cnpjOrgao, nome: r.nomeOrgao ?? "Órgão", valor: 0 };
    o.valor += r.valorGlobal ?? 0;
    map.set(r.cnpjOrgao, o);
  }
  return [...map.values()].sort((a, b) => b.valor - a.valor);
}

/**
 * Busca o PCA (Plano de Contratações Anual) dos órgãos da região no ano
 * corrente e retorna os itens planejados que casam com o nicho.
 * É a parte "próximas licitações" do relatório de prospecção.
 */
async function pcaDaRegiao(
  orgaos: { cnpj: string; nome: string }[],
  keywords: string[],
): Promise<NichoPcaOrgao[]> {
  if (!keywords.length) return [];
  const ano = new Date().getFullYear();
  const out: NichoPcaOrgao[] = [];
  const kwNorm = keywords.map((k) => norm(k));

  for (const org of orgaos.slice(0, 5)) {
    try {
      // Ano corrente; fallback pro anterior (órgão ainda não publicou o do ano)
      let units = await fetchPcaUnits(org.cnpj, ano, 2);
      let anoPca = ano;
      if (!units.length) {
        units = await fetchPcaUnits(org.cnpj, ano - 1, 2);
        anoPca = ano - 1;
      }
      const itensMatch: NichoPcaItem[] = [];
      for (const u of units.slice(0, 3)) {
        const itens = await fetchPcaItems(org.cnpj, anoPca, u.sequencialPca, 10);
        for (const i of itens) {
          const d = norm(i.descricao);
          if (kwNorm.some((k) => d.includes(k))) {
            itensMatch.push({
              descricao: i.descricao, valorTotal: i.valorTotal,
              dataDesejada: i.dataDesejada ?? null,
              quantidade: i.quantidadeEstimada ?? null,
              unidade: i.unidadeMedida ?? null,
              categoria: i.categoriaItemPcaNome ?? null,
            });
          }
        }
      }
      if (itensMatch.length) {
        out.push({
          orgaoNome: org.nome, orgaoCnpj: org.cnpj,
          pcaUrl: buildPcaUrl(org.cnpj, anoPca),
          totalPlanejado: itensMatch.reduce((s, i) => s + i.valorTotal, 0),
          itens: itensMatch.sort((a, b) => b.valorTotal - a.valorTotal).slice(0, 15),
        });
      }
    } catch { /* órgão sem PCA ou PNCP instável — segue o jogo */ }
  }
  return out;
}

async function produtosDoNicho(
  modo: string, q: string, qDigits: string, tk: string[],
  fornecedorCnpjs: string[], uf: string | null, cidadeNorm: string | null, desde: Date,
): Promise<NichoProduto[]> {
  type ItemRow = { descricao: string; descricaoNorm: string | null; unidade: string | null; valorUnitario: number };
  let itens: ItemRow[] = [];

  if (modo !== "TEXTO" && fornecedorCnpjs.length) {
    itens = await prisma.$queryRawUnsafe<ItemRow[]>(`
      SELECT "descricao","descricaoNorm","unidade","valorUnitario"
      FROM "PncpItemPreco"
      WHERE "fornecedorCnpj" = ANY($1)
        ${uf ? 'AND "uf" = $2' : ""}
        AND "createdAt" >= $3
      LIMIT 2000
    `, ...([fornecedorCnpjs, ...(uf ? [uf] : []), desde] as unknown[]));
  } else if (modo === "TEXTO" && tk.length) {
    const pattern = `%${tk[0]}%`;
    itens = await prisma.$queryRawUnsafe<ItemRow[]>(`
      SELECT "descricao","descricaoNorm","unidade","valorUnitario"
      FROM "PncpItemPreco"
      WHERE "descricaoNorm" ILIKE $1
        ${uf ? 'AND "uf" = $2' : ""}
      LIMIT 2000
    `, ...([pattern, ...(uf ? [uf] : [])] as unknown[]));
    itens = itens.filter((i) => tk.every((t) => (i.descricaoNorm ?? norm(i.descricao)).includes(t)));
  }

  if (cidadeNorm) itens = itens.filter(() => true); // município já filtrado no recorte de fornecedores

  // agrupa por "raiz" da descrição (3 primeiros tokens) para faixas de preço
  const gMap = new Map<string, { descricao: string; unidade: string | null; precos: number[] }>();
  for (const i of itens) {
    if (!(i.valorUnitario > 0)) continue;
    const key = (i.descricaoNorm ?? norm(i.descricao)).split(" ").slice(0, 3).join(" ") || "outros";
    const g = gMap.get(key) ?? { descricao: i.descricao.slice(0, 80), unidade: i.unidade, precos: [] };
    g.precos.push(i.valorUnitario);
    gMap.set(key, g);
  }
  return [...gMap.values()]
    .map((g) => ({
      descricao: g.descricao, unidade: g.unidade,
      amostras: g.precos.length,
      minimo: Math.min(...g.precos), mediana: median(g.precos), maximo: Math.max(...g.precos),
    }))
    .sort((a, b) => b.amostras - a.amostras)
    .slice(0, 15);
}

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";

interface PncpPubItem {
  id: string; objeto: string; orgaoNome: string; municipio: string | null;
  uf: string | null; valorEstimado: number | null; dataPublicacao: string | null;
  encerramento: string | null; modalidade: string | null; url: string | null;
}

/** Query de texto pro /api/search/: TEXTO usa o que o usuário digitou;
 *  CNAE/CNPJ usa os tokens dominantes derivados do nicho. */
function qBuscaPncp(modoMatch: string, q: string, pcaKeywords: string[]): string | null {
  if (modoMatch === "TEXTO") return q || null;
  const pair = pcaKeywords.slice(0, 2).join(" ").trim();
  return pair || pcaKeywords[0] || null;
}

async function fetchJsonRetry(url: string, retries = 3): Promise<any | null> {
  for (let a = 1; a <= retries; a++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 429 || res.status >= 500) {
        await new Promise<void>((r) => setTimeout(r, 1500 * a));
        continue;
      }
      if (!res.ok) return null;
      return await res.json().catch(() => null);
    } catch {
      if (a === retries) return null;
      await new Promise<void>((r) => setTimeout(r, 1500 * a));
    }
  }
  return null;
}

/**
 * Busca licitações publicadas no PNCP via /api/search/ — full-text sobre
 * título+objeto, filtro de UF server-side (param `ufs`), ordenado por data.
 * Pagina até cruzar a janela `desde` ou atingir maxPages.
 * `total` é o total ALL-TIME do PNCP para a query (informativo); `itens`
 * são só os da janela.
 */
async function searchPncpPublicacoes(
  qTexto: string | null, uf: string, desde: Date, maxPages = 4,
): Promise<{ itens: PncpPubItem[]; total: number }> {
  if (!qTexto) return { itens: [], total: 0 };
  const itens: PncpPubItem[] = [];
  let total = 0;
  for (let pagina = 1; pagina <= maxPages; pagina++) {
    const params = new URLSearchParams({
      q: qTexto, tipos_documento: "edital", ordenacao: "-data",
      pagina: String(pagina), tam_pagina: "50", ufs: uf,
    });
    const j = await fetchJsonRetry(`${PNCP_SEARCH}?${params}`);
    if (!j) break;
    total = j.total ?? total;
    const items: any[] = j.items ?? [];
    if (!items.length) break;
    let crossedWindow = false;
    for (const i of items) {
      const dp = i.data_publicacao_pncp ? new Date(i.data_publicacao_pncp) : null;
      if (dp && dp < desde) { crossedWindow = true; continue; }
      if (i.cancelado) continue;
      itens.push({
        id: i.numero_controle_pncp ?? i.id ?? "",
        objeto: i.description ?? i.title ?? "",
        orgaoNome: i.orgao_nome ?? "Órgão",
        municipio: i.municipio_nome ?? null,
        uf: i.uf ?? null,
        valorEstimado: i.valor_global ?? null,
        dataPublicacao: i.data_publicacao_pncp ?? null,
        encerramento: i.data_fim_vigencia ?? null,
        modalidade: i.modalidade_licitacao_nome ?? null,
        url: i.item_url ? `https://pncp.gov.br/app${i.item_url}` : null,
      });
    }
    if (crossedWindow || items.length < 50) break;
  }
  return { itens, total };
}

async function licitacoesAbertas(
  tk: string[], uf: string | null, cidadeNorm: string | null, exigeTodos = true,
): Promise<NichoAberta[]> {
  if (!tk.length) return [];
  const pattern = `%${tk[0]}%`;
  const rows = await prisma.$queryRawUnsafe<{
    id: string; objeto: string; orgaoNome: string; municipio: string | null; uf: string | null;
    valorEstimado: number | null; dataEncerramentoProposta: Date | null; modalidade: string | null;
  }[]>(`
    SELECT "id","objeto","orgaoNome","municipio","uf","valorEstimado","dataEncerramentoProposta","modalidade"
    FROM "LicitacaoCatalog"
    WHERE "situacao" ILIKE 'abert%'
      AND "objeto" ILIKE $1
      ${uf ? 'AND "uf" = $2' : ""}
    ORDER BY "dataEncerramentoProposta" ASC NULLS LAST
    LIMIT 100
  `, ...([pattern, ...(uf ? [uf] : [])] as unknown[]));

  return rows
    .filter((r) => {
      const o = norm(r.objeto);
      return exigeTodos ? tk.every((t) => o.includes(t)) : tk.some((t) => o.includes(t));
    })
    .filter((r) => !cidadeNorm || norm(r.municipio ?? "") === cidadeNorm)
    .slice(0, 10)
    .map((r) => ({
      id: r.id, objeto: r.objeto, orgaoNome: r.orgaoNome, municipio: r.municipio, uf: r.uf,
      valorEstimado: r.valorEstimado,
      dataEncerramento: r.dataEncerramentoProposta?.toISOString() ?? null,
      modalidade: r.modalidade,
    }));
}

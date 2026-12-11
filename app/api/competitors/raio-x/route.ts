/**
 * GET /api/competitors/raio-x?cnpj=12345678901234
 *
 * Raio-X completo de um concorrente/fornecedor:
 *   1. PNCP /empresas/{cnpj}       → dados cadastrais
 *   2. PNCP /empresas/{cnpj}/contratacoes → licitações ganhas (preço de venda)
 *   3. COMEX STAT (por NCM + UF)   → importações (custo estimado de aquisição)
 *   4. Cruzamento ARP × FOB        → margem estimada de revenda
 *   5. Sazonalidade                → meses com mais vitórias
 *   6. Concentração                → dependência por órgão/UF
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { getPncpCache, setPncpCache, raioXCacheKey, CACHE_TTL_6H } from "@/lib/pncp-cache";

export const runtime = "nodejs";
export const maxDuration = 55;

const PNCP_V1 = "https://pncp.gov.br/api/pncp/v1";
const CONSULTA_V1 = "https://pncp.gov.br/api/consulta/v1";
const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const COMEX_API = "https://api-comexstat.mdic.gov.br";

// USD → BRL (fator fixo conservador; em produção usar API de câmbio)
const USD_TO_BRL = 5.1;

function formatCnpj(c: string) {
  return c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}

function fmtBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

async function safeGet(url: string, timeout = 8000): Promise<any> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok || res.status === 204) return null;
    return await res.json().catch(() => null);
  } catch { return null; }
}

async function safePost(url: string, body: any, timeout = 10000): Promise<any> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch { return null; }
}

/** Busca dados cadastrais da empresa no PNCP */
async function fetchEmpresa(cnpj: string) {
  return await safeGet(`${PNCP_V1}/empresas/${cnpj}`);
}

/** Fonte principal: cnpj.ws — dados completos incluindo sócios, CNAEs, endereço */
async function fetchEmpresaCnpjWs(cnpj: string): Promise<any> {
  try {
    const res = await fetch(`https://publica.cnpj.ws/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    if (!d || !d.razao_social) return null;
    const e = d.estabelecimento;
    return {
      razaoSocial: d.razao_social ?? null,
      nomeFantasia: e?.nome_fantasia ?? null,
      porte: d.porte?.descricao ?? null,
      municipio: e?.cidade?.nome ?? null,
      uf: e?.estado?.sigla ?? null,
      situacao: e?.situacao_cadastral ?? null,
      cnae: e?.atividade_principal?.descricao ?? null,
      cnaeSubclasse: e?.atividade_principal?.subclasse ?? null,
      cnaesSecundarios: (e?.atividades_secundarias ?? []).map((a: any) => ({
        codigo: a.subclasse,
        descricao: a.descricao,
      })),
      telefone: e?.ddd1 && e?.telefone1 ? `(${e.ddd1}) ${e.telefone1}` : null,
      email: e?.email ?? null,
      logradouro: e ? `${e.tipo_logradouro ?? ""} ${e.logradouro ?? ""}`.trim() : null,
      numero: e?.numero ?? null,
      bairro: e?.bairro ?? null,
      cep: e?.cep ?? null,
      naturezaJuridica: d.natureza_juridica?.descricao ?? null,
      dataAbertura: e?.data_inicio_atividade ?? null,
      capitalSocial: d.capital_social ?? null,
      simplesNacional: d.simples?.simples === "Sim",
      mei: d.simples?.mei === "Sim",
      cnpjRaiz: d.cnpj_raiz ?? cnpj.slice(0, 8),
      socios: (d.socios ?? []).map((s: any) => ({
        nome: s.nome ?? null,
        tipo: s.tipo ?? null,
        qualificacao: s.qualificacao_socio?.descricao?.trim() ?? null,
        dataEntrada: s.data_entrada ?? null,
        faixaEtaria: s.faixa_etaria ?? null,
        cpfMascarado: s.cpf_cnpj_socio ?? null,
      })),
      _fonte: "cnpjws",
    };
  } catch {
    return null;
  }
}

/**
 * Busca compras onde o CNPJ é ÓRGÃO COMPRADOR no PNCP.
 * Retorna os FORNECEDORES (vencedores) dessas compras —
 * ou seja, "de quem o concorrente compra" quando ele é entidade pública.
 */
async function fetchFornecedoresDoConcorrente(cnpjOrgao: string): Promise<{
  totalCompras: number;
  fornecedores: Array<{
    cnpj: string;
    nome: string;
    totalContratos: number;
    valorTotal: number;
    licitacoes: Array<{
      numeroControle: string;
      objeto: string;
      valor: number;
      data: string | null;
      uf: string;
    }>;
  }>;
}> {
  try {
    const comprasData = await safeGet(
      `${PNCP_V1}/orgaos/${cnpjOrgao}/compras?pagina=1&tamanhoPagina=50`,
      10000,
    );
    const compras = Array.isArray(comprasData) ? comprasData : (comprasData?.data ?? []);
    if (compras.length === 0) return { totalCompras: 0, fornecedores: [] };

    const fornMap = new Map<string, {
      nome: string;
      cnpj: string;
      contratos: number;
      valorTotal: number;
      licitacoes: Array<{ numeroControle: string; objeto: string; valor: number; data: string | null; uf: string }>;
    }>();

    await Promise.allSettled(
      compras.slice(0, 20).map(async (c: any) => {
        const ano = c.anoCompra ?? c.ano;
        const seq = c.sequencialCompra ?? c.sequencial;
        if (!ano || !seq) return;

        // Busca itens com resultado
        const itensData = await safeGet(
          `${PNCP_V1}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens?pagina=1&tamanhoPagina=20`,
          6000,
        );
        const itens = Array.isArray(itensData) ? itensData : (itensData?.data ?? []);

        await Promise.allSettled(
          itens.filter((i: any) => i.temResultado).slice(0, 3).map(async (item: any) => {
            const resData = await safeGet(
              `${PNCP_V1}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens/${item.numeroItem}/resultados`,
              5000,
            );
            const res = Array.isArray(resData) ? resData : (resData?.data ?? []);
            for (const r of res) {
              const nome = (r.nomeRazaoSocialFornecedor ?? "").trim();
              const cnpjForn = (r.niFornecedor ?? "").replace(/\D/g, "");
              if (!nome) continue;

              const key = cnpjForn || nome.toLowerCase().slice(0, 40);
              const valor = (r.valorUnitarioHomologado ?? r.valorUnitario ?? 0) * (r.quantidadeHomologada ?? 1);
              const uf = c.unidadeOrgao?.ufSigla ?? c.uf ?? "BR";
              const data = c.dataPublicacaoPncp ?? null;
              const ctrl = c.numeroControlePNCP ?? `${ano}/${seq}`;
              const objeto = (c.objetoCompra ?? item.descricao ?? "").slice(0, 120);

              const atual = fornMap.get(key) ?? {
                nome, cnpj: cnpjForn, contratos: 0, valorTotal: 0,
                licitacoes: [] as Array<{ numeroControle: string; objeto: string; valor: number; data: string | null; uf: string }>,
              };
              atual.contratos++;
              atual.valorTotal += valor;
              // Evita duplicatas de mesma licitação
              if (!atual.licitacoes.some(l => l.numeroControle === ctrl)) {
                atual.licitacoes.push({ numeroControle: ctrl, objeto, valor, data, uf });
              }
              fornMap.set(key, atual);
            }
          }),
        );
      }),
    );

    const fornecedores = [...fornMap.entries()]
      .map(([_, d]) => ({
        cnpj: d.cnpj,
        nome: d.nome,
        totalContratos: d.contratos,
        valorTotal: Math.round(d.valorTotal * 100) / 100,
        licitacoes: d.licitacoes.slice(0, 10),
      }))
      .sort((a, b) => b.valorTotal - a.valorTotal)
      .slice(0, 15);

    return { totalCompras: compras.length, fornecedores };
  } catch {
    return { totalCompras: 0, fornecedores: [] };
  }
}

/** Fallback: ReceitaWS quando cnpj.ws falhar */
async function fetchEmpresaReceitaWS(cnpj: string): Promise<any> {
  try {
    const res = await fetch(`https://www.receitaws.com.br/v1/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    if (!d || d.status === "ERROR") return null;
    return {
      razaoSocial: d.nome ?? null,
      nomeFantasia: d.fantasia ?? null,
      porte: d.porte ?? null,
      municipio: d.municipio ?? null,
      uf: d.uf ?? null,
      situacao: d.situacao ?? null,
      cnae: d.atividade_principal?.[0]?.text ?? null,
      cnaesSecundarios: (d.atividades_secundarias ?? []).map((a: any) => ({ codigo: a.code, descricao: a.text })),
      telefone: d.telefone ?? null,
      email: d.email ?? null,
      logradouro: d.logradouro ?? null,
      numero: d.numero ?? null,
      bairro: d.bairro ?? null,
      cep: d.cep ?? null,
      naturezaJuridica: d.natureza_juridica ?? null,
      dataAbertura: d.abertura ?? null,
      capitalSocial: d.capital_social ?? null,
      socios: (d.qsa ?? []).map((s: any) => ({
        nome: s.nome ?? null,
        tipo: "Pessoa Física",
        qualificacao: s.qual ?? null,
        dataEntrada: null,
        faixaEtaria: null,
        cpfMascarado: null,
      })),
      _fonte: "receitaws",
    };
  } catch {
    return null;
  }
}

/** Busca concorrentes via resultados dos próprios contratos da empresa.
 *  O PNCP não expõe cnpjFornecedor em buscas por órgão, mas o endpoint de
 *  resultados de cada item lista todos os fornecedores que participaram.
 */
async function fetchConcorrentes(contratacoes: any[], cnpjPrincipal: string): Promise<any[]> {
  const concorrentesMap = new Map<string, { nome: string; aparicoes: number; valorTotal: number }>();

  // Pega até 5 contratos recentes para analisar os resultados
  const amostra = contratacoes.slice(0, 5);

  await Promise.allSettled(
    amostra.map(async (c: any) => {
      const cnpjOrgao = c.orgaoEntidade?.cnpj;
      const ano = c.anoCompra;
      const seq = c.sequencialCompra;
      if (!cnpjOrgao || !ano || !seq) return;

      // Busca itens do contrato
      const itensData = await safeGet(
        `${PNCP_V1}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens?pagina=1&tamanhoPagina=20`,
        6000
      );
      const itens = Array.isArray(itensData) ? itensData : (itensData?.data ?? []);

      // Para cada item com resultado, busca os fornecedores
      await Promise.allSettled(
        itens.filter((i: any) => i.temResultado).slice(0, 3).map(async (item: any) => {
          const resData = await safeGet(
            `${PNCP_V1}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens/${item.numeroItem}/resultados`,
            5000
          );
          const res = Array.isArray(resData) ? resData : (resData?.data ?? []);
          for (const r of res) {
            const nome = (r.nomeRazaoSocialFornecedor ?? "").trim();
            const cnpjForn = (r.cnpjFornecedor ?? "").replace(/\D/g, "");
            // Ignora a própria empresa (por nome ou CNPJ)
            if (!nome || cnpjForn === cnpjPrincipal) continue;
            const key = cnpjForn || nome.toLowerCase().slice(0, 30);
            const valor = (r.valorUnitario ?? 0) * (r.quantidadeHomologada ?? 1);
            const atual = concorrentesMap.get(key) ?? { nome, aparicoes: 0, valorTotal: 0 };
            atual.aparicoes++;
            atual.valorTotal += valor;
            concorrentesMap.set(key, atual);
          }
        })
      );
    })
  );

  return [...concorrentesMap.entries()]
    .map(([key, d]) => ({
      cnpj: key.length === 14 ? key : "",
      nome: d.nome,
      contratos: d.aparicoes,
      valorTotal: Math.round(d.valorTotal * 100) / 100,
    }))
    .sort((a, b) => b.contratos - a.contratos || b.valorTotal - a.valorTotal)
    .slice(0, 10);
}

const MARCAS_CONHECIDAS = [
  "Dell","HP","Hewlett-Packard","Lenovo","IBM","Asus","Acer","Samsung","LG","Sony","Apple","Microsoft",
  "Intel","AMD","Nvidia","Cisco","Toshiba","Epson","Canon","Xerox","Lexmark","Brother","Ricoh","OKI",
  "Panasonic","Sharp","Kyocera","Pantum","Elgin","Razer","Logitech","Kingston","Corsair","Seagate",
  "Western Digital","WD","ADATA","Crucial","BenQ","ViewSonic","Positivo","CCE","Multilaser","PCWare",
  "Philips","Britânia","Electrolux","Consul","Brastemp","Arno","WEG","Schneider","Siemens","ABB",
  "Bosch","Makita","DeWalt","Stanley","Tramontina","Fiat","VW","Volkswagen","Chevrolet","GM","Ford",
  "Toyota","Honda","Hyundai","Renault","Nissan","Mitsubishi","Mercedes-Benz","Volvo","Scania","Iveco",
];

const MODELOS_REJEITADOS = new Set([
  "LASER","MODELO","TIPO","CARTUCHO","COMPATIVEL","COMPATÍVEL","ORIGINAL","COLOR","MULTIFUNCIONAL",
  "IMPRESSORA","COPIADORA","SCANNER","COMUM","PADRÃO","NOVO","PARA","DE","E","COM","SEM",
  "ESPECIFICAÇÃO","REF","ITEM","LOTE","KIT","UNIDADE","PEÇA","POLEGADAS","POL",
  "PRETO","BRANCO","VERMELHO","VERDE","AZUL","ROSA","COLORIDO","MONOCROMÁTICA","MONO",
]);

function modeloValido(modelo: string): boolean {
  return !modelo.toUpperCase().split(/\s+/).some(p => MODELOS_REJEITADOS.has(p));
}

function extrairMarcaModelo(descricao: string): { marca: string | null; modelo: string | null } {
  let marca: string | null = null;
  for (const m of MARCAS_CONHECIDAS) {
    if (new RegExp(`\\b${m.replace(/[-+]/g, "[-+]?")}\\b`, "i").test(descricao)) { marca = m; break; }
  }
  let modelo: string | null = null;
  const p1 = descricao.match(/\b((?:LASERJET|DESKJET|OFFICEJET|PIXMA|ECOTANK|THINKPAD|LATITUDE|PROBOOK|ELITEBOOK|VOSTRO|INSPIRON|PAVILION|ENVY|SURFACE|MACBOOK|IMAC)(?:\s+[A-Z0-9]+){0,2})\b/i);
  if (p1) modelo = p1[1].trim().toUpperCase();
  if (!modelo) {
    const p2 = descricao.match(/\b([A-Z]{1,3}\d{3,}[A-Z]{0,3})\b/i);
    if (p2 && !/^(ITEM|LOTE|REF|COD|NCM|SKU|ID)\d*/i.test(p2[1])) modelo = p2[1].toUpperCase();
  }
  if (!modelo) {
    const p3 = descricao.match(/\b(\d{3,4}\s+[A-Z]{1,3})\b/i);
    if (p3) modelo = p3[1].toUpperCase();
  }
  if (marca && !modelo) {
    const p4 = descricao.match(new RegExp(`${marca}\\s+([A-Z0-9\\-/]+(?:\\s+[A-Z0-9\\-/]+){0,2})`, "i"));
    if (p4) {
      const c = p4[1].trim().replace(/[,;.:]$/, "").toUpperCase();
      if (c.length >= 2 && !/^\d+$/.test(c) && modeloValido(c)) modelo = c;
    }
  }
  return { marca, modelo };
}

function parseCompraControle(ctrl: string): { cnpj: string; seq: number; ano: number } | null {
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: parseInt(m[2], 10), ano: parseInt(m[3], 10) };
}

/** Busca itens efetivamente ganhos pela empresa (com valorUnitarioHomologado).
 *  Fluxo: Search contratos → detalhe contrato (numeroControlePncpCompra) →
 *         itens da compra → resultados filtrados pelo niFornecedor da empresa.
 */
async function fetchItensVendidos(contratos: any[], cnpj: string): Promise<any[]> {
  const itensMap = new Map<string, { descricao: string; marca: string | null; modelo: string | null; valorUnit: number; qtdTotal: number; valorTotal: number; orgao: string; ocorrencias: number }>();

  const amostra = [...contratos]
    .sort((a, b) => (b.valorTotalHomologado ?? 0) - (a.valorTotalHomologado ?? 0))
    .slice(0, 8);

  await Promise.allSettled(
    amostra.map(async (c: any) => {
      const orgaoCnpj = c.orgaoEntidade?.cnpj;
      const urlParts = (c._itemUrl ?? "").replace(/^\//, "").split("/");
      const cAno = parseInt(urlParts[2]) || c.anoCompra;
      const cSeq = parseInt(urlParts[3]) || c.sequencialCompra;
      if (!orgaoCnpj || !cAno || !cSeq) return;

      // Busca detalhe do contrato para obter o número do processo de compra vinculado
      const det = await safeGet(`${PNCP_V1}/orgaos/${orgaoCnpj}/contratos/${cAno}/${cSeq}`, 8000);
      if (!det?.numeroControlePncpCompra) return;

      const compra = parseCompraControle(det.numeroControlePncpCompra);
      if (!compra) return;

      const itensData = await safeGet(
        `${PNCP_V1}/orgaos/${compra.cnpj}/compras/${compra.ano}/${compra.seq}/itens?pagina=1&tamanhoPagina=40`,
        8000
      );
      const itens = Array.isArray(itensData) ? itensData : (itensData?.data ?? []);

      await Promise.allSettled(
        itens.filter((i: any) => i.temResultado).slice(0, 5).map(async (item: any) => {
          const resData = await safeGet(
            `${PNCP_V1}/orgaos/${compra.cnpj}/compras/${compra.ano}/${compra.seq}/itens/${item.numeroItem}/resultados`,
            5000
          );
          const res = Array.isArray(resData) ? resData : (resData?.data ?? []);
          // Filtra apenas resultados onde a empresa é a vencedora
          for (const r of res) {
            const niForn = (r.niFornecedor ?? r.cnpjFornecedor ?? "").replace(/\D/g, "");
            if (niForn !== cnpj) continue;
            const descricao = (item.descricao ?? "").trim().substring(0, 120);
            const { marca, modelo } = extrairMarcaModelo(descricao);
            const valorUnit = r.valorUnitarioHomologado ?? r.valorUnitario ?? 0;
            const qtd = r.quantidadeHomologada ?? item.quantidade ?? 1;
            const key = descricao.toLowerCase().slice(0, 50);
            const atual = itensMap.get(key) ?? { descricao, marca, modelo, valorUnit, qtdTotal: 0, valorTotal: 0, orgao: c.orgaoEntidade?.razaoSocial ?? "", ocorrencias: 0 };
            atual.qtdTotal += qtd;
            atual.valorTotal += valorUnit * qtd;
            atual.ocorrencias++;
            itensMap.set(key, atual);
          }
        })
      );
    })
  );

  return [...itensMap.values()]
    .sort((a, b) => b.valorTotal - a.valorTotal)
    .slice(0, 20)
    .map(i => ({
      descricao: i.descricao,
      marca: i.marca,
      modelo: i.modelo,
      valorUnitario: Math.round(i.valorUnit * 100) / 100,
      quantidadeTotal: i.qtdTotal,
      valorTotal: Math.round(i.valorTotal * 100) / 100,
      ocorrencias: i.ocorrencias,
    }));
}

/** Busca contratos firmados pela empresa usando a Search API do PNCP.
 *  A Search API faz busca full-text nos documentos indexados e retorna
 *  contratos onde o nome da empresa aparece como fornecedor.
 *  NOTA: O filtro cnpjFornecedor dos endpoints REST do PNCP é ignorado
 *  na implementação atual da API pública (bug conhecido).
 */
async function fetchContratacoes(razaoSocial: string, cnpj: string): Promise<any[]> {
  // Busca pelo CNPJ: preciso (indexado como niFornecedor no documento)
  // Fallback para nome apenas se CNPJ não retornar resultados
  const params = new URLSearchParams({
    q: cnpj,
    tipos_documento: "contrato",
    ordenacao: "-data",
    pagina: "1",
    tam_pagina: "50",
  });

  const data = await safeGet(`${PNCP_SEARCH}?${params}`, 15000);
  if (!data?.items?.length) return [];

  return (data.items as any[]).map((item: any) => {
    // item_url format: /contratos/{orgaoCnpj}/{ano}/{seq}
    const urlParts = (item.item_url ?? "").replace(/^\//, "").split("/");
    const orgaoCnpj = item.orgao_cnpj ?? urlParts[1] ?? "";
    const anoCompra = parseInt(urlParts[2]) || parseInt(item.ano) || 0;
    const sequencialCompra = parseInt(urlParts[3]) || 0;

    return {
      orgaoEntidade: { cnpj: orgaoCnpj, razaoSocial: item.orgao_nome ?? "" },
      anoCompra,
      sequencialCompra,
      objetoCompra: item.description ?? item.title ?? "",
      valorTotalHomologado: Number(item.valor_global) || 0,
      valorTotalEstimado: Number(item.valor_global) || 0,
      dataPublicacaoPncp: item.data_publicacao_pncp ?? item.createdAt ?? "",
      dataAssinatura: item.data_assinatura ?? "",
      dataVigenciaInicio: item.data_inicio_vigencia ?? "",
      dataVigenciaFim: item.data_fim_vigencia ?? "",
      modalidadeNome: item.modalidade_licitacao_nome ?? "",
      situacaoCompraNome: item.situacao_nome ?? "",
      uf: item.uf ?? "",
      _itemUrl: item.item_url ?? "",
      _numeroControle: item.numero_controle_pncp ?? "",
    };
  });
}

/** Busca itens detalhados de uma contratação para extrair NCM e valor unitário */
async function fetchItensContratacao(cnpjOrgao: string, ano: number, seq: number): Promise<any[]> {
  const data = await safeGet(
    `${PNCP_V1}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens?pagina=1&tamanhoPagina=100`,
    6000
  );
  if (!data) return [];
  return Array.isArray(data) ? data : (data?.data ?? []);
}

/** Consulta COMEX STAT: importações por NCM + UF no último ano */
async function fetchImportacoesPorNcm(ncms: string[], uf: string): Promise<any[]> {
  if (!ncms.length) return [];
  const anoAtual = new Date().getFullYear();
  const from = `${anoAtual - 1}-01`;
  const to = `${anoAtual}-12`;

  // COMEX STAT filtra UF por código numérico — mapa simplificado
  const ufCodes: Record<string, number> = {
    AC:12,AL:27,AP:16,AM:13,BA:29,CE:23,DF:53,ES:32,GO:52,MA:21,
    MT:51,MS:50,MG:31,PA:15,PB:25,PR:41,PE:26,PI:22,RJ:33,RN:24,
    RS:43,RO:11,RR:14,SC:42,SP:35,SE:28,TO:17
  };
  const ufCode = ufCodes[uf.toUpperCase()];

  const body: any = {
    flow: "import",
    monthDetail: true,
    period: { from, to },
    details: ["ncm", "country"],
    metrics: ["metricFOB", "metricCIF", "metricKG"],
  };

  // Filtra por UF se possível
  if (ufCode) {
    body.filters = [{ filter: "state", values: [ufCode] }];
  }

  const data = await safePost(`${COMEX_API}/general`, body);
  if (!data?.data) return [];

  // Filtra apenas os NCMs do concorrente
  const ncmSet = new Set(ncms.map(n => n.replace(/\D/g, "").slice(0, 8)));
  return (data.data as any[]).filter((row: any) => {
    const rowNcm = String(row.coNcm ?? row.ncm ?? "").replace(/\D/g, "").slice(0, 8);
    return ncmSet.has(rowNcm);
  });
}

// ── Portal Transparência (chave gratuita: portaldatransparencia.gov.br/api-de-dados/cadastrar-email) ──

const TRANSP_KEY = process.env.TRANSPARENCIA_API_KEY ?? "";
const TRANSP_BASE = "https://api.portaldatransparencia.gov.br/api-de-dados";

async function safeGetTransp(path: string): Promise<any> {
  if (!TRANSP_KEY) return null;
  try {
    const res = await fetch(`${TRANSP_BASE}${path}`, {
      headers: { Accept: "application/json", "chave-api-dados": TRANSP_KEY },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch { return null; }
}

/** Consulta CEIS + CNEP — empresas sancionadas pelo governo federal */
async function fetchSancoes(cnpj: string): Promise<{ fonte: string; tipo: string; orgao: string; dataInicio: string; dataFim: string | null; fundamentacao: string }[]> {
  const [ceis, cnep] = await Promise.all([
    safeGetTransp(`/ceis?cnpjCpfSancionado=${cnpj}&pagina=1`),
    safeGetTransp(`/cnep?cnpjCpfSancionado=${cnpj}&pagina=1`),
  ]);
  const result: any[] = [];
  for (const item of (ceis?.data ?? ceis ?? [])) {
    result.push({ fonte: "CEIS", tipo: item.tipoSancao?.descricaoResumida ?? "Sanção", orgao: item.orgaoSancionador?.nome ?? "—", dataInicio: item.dataInicioSancao ?? "—", dataFim: item.dataFimSancao ?? null, fundamentacao: item.fundamentacaoLegal ?? "" });
  }
  for (const item of (cnep?.data ?? cnep ?? [])) {
    result.push({ fonte: "CNEP", tipo: item.tipoSancao?.descricaoResumida ?? "Sanção", orgao: item.orgaoSancionador?.nome ?? "—", dataInicio: item.dataPublicacaoSancao ?? "—", dataFim: item.dataFimSancao ?? null, fundamentacao: item.fundamentacaoLegal ?? "" });
  }
  return result;
}

/** Cruza cada sócio com a base de servidores públicos federais */
async function cruzarSociosServidores(socios: Array<{ nome: string | null; qualificacao?: string | null }>): Promise<Array<{ socio: string; matches: Array<{ nome: string; orgao: string; cargo: string; situacao: string }> }>> {
  if (!TRANSP_KEY || !socios.length) return [];
  const resultados: any[] = [];
  await Promise.allSettled(
    socios.slice(0, 6).map(async (s) => {
      if (!s.nome) return;
      const data = await safeGetTransp(`/servidores?nome=${encodeURIComponent(s.nome)}&pagina=1`);
      const lista = data?.data ?? (Array.isArray(data) ? data : []);
      if (lista.length > 0) {
        resultados.push({
          socio: s.nome,
          qualificacao: s.qualificacao ?? null,
          matches: lista.slice(0, 5).map((m: any) => ({
            nome: m.nome ?? m.nomeServidor ?? "—",
            orgao: m.orgaoNome ?? m.orgaoExercicioNome ?? "—",
            cargo: m.descricaoCargo ?? m.cargo ?? "—",
            situacao: m.situacaoVinculo ?? "—",
          })),
        });
      }
    })
  );
  return resultados;
}

/** Red flags automáticos baseados em dados públicos — sem necessidade de API key */
function calcularRedFlags(params: {
  empresa: any;
  valorTotalVendido: number;
  topOrgaos: Array<{ nome: string; percentual: number }>;
  totalLicitacoes: number;
  evolucaoAnual: Array<{ ano: number; valorTotal: number }>;
  sancoes: any[];
}): Array<{ nivel: "critico" | "alto" | "medio" | "info"; categoria: string; descricao: string }> {
  const flags: Array<{ nivel: "critico" | "alto" | "medio" | "info"; categoria: string; descricao: string }> = [];
  const { empresa, valorTotalVendido, topOrgaos, totalLicitacoes, evolucaoAnual, sancoes } = params;

  // Sanções ativas
  const sancoesAtivas = sancoes.filter(s => !s.dataFim || new Date(s.dataFim) > new Date());
  if (sancoesAtivas.length > 0)
    flags.push({ nivel: "critico", categoria: "Sanção", descricao: `${sancoesAtivas.length} sanção(ões) ativa(s) no CEIS/CNEP — empresa impedida de contratar` });

  // Capital social vs volume
  const capital = parseFloat(String(empresa?.capitalSocial ?? "0").replace(/[^0-9.]/g, ""));
  if (capital > 0 && valorTotalVendido > capital * 100)
    flags.push({ nivel: "alto", categoria: "Capital", descricao: `Capital social (R$${capital.toLocaleString("pt-BR")}) representa menos de 1% do volume contratado (R$${valorTotalVendido.toLocaleString("pt-BR")})` });
  else if (capital > 0 && valorTotalVendido > capital * 30)
    flags.push({ nivel: "medio", categoria: "Capital", descricao: `Capital social baixo relativamente ao volume contratado (relação 1:${Math.round(valorTotalVendido / capital)}x)` });

  // Empresa muito nova com volume alto
  if (empresa?.dataAbertura) {
    const idadeMeses = (Date.now() - new Date(empresa.dataAbertura).getTime()) / (30.44 * 86_400_000);
    if (idadeMeses < 24 && valorTotalVendido > 500_000)
      flags.push({ nivel: "alto", categoria: "Idade", descricao: `Empresa aberta há ${Math.round(idadeMeses)} meses com R$${valorTotalVendido.toLocaleString("pt-BR")} em contratos — risco de inexperiência ou criação oportunista` });
  }

  // Concentração em único órgão
  if (topOrgaos[0]?.percentual > 70)
    flags.push({ nivel: "alto", categoria: "Concentração", descricao: `${topOrgaos[0].percentual}% de todo o volume em um único órgão (${topOrgaos[0].nome}) — alta dependência` });
  else if (topOrgaos[0]?.percentual > 50)
    flags.push({ nivel: "medio", categoria: "Concentração", descricao: `Mais de 50% em um órgão (${topOrgaos[0].nome} — ${topOrgaos[0].percentual}%)` });

  // Crescimento abrupto
  if (evolucaoAnual.length >= 2) {
    const ult = evolucaoAnual[evolucaoAnual.length - 1];
    const pen = evolucaoAnual[evolucaoAnual.length - 2];
    if (pen.valorTotal > 0) {
      const crescPct = ((ult.valorTotal - pen.valorTotal) / pen.valorTotal) * 100;
      if (crescPct > 400)
        flags.push({ nivel: "medio", categoria: "Crescimento", descricao: `Crescimento de +${Math.round(crescPct)}% em 1 ano — investigar origem dos novos contratos` });
    }
  }

  // Situação cadastral
  if (empresa?.situacao && !["ATIVA", "ATIVO", "Ativa"].includes(empresa.situacao))
    flags.push({ nivel: "critico", categoria: "Cadastro", descricao: `Situação cadastral na Receita Federal: "${empresa.situacao}" — empresa possivelmente inapta` });

  // Muitos contratos, capital MEI
  if (empresa?.mei && valorTotalVendido > 80_000)
    flags.push({ nivel: "alto", categoria: "Regime", descricao: `MEI com volume de R$${valorTotalVendido.toLocaleString("pt-BR")} — limite anual do MEI é R$81.000` });

  return flags.sort((a, b) => {
    const ord = { critico: 0, alto: 1, medio: 2, info: 3 };
    return ord[a.nivel] - ord[b.nivel];
  });
}

// Programas estaduais de incentivo fiscal conhecidos
const INCENTIVOS_ESTADUAIS: Record<string, { programa: string; reducaoIcms: string; detalhes: string }> = {
  MT: { programa: "PRODEIC / PRODEI",       reducaoIcms: "até 67% de redução",  detalhes: "ICMS efetivo ~3–6% para comércio e indústria" },
  GO: { programa: "FOMENTAR / PRODUZIR",    reducaoIcms: "até 70% de redução",  detalhes: "Crédito outorgado de ICMS para setores prioritários" },
  MA: { programa: "INVEST-MA",              reducaoIcms: "até 75% de redução",  detalhes: "ICMS reduzido para empresas âncora" },
  MS: { programa: "PRODECOMP / MS+",        reducaoIcms: "até 67% de redução",  detalhes: "ICMS diferido para indústria e comércio" },
  PA: { programa: "PRÓ-PA",                 reducaoIcms: "até 75% de redução",  detalhes: "Incentivo para polo industrial" },
  AM: { programa: "Zona Franca de Manaus",  reducaoIcms: "100% IPI + II",       detalhes: "Isenção de IPI, II, PIS/COFINS para polo industrial ZFM" },
  CE: { programa: "FDI / FIE",              reducaoIcms: "até 75% de redução",  detalhes: "Fundo de desenvolvimento industrial do Ceará" },
  BA: { programa: "DESENVOLVE",             reducaoIcms: "até 75% de redução",  detalhes: "ICMS financiado para indústria e comércio atacadista" },
  PE: { programa: "PRODEPE",                reducaoIcms: "até 75% de redução",  detalhes: "ICMS reduzido para projetos industriais e de TI" },
  SP: { programa: "PRÓ-INOVAÇÃO / DESENVOLVE SP", reducaoIcms: "variável",     detalhes: "Incentivos setoriais por NAICS/CNAE" },
  MG: { programa: "ICMS Solidário / FIEMG", reducaoIcms: "até 60% de redução", detalhes: "Crédito presumido para distribuidores" },
};

// Carga tributária estimada por regime
const CARGA_POR_REGIME: Record<string, { min: number; max: number; detalhes: string }> = {
  "MEI":              { min: 2,  max: 5,  detalhes: "DAS fixo, isento IR/CSLL/PIS/COFINS" },
  "Simples Nacional": { min: 6,  max: 14, detalhes: "DAS unificado (Anexo I–VI), ICMS incluso" },
  "Lucro Presumido":  { min: 18, max: 25, detalhes: "ICMS 12–17% + PIS/COFINS 3,65% + IRPJ/CSLL 6,73%" },
  "Lucro Real":       { min: 20, max: 32, detalhes: "ICMS + PIS/COFINS não cumulativo + IRPJ real" },
};

/**
 * Calcula e explica por que uma empresa de outra UF pode vender mais barato.
 * Compara regime tributário, incentivos estaduais e custo de frete estimado.
 */
function analisarVantagemCompetitiva(params: {
  empresa: any;
  ufAlvo: string;          // UF onde a empresa está ganhando (ex: RO)
  valorMedioContratos: number;
  itensVendidos: any[];
}): {
  temVantagem: boolean;
  ufEmpresa: string;
  ufAlvo: string;
  regimeEmpresa: string;
  cargaEmpresaEstimada: string;
  cargaLocalEstimada: string;
  vantagemPctEstimada: number;
  freteEstimadoPct: number;
  saldoVantagemPct: number;
  incentivosEstaduais: string[];
  explicacao: string[];
  recomendacao: string;
} {
  const ufEmpresa = (params.empresa?.uf ?? "").toUpperCase();
  const ufAlvo    = (params.ufAlvo ?? "").toUpperCase();
  const regime    = params.empresa?.mei ? "MEI"
    : params.empresa?.simplesNacional   ? "Simples Nacional"
    : "Lucro Presumido";

  const cargaEmpresa = CARGA_POR_REGIME[regime] ?? CARGA_POR_REGIME["Lucro Presumido"]!;
  const cargaLocal   = CARGA_POR_REGIME["Lucro Presumido"]!;
  const incEstadual  = INCENTIVOS_ESTADUAIS[ufEmpresa];

  // Carga efetiva com incentivo estadual
  const cargaEfetivaPct  = incEstadual ? cargaEmpresa.min * 0.7 : cargaEmpresa.max;
  const cargaLocalPct    = cargaLocal.max;
  const vantagemBruta    = Math.max(0, cargaLocalPct - cargaEfetivaPct);

  // Frete estimado: ~2% para estados vizinhos, ~5% para estados distantes
  const distanciaMap: Record<string, Record<string, number>> = {
    MT: { RO: 3, AM: 5, PA: 4, GO: 2, MS: 2, AC: 6, RR: 7 },
    GO: { RO: 4, MT: 2, MS: 2, DF: 1, MG: 2, SP: 2 },
    SP: { RJ: 1, MG: 1, PR: 1, SC: 2, RS: 3, RO: 6 },
  };
  const freteMap = distanciaMap[ufEmpresa] ?? {};
  const fretePct = freteMap[ufAlvo] ?? (ufEmpresa === ufAlvo ? 0 : 4);
  const saldoVantagem = Math.round(vantagemBruta - fretePct);

  const incentivos: string[] = [];
  if (incEstadual) incentivos.push(`${incEstadual.programa} (${ufEmpresa}): ${incEstadual.reducaoIcms} — ${incEstadual.detalhes}`);
  if (regime === "Simples Nacional") incentivos.push("Simples Nacional: carga ~8-11% all-in vs ~22-25% no Lucro Presumido");
  if (regime === "MEI")              incentivos.push("MEI: carga ~3-5%, menor carga tributária possível");

  const explicacao: string[] = [];
  if (ufEmpresa !== ufAlvo) {
    explicacao.push(`Empresa sediada em ${ufEmpresa}, vendendo para ${ufAlvo} — vantagem tributária supera custo de frete`);
  }
  if (vantagemBruta > 5) {
    explicacao.push(`Vantagem tributária estimada: ${vantagemBruta.toFixed(0)}% de margem a menos que concorrente local no regime padrão`);
  }
  if (incEstadual) {
    explicacao.push(`${ufEmpresa} tem ${incEstadual.programa}: ${incEstadual.reducaoIcms} — ICMS efetivo pode ser ${incEstadual.detalhes}`);
  }
  explicacao.push(`Frete estimado ${ufEmpresa}→${ufAlvo}: ~${fretePct}% do valor do contrato`);
  if (saldoVantagem > 0) {
    explicacao.push(`Saldo líquido estimado: +${saldoVantagem}% de vantagem de custo sobre empresa local (mesmo pagando frete)`);
  }

  const recomendacao = saldoVantagem > 0
    ? `Para competir: verifique se pode aderir ao Simples Nacional${incEstadual ? ` ou programas similares ao ${incEstadual.programa} na sua UF` : ""}. A vantagem tributária é estrutural.`
    : `A empresa de ${ufEmpresa} não tem vantagem tributária relevante em ${ufAlvo}. Investigue escala de compras ou fornecedores exclusivos.`;

  return {
    temVantagem: saldoVantagem > 0,
    ufEmpresa,
    ufAlvo,
    regimeEmpresa: regime,
    cargaEmpresaEstimada: `${cargaEfetivaPct.toFixed(0)}–${cargaEmpresa.max}%`,
    cargaLocalEstimada: `${cargaLocalPct}%`,
    vantagemPctEstimada: Math.round(vantagemBruta),
    freteEstimadoPct: fretePct,
    saldoVantagemPct: saldoVantagem,
    incentivosEstaduais: incentivos,
    explicacao,
    recomendacao,
  };
}

/** Analisa incentivos fiscais com base em regime e UF */
function analisarIncentivosFiscais(empresa: any): { regime: string; incentivos: string[]; observacao: string } {
  const incentivos: string[] = [];
  const uf = (empresa?.uf ?? "").toUpperCase();

  if (empresa?.mei) incentivos.push("MEI — isento de IR/CSLL/PIS/COFINS, recolhe DAS fixo");
  else if (empresa?.simplesNacional) incentivos.push("Simples Nacional — alíquota unificada reduzida (4–19,5% dependendo do anexo)");
  else if (["ME", "EPP"].some(p => (empresa?.porte ?? "").toUpperCase().includes(p))) incentivos.push("Possível optante pelo Simples (ME/EPP) — verificar");

  // Zona Franca de Manaus e região SUFRAMA
  if (["AM", "RR", "AP", "RO", "AC"].includes(uf))
    incentivos.push(`Possível incentivo SUFRAMA (${uf}) — isenção/redução IPI, II e crédito presumido ICMS`);
  if (uf === "AM")
    incentivos.push("Zona Franca de Manaus — isenção II + IPI + PIS/COFINS para produtos produzidos no polo industrial");

  // ZPE / Simples Exportador (check apenas pela UF)
  if (["CE", "PE", "RN", "BA"].includes(uf))
    incentivos.push(`UF com Zonas de Processamento de Exportação (ZPE) — verificar se empresa é beneficiária`);

  const regimeEstimado = empresa?.mei ? "MEI" : empresa?.simplesNacional ? "Simples Nacional" :
    parseFloat(String(empresa?.capitalSocial ?? "0")) > 1_000_000 ? "Provável Lucro Real/Presumido" : "Não identificado";

  return {
    regime: regimeEstimado,
    incentivos,
    observacao: incentivos.length === 0
      ? "Nenhum incentivo fiscal público identificado com base nos dados disponíveis."
      : "Incentivos baseados em dados públicos (Receita Federal + SUFRAMA). Para confirmar, consultar SPED/SEFAZ estadual.",
  };
}

/**
 * Busca empresas relacionadas por sobrenome dos sócios.
 * Estratégia: extrai sobrenomes raros → busca no PNCP → extrai CNPJs de fornecedores mencionados.
 */
async function fetchEmpresasFamiliares(
  socios: Array<{ nome: string | null }>,
  cnpjPrincipal: string,
): Promise<Array<{ cnpj: string; razaoSocial: string; uf: string | null; municipio: string | null; abertura: string | null; capital: string | null; simplesNacional: boolean; totalContratos: number; valorTotal: number; socios: Array<{ nome: string | null; qualificacao: string | null }> }>> {
  // Extrai sobrenomes únicos (último token do nome, mínimo 4 letras para evitar "DA", "DE"...)
  const sobrenomes = [...new Set(
    socios
      .map(s => s.nome?.trim().split(/\s+/).pop() ?? "")
      .filter(s => s.length >= 4)
  )];
  if (!sobrenomes.length) return [];

  const cnpjsEncontrados = new Map<string, { nome: string; valorTotal: number; contratos: number }>();

  await Promise.allSettled(
    sobrenomes.slice(0, 2).map(async (sobrenome) => {
      const data = await safeGet(
        `${PNCP_SEARCH}?q=${encodeURIComponent(sobrenome)}&tipos_documento=contrato&pagina=1&tam_pagina=50`,
        10000,
      );
      const items: any[] = data?.items ?? [];
      for (const item of items) {
        // Extrai CNPJ do fornecedor mencionado na descrição ou título (ex: "41.947.390/0001-99")
        const texto = `${item.title ?? ""} ${item.description ?? ""}`;
        const matches = texto.match(/\d{2}[\.\s]?\d{3}[\.\s]?\d{3}[\.\s\/]?\d{4}[\-\.]?\d{2}/g) ?? [];
        for (const m of matches) {
          const c = m.replace(/\D/g, "");
          if (c.length === 14 && c !== cnpjPrincipal) {
            const cur = cnpjsEncontrados.get(c) ?? { nome: item.orgao_nome ?? "", valorTotal: 0, contratos: 0 };
            cur.valorTotal += Number(item.valor_global) || 0;
            cur.contratos++;
            cnpjsEncontrados.set(c, cur);
          }
        }
        // Também verifica se o nome da empresa fornecedora contém o sobrenome
        const niFornecedor = item.ni_fornecedor ?? "";
        if (niFornecedor && niFornecedor !== cnpjPrincipal) {
          const cur = cnpjsEncontrados.get(niFornecedor) ?? { nome: "", valorTotal: 0, contratos: 0 };
          cur.valorTotal += Number(item.valor_global) || 0;
          cur.contratos++;
          cnpjsEncontrados.set(niFornecedor, cur);
        }
      }
    })
  );

  // Para cada CNPJ encontrado, busca dados cadastrais
  const resultados: any[] = [];
  await Promise.allSettled(
    [...cnpjsEncontrados.entries()].slice(0, 8).map(async ([cnpj, meta]) => {
      const raw = await fetchEmpresaCnpjWs(cnpj).catch(() => null);
      if (!raw?.razaoSocial) return;
      // Filtra: só inclui se o sobrenome aparece na razão social ou nos sócios
      const temSobrenome = sobrenomes.some(s =>
        raw.razaoSocial?.toUpperCase().includes(s.toUpperCase()) ||
        (raw.socios ?? []).some((sc: any) => sc.nome?.toUpperCase().includes(s.toUpperCase()))
      );
      if (!temSobrenome) return;
      resultados.push({
        cnpj,
        cnpjFormatado: formatCnpj(cnpj),
        razaoSocial: raw.razaoSocial,
        uf: raw.uf ?? null,
        municipio: raw.municipio ?? null,
        abertura: raw.dataAbertura ?? null,
        capital: raw.capitalSocial ?? null,
        simplesNacional: raw.simplesNacional ?? false,
        totalContratos: meta.contratos,
        valorTotal: Math.round(meta.valorTotal * 100) / 100,
        socios: (raw.socios ?? []).map((s: any) => ({ nome: s.nome, qualificacao: s.qualificacao })),
      });
    })
  );

  return resultados.sort((a, b) => b.valorTotal - a.valorTotal);
}

export async function GET(req: NextRequest) {
  const startTime = Date.now();
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const cnpj = (req.nextUrl.searchParams.get("cnpj") ?? "").trim().replace(/\D/g, "");
  if (cnpj.length !== 14) {
    return NextResponse.json({ error: "CNPJ inválido (14 dígitos)" }, { status: 400 });
  }

  const cacheKey = raioXCacheKey(cnpj);
  const cached = await getPncpCache(cacheKey);
  if (cached) return NextResponse.json(cached);

  try {
    logger.info({ cnpj }, "[raio-x] iniciando análise");

    // 1. Dados cadastrais primeiro (precisamos do nome para buscar contratos)
    // Tenta cnpj.ws (mais rico) → fallback ReceitaWS → fallback PNCP
    let [cnpjWsRaw, pncpRaw] = await Promise.all([
      fetchEmpresaCnpjWs(cnpj),
      fetchEmpresa(cnpj),
    ]);

    let empresaRaw: any = cnpjWsRaw;
    let fonteEmpresa: "cnpjws" | "pncp" | "receitaws" | null = cnpjWsRaw ? "cnpjws" : null;

    if (!empresaRaw && pncpRaw) {
      empresaRaw = pncpRaw;
      fonteEmpresa = "pncp";
    }
    if (!empresaRaw) {
      empresaRaw = await fetchEmpresaReceitaWS(cnpj);
      if (empresaRaw) fonteEmpresa = "receitaws";
    }

    const empresa = empresaRaw ? {
      razaoSocial: empresaRaw.razaoSocial ?? empresaRaw.nome ?? empresaRaw.nomeRazaoSocial ?? null,
      nomeFantasia: empresaRaw.nomeFantasia ?? null,
      porte: empresaRaw.porte ?? empresaRaw.descricaoPorte ?? null,
      municipio: empresaRaw.municipio ?? empresaRaw.municipioNome ?? null,
      uf: empresaRaw.uf ?? empresaRaw.ufSigla ?? null,
      situacao: empresaRaw.situacaoCadastral ?? empresaRaw.situacao ?? null,
      cnae: empresaRaw.cnae ?? empresaRaw.cnaeDescricao ?? empresaRaw.cnaePrincipal ?? null,
      cnaeSubclasse: empresaRaw.cnaeSubclasse ?? null,
      cnaesSecundarios: empresaRaw.cnaesSecundarios ?? [],
      telefone: empresaRaw.telefone ?? null,
      email: empresaRaw.email ?? null,
      logradouro: empresaRaw.logradouro ?? null,
      numero: empresaRaw.numero ?? null,
      bairro: empresaRaw.bairro ?? null,
      cep: empresaRaw.cep ?? null,
      naturezaJuridica: empresaRaw.naturezaJuridica ?? null,
      dataAbertura: empresaRaw.dataAbertura ?? null,
      capitalSocial: empresaRaw.capitalSocial ?? null,
      simplesNacional: empresaRaw.simplesNacional ?? false,
      mei: empresaRaw.mei ?? false,
      socios: empresaRaw.socios ?? [],
      cnpjRaiz: empresaRaw.cnpjRaiz ?? cnpj.slice(0, 8),
    } : null;

    const ufEmpresa = empresa?.uf ?? "SP";

    // 1b. Busca contratos reais pelo nome da empresa via Search API
    const razaoSocialSearch = empresa?.razaoSocial ?? "";
    const contratacoes = razaoSocialSearch
      ? await fetchContratacoes(razaoSocialSearch, cnpj)
      : [];

    // 2. Busca itens vendidos + concorrentes + sanções + vínculos + fornecedores (compras do órgão) em paralelo
    const [itensVendidos, concorrentes, sancoes, vinculosGoverno, empresasFamiliares, fornecedoresDoConcorrente] = await Promise.all([
      fetchItensVendidos(contratacoes, cnpj),
      fetchConcorrentes(contratacoes, cnpj),
      fetchSancoes(cnpj),
      cruzarSociosServidores(empresa?.socios ?? []),
      fetchEmpresasFamiliares(empresa?.socios ?? [], cnpj),
      fetchFornecedoresDoConcorrente(cnpj),
    ]);

    // NCMs não são mais extraídos (removido: usa descrição dos itens diretamente)
    const ncmsEncontrados: string[] = [];
    const importacoesRaw: any[] = [];

    // 5. Análise das contratações ganhas
    const porOrgao = new Map<string, { count: number; valorTotal: number; ufs: Set<string> }>();
    const porUf = new Map<string, { count: number; valorTotal: number }>();
    const porMes = new Map<string, number>();
    const porAno = new Map<number, { count: number; valorTotal: number }>();
    let valorTotalVendido = 0;

    for (const c of contratacoes) {
      const orgao = c.orgaoEntidade?.razaoSocial ?? c.orgaoNome ?? "Desconhecido";
      const uf = c.uf ?? c.unidadeOrgao?.ufSigla ?? "BR";
      const valor = c.valorTotalHomologado ?? c.valorTotalEstimado ?? 0;
      const data = c.dataPublicacaoPncp ? new Date(c.dataPublicacaoPncp) : null;

      valorTotalVendido += valor;

      // Por órgão
      if (!porOrgao.has(orgao)) porOrgao.set(orgao, { count: 0, valorTotal: 0, ufs: new Set() });
      const o = porOrgao.get(orgao)!;
      o.count++; o.valorTotal += valor; o.ufs.add(uf);

      // Por UF
      if (!porUf.has(uf)) porUf.set(uf, { count: 0, valorTotal: 0 });
      const u = porUf.get(uf)!;
      u.count++; u.valorTotal += valor;

      // Por mês
      if (data) {
        const mes = data.toLocaleString("pt-BR", { month: "long" });
        porMes.set(mes, (porMes.get(mes) ?? 0) + 1);
        const ano = data.getFullYear();
        if (!porAno.has(ano)) porAno.set(ano, { count: 0, valorTotal: 0 });
        porAno.get(ano)!.count++;
        porAno.get(ano)!.valorTotal += valor;
      }
    }

    // Top órgãos (maiores clientes)
    const topOrgaos = Array.from(porOrgao.entries())
      .map(([nome, d]) => ({
        nome,
        totalLicitacoes: d.count,
        valorTotal: Math.round(d.valorTotal * 100) / 100,
        percentual: valorTotalVendido > 0 ? Math.round((d.valorTotal / valorTotalVendido) * 1000) / 10 : 0,
        ufs: Array.from(d.ufs),
      }))
      .sort((a, b) => b.valorTotal - a.valorTotal)
      .slice(0, 10);

    // Atuação por UF
    const atuacaoPorUf = Array.from(porUf.entries())
      .map(([uf, d]) => ({
        uf,
        totalLicitacoes: d.count,
        valorTotal: Math.round(d.valorTotal * 100) / 100,
      }))
      .sort((a, b) => b.valorTotal - a.valorTotal);

    // Sazonalidade
    const sazonalidade = Array.from(porMes.entries())
      .map(([mes, count]) => ({ mes, count }))
      .sort((a, b) => b.count - a.count);

    // Evolução anual
    const evolucaoAnual = Array.from(porAno.entries())
      .map(([ano, d]) => ({ ano, totalLicitacoes: d.count, valorTotal: Math.round(d.valorTotal * 100) / 100 }))
      .sort((a, b) => a.ano - b.ano);

    // 6. Análise de importações (desativada — NCMs removidos; mantido por compatibilidade)
    const analiseImportacoes: any[] = [];
    if (false) {
      // Bloco preservado para reativação futura
      const custoBRLEstimado = 0;
      const ncmDesc = null;
      const valorMedioVenda = null;
      const custoPorUnidade = null;
      const margemEstimada = null;

    }

    // Licitações recentes
    const licitacoesRecentes = contratacoes.slice(0, 20).map((c: any) => ({
      numeroControle: c.numeroControlePNCP ?? `${c.anoCompra}/${c.sequencialCompra}`,
      orgao: c.orgaoEntidade?.razaoSocial ?? c.orgaoNome ?? "—",
      objeto: (c.objetoCompra ?? c.descricao ?? "").slice(0, 100),
      valor: c.valorTotalHomologado ?? c.valorTotalEstimado ?? 0,
      uf: c.unidadeOrgao?.ufSigla ?? c.uf ?? "BR",
      data: c.dataPublicacaoPncp ?? null,
      modalidade: c.modalidadeNome ?? null,
      pncpUrl: c.numeroControlePNCP
        ? `https://pncp.gov.br/app/editais/${cnpj}/${c.anoCompra}/${String(c.sequencialCompra).padStart(8, "0")}`
        : null,
    }));

    // Índice de concentração (HHI simplificado)
    const hhi = topOrgaos.reduce((sum, o) => sum + Math.pow(o.percentual / 100, 2), 0);
    const riscoConcentracao = hhi > 0.25 ? "alto" : hhi > 0.15 ? "médio" : "baixo";

    // Score de inteligência competitiva
    const insights: string[] = [];
    if (topOrgaos[0]) insights.push(`Maior cliente: ${topOrgaos[0].nome} (${topOrgaos[0].percentual}% do volume)`);
    if (riscoConcentracao === "alto") insights.push("⚠️ Alta concentração em poucos órgãos — empresa vulnerável a perda de cliente");
    if (sazonalidade[0]) insights.push(`Pico de atividade: ${sazonalidade[0].mes} (${sazonalidade[0].count} licitações)`);
    if (analiseImportacoes[0]?.margemEstimadaPct != null) {
      insights.push(`Margem estimada de revenda: ${analiseImportacoes[0].margemEstimadaPct}% (baseado em CIF × ARP)`);
    }
    if (analiseImportacoes[0]?.paisesOrigem[0]) {
      insights.push(`Principal origem de importação: ${analiseImportacoes[0].paisesOrigem[0].pais}`);
    }
    if (evolucaoAnual.length >= 2) {
      const ultimo = evolucaoAnual[evolucaoAnual.length - 1];
      const penultimo = evolucaoAnual[evolucaoAnual.length - 2];
      const crescimento = penultimo.valorTotal > 0
        ? Math.round(((ultimo.valorTotal - penultimo.valorTotal) / penultimo.valorTotal) * 100)
        : 0;
      insights.push(`Crescimento anual: ${crescimento > 0 ? "+" : ""}${crescimento}% em volume (${ultimo.ano} vs ${penultimo.ano})`);
    }
    if (empresa?.socios?.length) {
      insights.push(`Sócios: ${empresa.socios.map((s: any) => s.nome).join(", ")}`);
    }
    if (empresa?.capitalSocial) {
      insights.push(`Capital social declarado: R$ ${parseFloat(empresa.capitalSocial).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`);
    }
    if (concorrentes.length > 0) {
      insights.push(`${concorrentes.length} concorrentes identificados nos mesmos órgãos compradores`);
    }

    const duration = Date.now() - startTime;
    logger.info({ cnpj, licitacoes: contratacoes.length, ncms: ncmsEncontrados.length, durationMs: duration }, "[raio-x] concluído");

    const redFlags = calcularRedFlags({ empresa, valorTotalVendido, topOrgaos, totalLicitacoes: contratacoes.length, evolucaoAnual, sancoes });
    const incentivosFiscais = analisarIncentivosFiscais(empresa);

    // Detecta UF onde a empresa mais vende (pode ser diferente da UF sede)
    const ufMaisVendida = atuacaoPorUf[0]?.uf ?? empresa?.uf ?? "";
    const vantagemCompetitiva = analisarVantagemCompetitiva({
      empresa,
      ufAlvo: ufMaisVendida,
      valorMedioContratos: contratacoes.length > 0 ? valorTotalVendido / contratacoes.length : 0,
      itensVendidos,
    });

    const responsePayload = {
      cnpj,
      cnpjFormatado: formatCnpj(cnpj),
      empresa,
      fonteEmpresa,
      notaEmpresa: fonteEmpresa === "cnpjws"
        ? "Dados cadastrais via cnpj.ws (Receita Federal dados abertos)."
        : fonteEmpresa === "receitaws"
          ? "Dados cadastrais via ReceitaWS."
          : fonteEmpresa === null
            ? "Dados cadastrais não encontrados."
            : "Dados cadastrais via PNCP.",
      resumo: {
        totalLicitacoesGanhas: contratacoes.length,
        valorTotalVendido: Math.round(valorTotalVendido * 100) / 100,
        valorMedioLicitacao: contratacoes.length > 0 ? Math.round((valorTotalVendido / contratacoes.length) * 100) / 100 : 0,
        totalOrgaosAtendidos: porOrgao.size,
        totalUfsAtendidas: porUf.size,
        riscoConcentracao,
        ncmsIdentificados: ncmsEncontrados,
      },
      topOrgaos,
      atuacaoPorUf,
      sazonalidade,
      evolucaoAnual,
      licitacoesRecentes,
      itensVendidos,
      analiseImportacoes,
      concorrentes,
      sancoes,
      vinculosGoverno,
      redFlags,
      incentivosFiscais,
      vantagemCompetitiva,
      empresasFamiliares,
      fornecedoresDoConcorrente,
      insights,
      notaSocios: "CPFs dos sócios são mascarados por lei (LGPD). Para cruzamento completo de empresas ligadas pelos mesmos sócios é necessário acesso à base completa da Receita Federal.",
      notaTransparencia: !TRANSP_KEY ? "⚠️ TRANSPARENCIA_API_KEY não configurada — CEIS/CNEP e cruzamento com servidores desativados. Cadastre em portaldatransparencia.gov.br/api-de-dados/cadastrar-email" : "Portal Transparência ativo.",
      tempoAnaliseMs: duration,
    };
    await setPncpCache(cacheKey, responsePayload, CACHE_TTL_6H);
    return NextResponse.json(responsePayload);

  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Erro na análise";
    logger.error({ cnpj, err: msg }, "[raio-x] erro");
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

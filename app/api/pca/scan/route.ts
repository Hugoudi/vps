/**
 * POST /api/pca/scan
 *
 * Disparo manual do scan PCA — autenticado via sessão do usuário.
 * Suporta paginação por cursor para contornar o limite de 60s do Vercel:
 *   - 1ª chamada: { uf, termo } → retorna items + nextCursor + orgaosCache
 *   - Chamadas seguintes: { uf, termo, cursor, orgaosCache } → continua de onde parou
 *   - Quando nextCursor === null → varredura completa
 */

import { NextRequest, NextResponse } from "next/server"
import { requirePermission } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { fetchPcaUnits, fetchPcaItems, matchPcaItems, buildPcaUrl, fetchPncpOpenProposals } from "@/lib/pncp"

// ── Nicho inference (mesma lógica do Radar) ──────────────────────────────

const NICHO_RULES: Array<{ label: string; terms: string[] }> = [
  // "servidor" removido — bate em "servidor público" (cargo, não equipamento)
  // "rede" removido — bate em "rede de esgotos", "rede predial", etc.
  { label: "TI", terms: ["computador", "notebook", "impressora", "software", "switch", "licenca", "sistema informatizado", "aplicativo", "hardware", "datacenter", "data center", "servidor de dados", "servidor web", "ativo de ti"] },
  { label: "Saúde", terms: ["hospital", "medic", "ambulator", "insumo hospitalar", "laborator", "odontolog", "enferm", "vacina", "farmaceutico", "diagnostico"] },
  { label: "Mobiliário", terms: ["cadeira", "mesa", "armario", "estante", "mobiliario", "gaveteiro", "escritorio", "moveis"] },
  { label: "Limpeza", terms: ["limpeza", "detergente", "sabao", "desinfetante", "higiene", "coleta de residuo", "coleta de lixo"] },
  { label: "Alimentos", terms: ["alimento", "merenda", "genero alimenticio", "arroz", "feijao", "carne", "leite", "nutricao", "refeicao"] },
  { label: "Construção", terms: ["cimento", "tijolo", "obra", "construcao", "manutencao predial", "reforma", "pavimentacao"] },
  { label: "Veículos", terms: ["veiculo", "automovel", "onibus", "caminhao", "combustivel", "frota"] },
  { label: "Serviços", terms: ["consultoria", "terceirizacao", "locacao de", "suporte tecnico", "assessoria", "capacitacao", "treinamento"] },
  { label: "Uniforme", terms: ["uniforme", "vestuario", "calcado", "botina", "epi", "equipamento de protecao"] },
  { label: "Papelaria", terms: ["papel", "caneta", "lapis", "caderno", "toner", "cartucho"] },
];

function normalizeNicho(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function matchNichoTerm(txt: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(txt);
}

function inferNicho(descricao: string): string | null {
  const txt = normalizeNicho(descricao);
  for (const rule of NICHO_RULES) {
    if (rule.terms.some((t) => matchNichoTerm(txt, t))) return rule.label;
  }
  return null;
}

function calcConfianca(ocorrencias: number | null): "alta" | "média" | "baixa" {
  if (!ocorrencias || ocorrencias < 2) return "baixa";
  if (ocorrencias < 5) return "média";
  return "alta";
}

export const runtime = "nodejs"
export const maxDuration = 55

const MAX_PROPOSAL_PAGES = 100  // até 5000 propostas para descobrir órgãos
const MAX_UNITS_PER_ORGAN = 5
const MAX_UNITS_PER_ORGAN_DEEP = 20
const ORGANS_PER_BATCH = 6
const ORGAN_TIMEOUT_MS = 25000
const MAX_ORGANS_FROM_UF = 50
const CACHE_HOURS = 6
const API_RETRIES = 3
const API_RETRY_DELAY_MS = 1000

// Fallback: CNPJs curados por UF para quando a API consulta/v1 está fora do ar
// Estes órgãos têm PCA publicado no PNCP
const UF_ORGAOS_FALLBACK: Record<string, Array<{ cnpj: string; nome: string }>> = {
  RO: [
    { cnpj: "05903125000145", nome: "Municipio de Porto Velho" },
    { cnpj: "00394585000171", nome: "Estado de Rondonia" },
    { cnpj: "04564530000113", nome: "SEC. Educacao de RO" },
    { cnpj: "04092672000125", nome: "Municipio de Ji-Parana" },
    { cnpj: "04104816000116", nome: "Municipio de Ariquemes" },
    { cnpj: "04092714000128", nome: "Municipio de Cacoal" },
    { cnpj: "04092706000181", nome: "Municipio de Vilhena" },
    { cnpj: "04394805000118", nome: "Municipio de Rolim de Moura" },
    { cnpj: "04092680000171", nome: "Municipio de Pimenta Bueno" },
    { cnpj: "04380507000179", nome: "Municipio de Ouro Preto do Oeste" },
  ],
}

async function fetchWithRetry(url: string, timeoutMs = 8000, retries = API_RETRIES): Promise<Response | null> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (res.status === 429) {
        await new Promise(r => setTimeout(r, API_RETRY_DELAY_MS * attempt * 2))
        continue
      }
      return res
    } catch {
      if (attempt < retries) await new Promise(r => setTimeout(r, API_RETRY_DELAY_MS * attempt))
    }
  }
  return null
}

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  const orgId = user.organizationId
  if (!orgId && !user.isSuperAdmin) return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })

  const body = await req.json().catch(() => ({}))
  const uf: string | undefined = body?.uf
  const termo: string | undefined = body?.termo?.trim()
  const cursor: number = typeof body?.cursor === "number" ? body.cursor : 0
  const orgaosCache: Array<{ orgaoCnpj: string; orgaoNome: string }> | undefined = body?.orgaosCache

  const ano = new Date().getFullYear()

  const kws = orgId ? await prisma.pncpKeyword.findMany({
    where: { organizationId: orgId, isActive: true },
    select: { keyword: true },
  }) : []

  const isDeepSearch = Boolean(uf)
  const hasExplicitTerm = Boolean(termo)

  let keywords: string[]
  if (isDeepSearch && !hasExplicitTerm) {
    keywords = []
  } else {
    keywords = [...kws.map((k) => k.keyword), ...(hasExplicitTerm ? [termo!] : [])]
  }

  if (!keywords.length && !isDeepSearch) {
    return NextResponse.json({ message: "Selecione uma UF ou informe uma palavra-chave." })
  }

  // ── Cache: se busca por UF sem termo específico, tenta retornar do banco primeiro ──
  // Só usa cache quando busca por UF sem termo (termo exige filtro dinâmico)
  if (cursor === 0 && !orgaosCache && uf && !hasExplicitTerm && orgId) {
    const cacheThreshold = new Date(Date.now() - CACHE_HOURS * 60 * 60 * 1000)
    const recentCount = await prisma.pcaMatch.count({
      where: {
        organizationId: orgId,
        uf,
        createdAt: { gte: cacheThreshold },
      },
    })
    if (recentCount > 0) {
      // Tem dados recentes no banco — retorna do cache
      const cached = await prisma.pcaMatch.findMany({
        where: { organizationId: orgId, uf, createdAt: { gte: cacheThreshold } },
        orderBy: { valorTotal: "desc" },
      })
      const items = cached.map((r) => ({
        id: r.id,
        orgaoCnpj: r.orgaoCnpj,
        orgaoNome: r.orgaoNome,
        descricao: r.descricao,
        valorTotal: r.valorTotal,
        matchedKeyword: r.matchedKeyword,
        pncpOrgaoUrl: r.pncpOrgaoUrl,
        dataDesejada: r.dataDesejada,
        createdAt: r.createdAt.toISOString(),
        categoriaItem: r.categoriaItem,
        sequencialPca: r.sequencialPca,
        numeroItem: r.numeroItem,
        nicho: inferNicho(r.descricao),
        cicloDias: null,
        ocorrencias: null,
        previsaoPublicacao: null,
        confianca: "baixa" as const,
      }))
      return NextResponse.json({
        matches: items.length,
        items,
        totalItems: items.length,
        nextCursor: null,
        completo: true,
        fromCache: true,
        atualizadoEm: cached[0]?.createdAt?.toISOString(),
      })
    }
  }

  const since = new Date(Date.now() - 180 * 86_400_000)
  let allOrgaos: Array<{ orgaoCnpj: string; orgaoNome: string }> = orgaosCache ?? []

  // Na primeira chamada descobre a lista de órgãos
  if (cursor === 0 && !orgaosCache) {
    let orgaosToScan: Array<{ orgaoCnpj: string; orgaoNome: string }> = []

    if (uf) {
      const future = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "")
      const orgaosMap = new Map<string, string>()

      // ── Tentativa 1: propostas abertas com filtro UF (com retry) ──
      try {
        const firstRes = await fetchWithRetry(
          `https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=${future}&uf=${encodeURIComponent(uf)}&tamanhoPagina=50&pagina=1`
        )
        if (firstRes && firstRes.ok) {
          const firstJson = await firstRes.json().catch(() => null)
          const totalPags: number = firstJson?.totalPaginas ?? 1
          const firstData = firstJson?.data ?? []

          for (const p of firstData) {
            const c = p.orgaoEntidade?.cnpj
            const n = p.orgaoEntidade?.razaoSocial
            if (c && !orgaosMap.has(c)) orgaosMap.set(c, n || `Órgão ${c.slice(0, 8)}...`)
          }

          // Busca páginas restantes em paralelo (máx MAX_PROPOSAL_PAGES), cada uma com retry
          const extraPages = Array.from({ length: Math.min(totalPags, MAX_PROPOSAL_PAGES) - 1 }, (_, i) => i + 2)
          const extraResults = await Promise.all(
            extraPages.map(async p => {
              const r = await fetchWithRetry(
                `https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=${future}&uf=${encodeURIComponent(uf)}&tamanhoPagina=50&pagina=${p}`
              )
              if (!r || !r.ok) return []
              const j = await r.json().catch(() => null)
              return j?.data ?? []
            })
          )
          for (const pageData of extraResults) {
            for (const p of pageData) {
              const c = p.orgaoEntidade?.cnpj
              const n = p.orgaoEntidade?.razaoSocial
              if (c && !orgaosMap.has(c)) orgaosMap.set(c, n || `Órgão ${c.slice(0, 8)}...`)
            }
          }
        }
      } catch { /* fallback abaixo */ }

      // ── Tentativa 2: contratos recentes com filtro UF (com retry) ──
      if (orgaosMap.size === 0 && uf) {
        try {
          const dataInicial = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "")
          const dataFinal = new Date().toISOString().slice(0, 10).replace(/-/g, "")
          for (let pagina = 1; pagina <= 5; pagina++) {
            const res = await fetchWithRetry(
              `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataInicial}&dataFinal=${dataFinal}&uf=${encodeURIComponent(uf)}&tamanhoPagina=50&pagina=${pagina}`
            )
            if (!res || !res.ok) break
            const json = await res.json().catch(() => null)
            const data = json?.data ?? []
            if (!data.length) break
            for (const c of data) {
              const cnpj = c.orgaoEntidade?.cnpj || c.cnpjOrgao
              const nome = c.orgaoEntidade?.razaoSocial || c.nomeRazaoSocialFornecedor
              if (cnpj && !orgaosMap.has(cnpj)) orgaosMap.set(cnpj, nome || `Órgão ${cnpj.slice(0, 8)}...`)
            }
            if (data.length < 50) break
          }
        } catch { /* próximo fallback */ }
      }

      // ── Tentativa 3: cadastro de órgãos do PNCP (sem filtro UF — pagina mais para compensar) ──
      if (orgaosMap.size === 0 && uf) {
        try {
          for (let pagina = 1; pagina <= 3; pagina++) {
            const orgRes = await fetchWithRetry(
              `https://pncp.gov.br/api/pncp/v1/orgaos?tamanhoPagina=50&pagina=${pagina}`,
              10000
            )
            if (!orgRes || !orgRes.ok) break
            const orgJson = await orgRes.json().catch(() => null)
            const orgData = orgJson?.data ?? orgJson?.resultado ?? orgJson?.orgaos ?? orgJson ?? []
            const lista = Array.isArray(orgData) ? orgData : []
            if (!lista.length) break
            for (const o of lista) {
              const c = o.cnpj || o.cpfCnpj || o.cnpjOrgao
              const n = o.razaoSocial || o.nome || o.nomeOrgao
              if (c && !orgaosMap.has(c)) orgaosMap.set(c, n || `Órgão ${String(c).slice(0, 8)}...`)
            }
            if (lista.length < 50) break
          }
        } catch { /* continua vazio */ }
      }

      // ── Tentativa 4: lista curada de CNPJs por UF (quando consulta/v1 está fora do ar) ──
      if (orgaosMap.size === 0 && uf) {
        const fallback = UF_ORGAOS_FALLBACK[uf.toUpperCase()]
        if (fallback) {
          for (const o of fallback) {
            if (!orgaosMap.has(o.cnpj)) orgaosMap.set(o.cnpj, o.nome)
          }
        }
      }

      orgaosToScan = Array.from(orgaosMap.entries())
        .map(([orgaoCnpj, orgaoNome]) => ({ orgaoCnpj, orgaoNome }))
        .slice(0, MAX_ORGANS_FROM_UF)
    }

    // Fallback: histórico de notificações PNCP
    if (orgaosToScan.length === 0 && !uf && orgId) {
      const pncpOrgaos = await prisma.pncpNotification.groupBy({
        by: ["orgaoCnpj", "orgaoNome"],
        where: { organizationId: orgId, createdAt: { gte: since } },
        _count: { orgaoCnpj: true },
        orderBy: { _count: { orgaoCnpj: "desc" } },
        take: MAX_ORGANS_FROM_UF,
      })
      orgaosToScan = pncpOrgaos.map(o => ({ orgaoCnpj: o.orgaoCnpj, orgaoNome: o.orgaoNome }))
    }

    // Último fallback: PcaMatch anteriores
    if (orgaosToScan.length === 0 && !uf && orgId) {
      const pcaOrgaos = await prisma.pcaMatch.groupBy({
        by: ["orgaoCnpj", "orgaoNome"],
        where: { organizationId: orgId },
        _count: { orgaoCnpj: true },
        orderBy: { _count: { orgaoCnpj: "desc" } },
        take: MAX_ORGANS_FROM_UF,
      })
      orgaosToScan = pcaOrgaos.map(o => ({ orgaoCnpj: o.orgaoCnpj, orgaoNome: o.orgaoNome }))
    }

    allOrgaos = orgaosToScan
  }

  if (allOrgaos.length === 0) {
    return NextResponse.json({
      matches: 0,
      message: uf
        ? `Nenhum órgão encontrado em ${uf}. Tente novamente.`
        : "Nenhum órgão encontrado. Selecione uma UF ou configure palavras-chave.",
    })
  }

  const batch = allOrgaos.slice(cursor, cursor + ORGANS_PER_BATCH)
  const nextCursor = cursor + ORGANS_PER_BATCH < allOrgaos.length
    ? cursor + ORGANS_PER_BATCH
    : null

  const maxUnits = isDeepSearch ? MAX_UNITS_PER_ORGAN_DEEP : MAX_UNITS_PER_ORGAN

  // ── Busca RadarOrgao dos órgãos do lote (para enriquecer previsão) ──
  const radarMap = new Map<string, { ocorrencias: number; intervaloDias: number; proximaEstimada: Date | null }>();
  try {
    const cnpjs = batch.map((o) => o.orgaoCnpj);
    const radarRows = await prisma.radarOrgao.findMany({
      where: { cnpjOrgao: { in: cnpjs } },
      orderBy: { ocorrencias: "desc" },
    });
    for (const r of radarRows) {
      if (!radarMap.has(r.cnpjOrgao!)) {
        radarMap.set(r.cnpjOrgao!, {
          ocorrencias: r.ocorrencias,
          intervaloDias: r.intervaloDias,
          proximaEstimada: r.proximaEstimada,
        });
      }
    }
  } catch { /* ignora erro no radar */ }

  // dbRows: coletados durante o scan e salvos em batch único no final
  // (evita centenas de upserts individuais que saturavam o pool de conexões)
  const dbRows: Array<{
    organizationId: string
    orgaoCnpj: string
    orgaoNome: string
    sequencialPca: number
    numeroItem: number
    descricao: string
    valorTotal: number
    categoriaItem: string | null
    dataDesejada: string | null
    matchedKeyword: string
    pncpOrgaoUrl: string
    uf: string | null
  }> = []

  const scannedItems: Array<{
    id: string
    orgaoCnpj: string
    orgaoNome: string
    sequencialPca: number
    numeroItem: number
    descricao: string
    valorTotal: number
    categoriaItem: string | null
    dataDesejada: string | null
    matchedKeyword: string
    pncpOrgaoUrl: string
    nicho: string | null
    cicloDias: number | null
    ocorrencias: number | null
    previsaoPublicacao: string | null
    confianca: "alta" | "média" | "baixa"
  }> = []

  const timeout = (ms: number) => new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))

  // Processa órgãos do lote em paralelo, cada um com timeout individual
  await Promise.all(batch.map(async (orgao) => {
    const { orgaoCnpj, orgaoNome: nomeDescoberto } = orgao
    const radar = radarMap.get(orgaoCnpj);
    try {
      await Promise.race([
        timeout(ORGAN_TIMEOUT_MS),
        (async () => {
      const units = await fetchPcaUnits(orgaoCnpj, ano, 1)
      // Busca itens de todas as unidades em paralelo
      await Promise.all(units.slice(0, maxUnits).map(async (unit) => {
        const orgaoNome = unit.razaoSocial || unit.nomeUnidade || nomeDescoberto || "Órgão não identificado"
        const items = await fetchPcaItems(orgaoCnpj, ano, unit.sequencialPca)
        const matched = keywords.length > 0
          ? matchPcaItems(items, keywords)
          : items.map(item => ({ item, keyword: "(todos)" }))
        for (const { item, keyword } of matched) {
          const pcaUrl = buildPcaUrl(orgaoCnpj, ano)
          const nicho = inferNicho(item.descricao)
          // Previsão: dataDesejada do PCA ± ciclo histórico do Radar
          let previsao: string | null = null
          if (item.dataDesejada && radar?.intervaloDias) {
            const base = new Date(item.dataDesejada)
            base.setDate(base.getDate() - Math.round(radar.intervaloDias / 2))
            previsao = base.toISOString().slice(0, 10)
          } else if (radar?.proximaEstimada) {
            previsao = radar.proximaEstimada.toISOString().slice(0, 10)
          }
          scannedItems.push({
            id: `${orgaoCnpj}-${item.sequencialPca}-${item.numeroItem}`,
            orgaoCnpj,
            orgaoNome,
            sequencialPca: item.sequencialPca,
            numeroItem: item.numeroItem,
            descricao: item.descricao,
            valorTotal: item.valorTotal,
            categoriaItem: item.categoriaItemPcaNome ?? null,
            dataDesejada: item.dataDesejada ?? null,
            matchedKeyword: keyword,
            pncpOrgaoUrl: pcaUrl,
            nicho,
            cicloDias: radar?.intervaloDias ?? null,
            ocorrencias: radar?.ocorrencias ?? null,
            previsaoPublicacao: previsao,
            confianca: calcConfianca(radar?.ocorrencias ?? null),
          })
          if (orgId) dbRows.push({
            organizationId: orgId,
            orgaoCnpj,
            orgaoNome,
            uf: uf || null,
            sequencialPca:  item.sequencialPca,
            numeroItem:     item.numeroItem,
            descricao:      item.descricao,
            valorTotal:     item.valorTotal,
            categoriaItem:  item.categoriaItemPcaNome ?? null,
            dataDesejada:   item.dataDesejada ?? null,
            matchedKeyword: keyword,
            pncpOrgaoUrl:   pcaUrl,
          })
        }
      }))
        })(),
      ])
    } catch { /* ignora timeout ou erros por órgão */ }
  }))

  // Salva em lote único — 1 conexão DB no lugar de N conexões simultâneas
  let totalUpserted = 0
  if (orgId && dbRows.length > 0) {
    try {
      const result = await prisma.pcaMatch.createMany({
        data: dbRows,
        skipDuplicates: true,
      })
      totalUpserted = result.count
    } catch { /* falha silenciosa no cache — dados já foram retornados */ }
  }

  return NextResponse.json({
    matches: totalUpserted,
    items: scannedItems,
    totalItems: scannedItems.length,
    nextCursor,
    orgaosCache: allOrgaos,
    totalOrgaosComPca: allOrgaos.length,
    completo: nextCursor === null,
    progresso: { atual: Math.min(cursor + ORGANS_PER_BATCH, allOrgaos.length), total: allOrgaos.length },
  })
}

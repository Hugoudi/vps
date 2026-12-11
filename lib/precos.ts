/**
 * lib/precos.ts
 *
 * Radar de Preços — busca valores unitários praticados em atas de registro
 * de preço do PNCP, filtrados por UF e janela de meses.
 *
 * Estratégia (rápida por design):
 *  1. Filtro local no PncpContratoCache — atas por UF/janela/termo no objeto
 *     (indexado, sem tocar o PNCP)
 *  2. Hidratação sob demanda — só das atas candidatas sem itens gravados:
 *     GET /pncp/v1/orgaos/{cnpj}/atas/{ano}/{seq}/itens (1 request por ata)
 *  3. Match por tokens normalizados na descrição + agregados (min/mediana/max)
 *
 * Tabela PncpItemPreco criada via SQL (db push bloqueado por drift em Bid) —
 * acesso via $queryRaw até o client ser regenerado.
 */

import { prisma } from "@/lib/db"
import { Prisma } from "@prisma/client"
import { normalizeCidadeNome, canonicalCidade } from "@/lib/cidades"
import { randomUUID } from "crypto"

const PNCP_INTERNO = "https://pncp.gov.br/api/pncp/v1"

const ATA_TIPO_ID = 99
const MAX_HIDRATAR_POR_BUSCA = 12

// ─── Normalização de termo ────────────────────────────────────────────────────

/** "café 3 corações" → ["cafe", "3", "coracoes"] — AND entre tokens */
export function tokenize(q: string): string[] {
  return normalizeCidadeNome(q)
    .split(" ")
    .filter((t) => t.length >= 2 || /^\d$/.test(t))
}

function matchTokens(norm: string, tokens: string[]): boolean {
  return tokens.every((t) => norm.includes(t))
}

// ─── Parse de chaves PNCP ─────────────────────────────────────────────────────

/** "18457226000181-1-000015/2023" → { cnpj, ano, seq } (tipo 1 = compra) */
function parseCompraKey(key: string): { cnpj: string; ano: string; seq: number } | null {
  const m = key.match(/^(\d{14})-1-(\d+)\/(\d{4})$/)
  if (!m) return null
  return { cnpj: m[1], seq: parseInt(m[2], 10), ano: m[3] }
}

async function pncpGet(url: string): Promise<any> {
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    })
    if (!r.ok) return null
    return r.json().catch(() => null)
  } catch {
    return null
  }
}

// ─── Hidratação: itens de uma ata → PncpItemPreco ─────────────────────────────

interface CacheRow {
  id: string
  numeroControlePNCP: string   // ata: ataKey[+cnpjFornecedor] | contrato: chave própria
  numeroControlePncpCompra: string | null
  tipoContratoId: number | null // 99 = ATA
  cnpjOrgao: string | null
  nomeOrgao: string | null
  ufOrgao: string | null
  municipioOrgao: string | null
  objeto: string | null
  dataPublicacao: Date
  dataVigenciaFim: Date | null
  urlContrato: string | null
  itensFetchedAt: Date | null
}

/** Remove o sufixo "-cnpjFornecedor" que o sync-atas concatena na chave */
function ataKeyPura(numeroControlePNCP: string): string {
  return numeroControlePNCP.replace(/-\d{14}$/, "")
}

/** ataKey "cnpj-1-seq/ano-seqAta" → compraKey "cnpj-1-seq/ano" */
function compraKeyFromAta(ataKey: string): string | null {
  const m = ataKey.match(/^(\d{14}-1-\d+\/\d{4})-\d+$/)
  return m ? m[1] : null
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : Number(v)
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null

/**
 * Hidrata os itens de UMA compra (atrás de ata ou contrato — mesma compra,
 * mesmos itens):
 *   GET compras/{ano}/{seq}        → ufSigla/municipioNome (backfill do cache)
 *   GET compras/{ano}/{seq}/itens  → descrição, unidade, valorUnitarioEstimado
 *   GET itens/{n}/resultados       → valorUnitarioHomologado + fornecedor
 *     (1 call por item com temResultado — só o vencedor é gravado)
 * Marca itensFetchedAt em TODAS as linhas do cache da mesma compra —
 * inclusive quando 0 itens. Itens já existentes para a compra → skip cedo.
 */
export async function hydrateAtaItems(cache: CacheRow): Promise<number> {
  const ataKey    = cache.tipoContratoId === ATA_TIPO_ID
    ? ataKeyPura(cache.numeroControlePNCP)
    : cache.numeroControlePNCP
  const compraKey = cache.numeroControlePncpCompra ?? compraKeyFromAta(ataKey)
  const parsed    = compraKey ? parseCompraKey(compraKey) : null
  if (!parsed) return -1

  // Já hidratado via linha irmã (ata/contrato compartilham a compra)?
  const [{ existe }] = await prisma.$queryRaw<[{ existe: boolean }]>`
    SELECT EXISTS(SELECT 1 FROM "PncpItemPreco" WHERE "compraKey" = ${compraKey}) AS existe
  `
  if (existe) {
    await prisma.$executeRaw`
      UPDATE "PncpContratoCache" SET "itensFetchedAt" = NOW()
       WHERE "numeroControlePncpCompra" = ${compraKey}
    `
    return 0
  }

  const base = `${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}`

  // Detalhe da compra: ufSigla/municipioNome (o endpoint /v1/atas não traz UF)
  let uf  = cache.ufOrgao
  let mun = cache.municipioOrgao
  if (!uf || !mun) {
    const detalhe = await pncpGet(base)
    uf  = uf  ?? str(detalhe?.unidadeOrgao?.ufSigla)
    mun = mun ?? str(detalhe?.unidadeOrgao?.municipioNome)
  }
  const municipio = mun ? await canonicalCidade(uf, mun) : null

  const itensRaw = await pncpGet(`${base}/itens`)
  // null = falha de rede/rate-limit → NÃO marca como buscado (retry depois).
  // Array vazio = compra sem itens de verdade → marca para não rebuscar.
  if (itensRaw === null) return -2
  const itens: any[] = Array.isArray(itensRaw) ? itensRaw : []

  let gravados = 0
  const processaItem = async (it: any) => {
    const numeroItem = num(it.numeroItem) ?? null
    const descricao  = str(it.descricao) ?? ""
    if (!descricao) return

    // Preço homologado (vencedor) — fallback para o estimado
    let valorUnitario = num(it.valorUnitarioHomologado)
    let quantidade    = num(it.quantidadeHomologada) ?? num(it.quantidade)
    let valorTotal    = num(it.valorTotalHomologado)
    let fornCnpj: string | null = null
    let fornNome: string | null = null
    let valorTipo = "HOMOLOGADO"

    if (valorUnitario === null && it.temResultado) {
      const resultados = await pncpGet(`${base}/itens/${it.numeroItem}/resultados`)
      const lista: any[] = Array.isArray(resultados) ? resultados : []
      const vencedor = lista
        .filter((r) => !r.dataCancelamento)
        .sort((a, b) => (a.ordemClassificacaoSrp ?? 99) - (b.ordemClassificacaoSrp ?? 99))[0]
      if (vencedor) {
        valorUnitario = num(vencedor.valorUnitarioHomologado)
        quantidade    = num(vencedor.quantidadeHomologada) ?? quantidade
        valorTotal    = num(vencedor.valorTotalHomologado)
        fornCnpj = (str(vencedor.niFornecedor) ?? "").replace(/\D/g, "") || null
        fornNome = str(vencedor.nomeRazaoSocialFornecedor)
      }
    }
    if (valorUnitario === null) {
      valorUnitario = num(it.valorUnitarioEstimado)
      valorTipo = "ESTIMADO"
    }
    if (valorUnitario === null) return
    if (valorTotal === null && quantidade !== null) valorTotal = valorUnitario * quantidade

    await prisma.$executeRaw`
      INSERT INTO "PncpItemPreco" (
        "id", "ataKey", "compraKey", "numeroItem", "fonteTipo", "descricao", "descricaoNorm",
        "unidade", "marca", "quantidade", "valorUnitario", "valorTotal", "valorTipo",
        "fornecedorCnpj", "fornecedorNome",
        "orgaoNome", "orgaoCnpj", "uf", "municipio",
        "dataHomologacao", "vigenciaFim", "urlOrigem"
      ) VALUES (
        ${randomUUID()}, ${ataKey}, ${compraKey}, ${numeroItem}, ${cache.tipoContratoId},
        ${descricao}, ${normalizeCidadeNome(descricao)},
        ${str(it.unidadeMedida)}, ${str(it.marca)},
        ${quantidade}, ${valorUnitario}, ${valorTotal}, ${valorTipo},
        ${fornCnpj}, ${fornNome},
        ${cache.nomeOrgao ?? null}, ${parsed.cnpj}, ${uf}, ${municipio},
        ${cache.dataPublicacao}, ${cache.dataVigenciaFim}, ${cache.urlContrato}
      )
      ON CONFLICT ("ataKey", "numeroItem") DO NOTHING
    `
    gravados++
  }

  // Lotes de 8 para não estourar rate limit do PNCP
  for (let i = 0; i < itens.length; i += 8) {
    await Promise.all(itens.slice(i, i + 8).map(processaItem))
  }

  // Marca todas as linhas do cache dessa compra (atas 1/fornecedor + contrato)
  await prisma.$executeRaw`
    UPDATE "PncpContratoCache"
       SET "itensFetchedAt" = NOW(), "totalItensCompra" = ${gravados},
           "ufOrgao" = COALESCE("ufOrgao", ${uf}),
           "municipioOrgao" = COALESCE("municipioOrgao", ${municipio})
     WHERE "numeroControlePncpCompra" = ${compraKey}
  `
  return gravados
}

// ─── Busca principal ──────────────────────────────────────────────────────────

export interface PrecoItem {
  id: string
  descricao: string
  unidade: string | null
  marca: string | null
  quantidade: number | null
  valorUnitario: number
  valorTipo: string | null   // HOMOLOGADO | ESTIMADO
  descricaoNorm?: string     // usado só para agrupar (não precisa ir pro front)
  fonteTipo: number | null   // 99 = ATA (adesão possível), demais = contrato
  fornecedorNome: string | null
  orgaoNome: string | null
  uf: string | null
  municipio: string | null
  dataHomologacao: string | null
  vigenciaFim: string | null
  vigente: boolean
  ataKey: string
}

export interface PrecoStats {
  total: number
  minimo: number
  maximo: number
  mediana: number
  media: number
  // "Preço praticado agora": mediana só das atas ainda vigentes
  vigentes: { total: number; mediana: number | null; minimo: number | null }
  porUf: Array<{ uf: string; total: number; mediana: number; minimo: number }>
}

function mediana(vals: number[]): number | null {
  if (!vals.length) return null
  const s = [...vals].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function percentil(vals: number[], p: number): number | null {
  if (!vals.length) return null
  const s = [...vals].sort((a, b) => a - b)
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))
  return s[i]
}

// ─── Agrupamento por "modelo" (apresentação do produto) ──────────────────────
// Chave = tokens da descrição que NÃO são da busca (menos stopwords), ordenados.
// "café torrado moído 3 corações pacote 500g" com busca "café 3 corações"
//   → grupo "500g moido pacote torrado" — separa apresentações/tamanhos.

const STOPWORDS_GRUPO = new Set([
  "de", "do", "da", "e", "em", "para", "com", "tipo", "item", "unidade",
  "aquisicao", "fornecimento", "registro", "preco", "precos", "genero",
  "alimenticio", "contratacao", "servico", "servicos",
])

const ALIAS_GRUPO: Record<string, string> = {
  pct: "pacote", pcte: "pacote", emb: "embalagem", un: "unidade", und: "unidade",
  cx: "caixa", kg: "kg", gr: "g", ml: "ml", lt: "l", lts: "l",
}

function grupoKey(descricaoNorm: string, tokensBusca: string[]): string {
  const busca = new Set(tokensBusca)
  const toks = descricaoNorm
    .split(" ")
    .map((t) => ALIAS_GRUPO[t] ?? t)
    .filter((t) => t && !busca.has(t) && !STOPWORDS_GRUPO.has(t))
    .sort()
  return toks.slice(0, 8).join(" ") || "outros"
}

export interface PrecoGrupo {
  grupo: string
  exemplos: string[]           // descrições representativas
  total: number
  homologados: number
  vigentes: number
  minimo: number
  maximo: number
  mediana: number
  medianaVigentes: number | null
  unidade: string | null       // unidade dominante do grupo
}

export interface PrecoPrevisao {
  precoAlvo: number | null      // mediana dos homologados vigentes — preço provável
  faixaProvavel: [number, number] | null // P25–P75 dos vigentes
  minimoPraticado: number | null
  maximoPraticado: number | null
  amostra: number               // n de itens homologados vigentes
  confianca: "alta" | "media" | "baixa" | null
  tendencia: "subindo" | "caindo" | "estavel" | null
  baseadoEm: string             // explica a fonte ("12 itens homologados vigentes")
}

export interface AtaVigente {
  ataKey: string
  orgaoNome: string | null
  municipio: string | null
  uf: string | null
  vigenciaFim: string | null
  itens: number
  menorPreco: number
}

export interface PrecosResult {
  query: string
  tokens: string[]
  uf: string | null
  meses: number
  atasCandidatas: number
  atasHidratadasAgora: number
  itens: PrecoItem[]
  stats: PrecoStats
  grupos: PrecoGrupo[]
  previsao: PrecoPrevisao | null
  atasVigentes: AtaVigente[]
}

export async function searchPrecos(opts: {
  q: string
  uf?: string | null
  meses?: number
  limite?: number
}): Promise<PrecosResult> {
  const tokens = tokenize(opts.q)
  const uf = (opts.uf ?? "").toUpperCase() || null
  const meses = Math.min(24, Math.max(1, opts.meses ?? 6))
  const limite = Math.min(500, opts.limite ?? 200)

  const desde = new Date()
  desde.setMonth(desde.getMonth() - meses)

  // 1. Fontes no escopo UF+janela: atas (tipo 99) e contratos — ambos carregam
  //    preço homologado. O objeto quase nunca cita o produto ("Gêneros
  //    Alimentícios" esconde "café"); o termo vale para os ITENS.
  const ufClause = uf ? Prisma.sql`AND "ufOrgao" = ${uf}` : Prisma.empty
  const candidatas = await prisma.$queryRaw<CacheRow[]>`
    SELECT "id", "numeroControlePNCP", "numeroControlePncpCompra", "tipoContratoId",
           "cnpjOrgao", "nomeOrgao", "ufOrgao", "municipioOrgao", "objeto",
           "dataPublicacao", "dataVigenciaFim", "urlContrato", "itensFetchedAt"
      FROM "PncpContratoCache"
     WHERE "numeroControlePncpCompra" IS NOT NULL
       AND "dataPublicacao" >= ${desde}
       ${ufClause}
     ORDER BY "dataPublicacao" DESC
     LIMIT 400
  `

  // Dedup por compraKey — ata e contrato da mesma compra têm os mesmos itens
  const porCompra = new Map<string, CacheRow>()
  for (const a of candidatas) {
    const k = a.numeroControlePncpCompra ?? a.numeroControlePNCP
    if (!porCompra.has(k)) porCompra.set(k, a)
  }
  const fontesUnicas = [...porCompra.values()]

  // 2. Hidrata sob demanda — prioriza fontes cujo objeto menciona o termo,
  //    depois as mais recentes ("Gêneros Alimentícios" pode ter café).
  const pendentes = fontesUnicas
    .filter((a) => !a.itensFetchedAt)
    .sort((a, b) => {
      const aHit = tokens.length && matchTokens(normalizeCidadeNome(a.objeto ?? ""), tokens) ? 0 : 1
      const bHit = tokens.length && matchTokens(normalizeCidadeNome(b.objeto ?? ""), tokens) ? 0 : 1
      return aHit - bHit
    })
    .slice(0, MAX_HIDRATAR_POR_BUSCA)
  await Promise.allSettled(
    pendentes.map((a, i) =>
      new Promise((r) => setTimeout(r, i * 400)).then(() => hydrateAtaItems(a)),
    ),
  )

  // 3. Itens que batem o termo — em TODO o acervo hidratado (global), UF+janela.
  //    Match por palavra (\m..\M) — "cafe" não pode casar "cafeteira".
  const tokenClauses = tokens.map((t) => Prisma.sql`"descricaoNorm" ~* ${"\\m" + t + "\\M"}`)
  const tokensSql = tokenClauses.length
    ? Prisma.sql`AND ${Prisma.join(tokenClauses, " AND ")}`
    : Prisma.empty
  const ufItem = uf ? Prisma.sql`AND "uf" = ${uf}` : Prisma.empty

  const itens = await prisma.$queryRaw<PrecoItem[]>`
    SELECT "id", "descricao", "descricaoNorm", "unidade", "marca", "quantidade", "valorUnitario", "valorTipo",
           "fonteTipo", "fornecedorNome", "orgaoNome", "uf", "municipio",
           "dataHomologacao", "vigenciaFim",
           ("vigenciaFim" IS NULL OR "vigenciaFim" >= NOW()) AS "vigente",
           "ataKey"
      FROM "PncpItemPreco"
     WHERE "dataHomologacao" >= ${desde}
       ${ufItem}
       ${tokensSql}
     ORDER BY "valorUnitario" ASC
     LIMIT ${limite}
  `

  // 4. Agregados — cenário de mercado
  const valores = itens.map((i) => i.valorUnitario).filter((v) => v > 0)
  const vigentes = itens.filter((i) => i.vigente && i.valorUnitario > 0)
  const porUfMap = new Map<string, number[]>()
  for (const i of itens) {
    if (!i.uf || i.valorUnitario <= 0) continue
    const l = porUfMap.get(i.uf) ?? []
    l.push(i.valorUnitario)
    porUfMap.set(i.uf, l)
  }

  const stats: PrecoStats = {
    total:   itens.length,
    minimo:  valores.length ? Math.min(...valores) : 0,
    maximo:  valores.length ? Math.max(...valores) : 0,
    mediana: mediana(valores) ?? 0,
    media:   valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : 0,
    vigentes: {
      total:   vigentes.length,
      mediana: mediana(vigentes.map((i) => i.valorUnitario)),
      minimo:  vigentes.length ? Math.min(...vigentes.map((i) => i.valorUnitario)) : null,
    },
    porUf: [...porUfMap.entries()]
      .map(([u, vs]) => ({
        uf: u, total: vs.length,
        mediana: mediana(vs) ?? 0,
        minimo: Math.min(...vs),
      }))
      .sort((a, b) => b.total - a.total),
  }

  // 5. Grupos por apresentação/modelo — "todos os modelos com menores e
  //    maiores preços". Ex.: busca "café" separa "torrado moído", "solúvel"...
  const grupoMap = new Map<string, PrecoItem[]>()
  for (const i of itens) {
    const key = grupoKey(normalizeCidadeNome(i.descricao), tokens)
    const l = grupoMap.get(key) ?? []
    l.push(i)
    grupoMap.set(key, l)
  }
  const grupos: PrecoGrupo[] = [...grupoMap.entries()]
    .map(([grupo, gi]) => {
      const vals = gi.map((i) => i.valorUnitario).filter((v) => v > 0)
      const vig  = gi.filter((i) => i.vigente && i.valorUnitario > 0)
      // unidade dominante do grupo
      const unFreq = new Map<string, number>()
      for (const i of gi) if (i.unidade) unFreq.set(i.unidade, (unFreq.get(i.unidade) ?? 0) + 1)
      const unidade = [...unFreq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
      return {
        grupo,
        exemplos: [...new Set(gi.map((i) => i.descricao))].slice(0, 3),
        total: gi.length,
        homologados: gi.filter((i) => i.valorTipo === "HOMOLOGADO").length,
        vigentes: vig.length,
        minimo:  vals.length ? Math.min(...vals) : 0,
        maximo:  vals.length ? Math.max(...vals) : 0,
        mediana: mediana(vals) ?? 0,
        medianaVigentes: mediana(vig.map((i) => i.valorUnitario)),
        unidade,
      }
    })
    .sort((a, b) => b.total - a.total)
    .slice(0, 12)

  // 6. Previsão de preço vencedor — calculada sobre o grupo dominante
  //    (mais itens homologados vigentes), que é o produto realmente buscado.
  const grupoDominante = [...grupoMap.entries()]
    .map(([g, gi]) => ({ g, n: gi.filter((i) => i.vigente && i.valorTipo === "HOMOLOGADO" && i.valorUnitario > 0).length }))
    .sort((a, b) => b.n - a.n)[0]?.g
  const pool = grupoDominante
    ? (grupoMap.get(grupoDominante) ?? []).filter((i) => i.vigente && i.valorTipo === "HOMOLOGADO" && i.valorUnitario > 0)
    : vigentes.filter((i) => i.valorTipo === "HOMOLOGADO")

  let previsao: PrecoPrevisao | null = null
  if (pool.length) {
    const vals = pool.map((i) => i.valorUnitario)
    const p25 = percentil(vals, 25), p75 = percentil(vals, 75)
    // Tendência: mediana dos últimos 3 meses vs 3 meses anteriores
    const corte = new Date(); corte.setMonth(corte.getMonth() - 3)
    const recentes  = pool.filter((i) => i.dataHomologacao && new Date(i.dataHomologacao) >= corte).map((i) => i.valorUnitario)
    const anteriores = pool.filter((i) => i.dataHomologacao && new Date(i.dataHomologacao) < corte).map((i) => i.valorUnitario)
    const mR = mediana(recentes), mA = mediana(anteriores)
    const tendencia = mR !== null && mA !== null && mA > 0
      ? (mR > mA * 1.05 ? "subindo" : mR < mA * 0.95 ? "caindo" : "estavel")
      : null
    previsao = {
      precoAlvo:      mediana(vals),
      faixaProvavel:  p25 !== null && p75 !== null ? [p25, p75] : null,
      minimoPraticado: Math.min(...vals),
      maximoPraticado: Math.max(...vals),
      amostra: vals.length,
      confianca: vals.length >= 20 ? "alta" : vals.length >= 5 ? "media" : "baixa",
      tendencia,
      baseadoEm: `${vals.length} item(ns) homologado(s) vigente(s)${grupoDominante ? ` — grupo "${grupoDominante}"` : ""}`,
    }
  }

  // 7. Atas vigentes onde o item aparece — lado direito da tela (adesão)
  const atasMap = new Map<string, AtaVigente>()
  for (const i of itens) {
    if (!i.vigente || i.fonteTipo !== ATA_TIPO_ID) continue
    const a = atasMap.get(i.ataKey)
    if (a) { a.itens++; a.menorPreco = Math.min(a.menorPreco, i.valorUnitario) }
    else atasMap.set(i.ataKey, {
      ataKey: i.ataKey, orgaoNome: i.orgaoNome, municipio: i.municipio,
      uf: i.uf, vigenciaFim: i.vigenciaFim, itens: 1, menorPreco: i.valorUnitario,
    })
  }
  const atasVigentes = [...atasMap.values()]
    .sort((a, b) => (a.vigenciaFim ?? "").localeCompare(b.vigenciaFim ?? ""))

  return {
    query: opts.q, tokens, uf, meses,
    atasCandidatas: fontesUnicas.length,
    atasHidratadasAgora: pendentes.length,
    itens, stats, grupos, previsao, atasVigentes,
  }
}

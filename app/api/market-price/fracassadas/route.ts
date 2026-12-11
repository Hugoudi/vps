/**
 * GET /api/market-price/fracassadas
 *
 * Busca licitações fracassadas e desertas no PNCP dos últimos 90 dias.
 * Agrupa por objeto/item e UF para identificar:
 *  - Itens mais difíceis de contratar (ninguém oferta)
 *  - Regiões com mercado mais descoberto
 *
 * Query params:
 *   uf    — filtrar por estado (ex: SP)
 *   termo — filtrar por termo no objeto (ex: notebook)
 *   dias  — janela de busca em dias (padrão: 90, max: 180)
 */

import { NextRequest, NextResponse } from "next/server"
import { requirePermission } from "@/lib/auth"
import { getPncpCache, setPncpCache, fracassadasCacheKey, CACHE_TTL_30M } from "@/lib/pncp-cache"
import { prisma } from "@/lib/db"

export const runtime = "nodejs"
export const maxDuration = 55

const BASE_URL = "https://pncp.gov.br/api/consulta/v1"
const PAGE_SIZE = 50
const FETCH_HEADERS = {
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36",
}

// codigoSituacaoEdital: 4 = Fracassada, 5 = Deserta, 6 = Anulada/Revogada
// Usamos 4 e 5 que representam falta de fornecedor
const SITUACOES = [
  { codigo: 4, label: "Fracassada" },
  { codigo: 5, label: "Deserta"    },
]

const MODALIDADES = [1, 2, 3, 4, 5, 6, 7, 8]

function toYYYYMMDD(d: Date) {
  return d.toISOString().slice(0, 10).replace(/-/g, "")
}

function normalizeText(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
}

interface PncpItem {
  sequencialCompra: number
  anoCompra: number
  orgaoEntidade: { cnpj: string; razaoSocial: string; ufSigla?: string }
  unidadeOrgao?: { ufSigla?: string; nomeUnidade?: string; municipioNome?: string }
  objetoCompra: string
  valorTotalEstimado?: number
  dataPublicacaoPncp: string
  modalidadeNome?: string
  situacaoCompraNome?: string
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids")
  if (err) return err

  const sp    = req.nextUrl.searchParams
  const uf    = sp.get("uf")?.toUpperCase() ?? ""
  const termo = normalizeText(sp.get("termo") ?? "")
  const dias  = Math.min(180, Math.max(7, parseInt(sp.get("dias") ?? "90", 10)))

  const cacheKey = fracassadasCacheKey(uf, termo, String(dias))
  const cached = await getPncpCache(cacheKey)
  if (cached) return NextResponse.json(cached)

  const now   = new Date()
  const since = new Date(now.getTime() - dias * 86_400_000)
  const inicio = toYYYYMMDD(since)
  const fim    = toYYYYMMDD(now)

  const raw: PncpItem[] = []

  // Busca paralela por modalidade × situação (limitado para não estourar timeout)
  const tasks: Promise<void>[] = []

  for (const situacao of SITUACOES) {
    for (const mod of MODALIDADES.slice(0, 5)) { // top 5 modalidades para não estourar 55s
      tasks.push((async () => {
        try {
          const url = `${BASE_URL}/contratacoes/publicacao?dataInicial=${inicio}&dataFinal=${fim}&codigoModalidadeContratacao=${mod}&codigoSituacaoEdital=${situacao.codigo}&pagina=1&tamanhoPagina=${PAGE_SIZE}${uf ? `&uf=${uf}` : ""}`
          const res = await fetch(url, {
            headers: FETCH_HEADERS,
            signal: AbortSignal.timeout(15000),
          })
          if (!res.ok) return
          const json = await res.json().catch(() => null)
          if (!json) return
          const list: PncpItem[] = json?.data ?? json ?? []
          if (!Array.isArray(list)) return
          for (const item of list) {
            item.situacaoCompraNome = situacao.label
            raw.push(item)
          }
        } catch { /* ignora timeout por modalidade */ }
      })())
    }
  }

  await Promise.allSettled(tasks)

  // Deduplicar
  const seen = new Set<string>()
  let items = raw.filter((c) => {
    const id = `${c.orgaoEntidade?.cnpj}-${c.anoCompra}-${c.sequencialCompra}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })

  // Filtrar por termo
  if (termo.length >= 2) {
    items = items.filter((c) => normalizeText(c.objetoCompra ?? "").includes(termo))
  }

  if (!items.length) {
    // Fallback: buscar no banco local (LicitacaoCatalog) por licitações com situacao FRACASSADA/DESERTA
    try {
      const dbItems = await prisma.licitacaoCatalog.findMany({
        where: {
          situacao: { in: ["FRACASSADA", "DESERTA", "Fracassada", "Deserta"] },
          ...(uf ? { uf } : {}),
          ...(termo ? { objeto: { contains: sp.get("termo") ?? "", mode: "insensitive" } } : {}),
          dataPublicacao: { gte: since },
        },
        select: {
          orgaoNome: true, uf: true, municipio: true, objeto: true,
          valorEstimado: true, modalidade: true, situacao: true,
          dataPublicacao: true, urlEdital: true, fonteUrl: true,
        },
        take: 50,
        orderBy: { dataPublicacao: "desc" },
      })

      if (dbItems.length > 0) {
        const porUfMap = new Map<string, { count: number; valorTotal: number; desertas: number; fracassadas: number }>()
        const porObjMap = new Map<string, { count: number; ufs: Set<string>; valorMedio: number; soma: number; situacoes: Set<string> }>()

        for (const c of dbItems) {
          const ufItem = (c.uf ?? "XX").toUpperCase()
          const valor = c.valorEstimado ?? 0
          const sit = (c.situacao ?? "").toUpperCase().includes("DESERTA") ? "Deserta" : "Fracassada"
          const objKey = normalizeText(c.objeto ?? "").slice(0, 60)

          if (!porUfMap.has(ufItem)) porUfMap.set(ufItem, { count: 0, valorTotal: 0, desertas: 0, fracassadas: 0 })
          const ufD = porUfMap.get(ufItem)!
          ufD.count++; ufD.valorTotal += valor
          if (sit === "Deserta") ufD.desertas++; else ufD.fracassadas++

          if (!porObjMap.has(objKey)) porObjMap.set(objKey, { count: 0, ufs: new Set(), valorMedio: 0, soma: 0, situacoes: new Set() })
          const oD = porObjMap.get(objKey)!
          oD.count++; oD.ufs.add(ufItem); oD.soma += valor; oD.valorMedio = oD.soma / oD.count; oD.situacoes.add(sit)
        }

        const porUf = Array.from(porUfMap.entries())
          .map(([u, d]) => ({ uf: u, total: d.count, desertas: d.desertas, fracassadas: d.fracassadas, valorTotal: Math.round(d.valorTotal) }))
          .sort((a, b) => b.total - a.total).slice(0, 15)

        const porObjeto = Array.from(porObjMap.entries())
          .map(([o, d]) => ({ objeto: o.charAt(0).toUpperCase() + o.slice(1), ocorrencias: d.count, ufs: Array.from(d.ufs).slice(0, 5), valorMedio: Math.round(d.valorMedio), situacoes: Array.from(d.situacoes) }))
          .sort((a, b) => b.ocorrencias - a.ocorrencias).slice(0, 20)

        const result = {
          total: dbItems.length,
          periodo: { dias },
          porUf, porObjeto,
          itens: dbItems.map(c => ({
            objeto: c.objeto ?? "", orgao: c.orgaoNome, uf: c.uf ?? "",
            municipio: c.municipio ?? undefined, valor: c.valorEstimado ?? undefined,
            situacao: c.situacao ?? "", modalidade: c.modalidade ?? "",
            data: c.dataPublicacao?.toISOString() ?? "",
            url: c.urlEdital ?? c.fonteUrl ?? "",
          })),
          fonte: "banco-local",
        }

        await setPncpCache(cacheKey, result, CACHE_TTL_30M)
        return NextResponse.json(result)
      }
    } catch (dbErr) {
      console.error("[fracassadas] Erro no fallback do banco:", dbErr)
    }

    return NextResponse.json({ total: 0, porUf: [], porObjeto: [], itens: [], message: "O PNCP não respondeu a tempo e não há dados no banco. Tente novamente em alguns minutos." })
  }

  // Agrupar por UF
  const mapUf = new Map<string, { count: number; valorTotal: number; desertas: number; fracassadas: number }>()
  // Agrupar por objeto (primeiras 60 chars)
  const mapObjeto = new Map<string, { count: number; ufs: Set<string>; valorMedio: number; soma: number; situacoes: Set<string> }>()

  for (const c of items) {
    const ufItem = (c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade?.ufSigla ?? "XX").toUpperCase()
    const valor  = c.valorTotalEstimado ?? 0
    const sit    = c.situacaoCompraNome ?? ""
    const objKey = normalizeText(c.objetoCompra ?? "").slice(0, 60)

    // Por UF
    if (!mapUf.has(ufItem)) mapUf.set(ufItem, { count: 0, valorTotal: 0, desertas: 0, fracassadas: 0 })
    const ufData = mapUf.get(ufItem)!
    ufData.count++
    ufData.valorTotal += valor
    if (sit === "Deserta")     ufData.desertas++
    if (sit === "Fracassada")  ufData.fracassadas++

    // Por objeto
    if (!mapObjeto.has(objKey)) mapObjeto.set(objKey, { count: 0, ufs: new Set(), valorMedio: 0, soma: 0, situacoes: new Set() })
    const objData = mapObjeto.get(objKey)!
    objData.count++
    objData.ufs.add(ufItem)
    objData.soma += valor
    objData.valorMedio = objData.soma / objData.count
    objData.situacoes.add(sit)
  }

  const porUf = Array.from(mapUf.entries())
    .map(([uf, d]) => ({ uf, total: d.count, desertas: d.desertas, fracassadas: d.fracassadas, valorTotal: Math.round(d.valorTotal) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 15)

  const porObjeto = Array.from(mapObjeto.entries())
    .map(([objeto, d]) => ({
      objeto: objeto.charAt(0).toUpperCase() + objeto.slice(1),
      ocorrencias: d.count,
      ufs: Array.from(d.ufs).slice(0, 5),
      valorMedio: Math.round(d.valorMedio),
      situacoes: Array.from(d.situacoes),
    }))
    .sort((a, b) => b.ocorrencias - a.ocorrencias)
    .slice(0, 20)

  const result: any = {
    total: items.length,
    periodo: { dias, inicio, fim },
    porUf,
    porObjeto,
    itens: items.slice(0, 50).map((c) => ({
      objeto: c.objetoCompra,
      orgao: c.orgaoEntidade?.razaoSocial,
      uf: c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade?.ufSigla,
      municipio: c.unidadeOrgao?.municipioNome,
      valor: c.valorTotalEstimado,
      situacao: c.situacaoCompraNome,
      modalidade: c.modalidadeNome,
      data: c.dataPublicacaoPncp,
      url: `https://pncp.gov.br/app/editais/${c.orgaoEntidade?.cnpj}/${c.anoCompra}/${String(c.sequencialCompra).padStart(8, "0")}`,
    })),
  }
  await setPncpCache(cacheKey, result, CACHE_TTL_30M)
  return NextResponse.json(result)
}

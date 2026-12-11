/**
 * GET /api/pncp-itens?cnpj=XX&ano=YYYY&seq=N
 *
 * Proxy para a API pública do PNCP — busca os itens de uma contratação.
 * Endpoint PNCP: GET /v1/orgaos/{cnpj}/compras/{ano}/{sequencial}/itens
 */

import { NextRequest, NextResponse } from "next/server"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

const BASE_URL = "https://pncp.gov.br/api/pncp/v1"

export interface PncpItem {
  numeroItem:             number
  descricao:              string
  quantidade:             number | null
  unidadeMedida:          string | null
  valorUnitarioEstimado:  number | null
  valorTotal:             number | null
  materialOuServico:      string | null
  criterioJulgamentoNome: string | null
}

/** Normaliza um item bruto da API PNCP para o formato interno PncpItem */
function normalizeItem(raw: Record<string, unknown>): PncpItem {
  return {
    numeroItem:             Number(raw.numeroItem             ?? raw.numero              ?? 0),
    descricao:              String( raw.descricao             ?? raw.descricaoItem       ?? raw.nomeItem ?? ""),
    // A API retorna quantidadeItem (licitacao) ou quantidade (itens de compra)
    quantidade:             raw.quantidadeItem  != null ? Number(raw.quantidadeItem)
                          : raw.quantidade      != null ? Number(raw.quantidade)
                          : null,
    unidadeMedida:          raw.unidadeMedida   != null ? String(raw.unidadeMedida)
                          : raw.unidade         != null ? String(raw.unidade)
                          : null,
    valorUnitarioEstimado:  raw.valorUnitarioEstimado != null ? Number(raw.valorUnitarioEstimado)
                          : raw.valorUnitario         != null ? Number(raw.valorUnitario)
                          : null,
    // valorTotal pode vir como valorTotal, valorTotalEstimado ou ser calculado
    valorTotal:             raw.valorTotal          != null ? Number(raw.valorTotal)
                          : raw.valorTotalEstimado  != null ? Number(raw.valorTotalEstimado)
                          : null,
    materialOuServico:      raw.materialOuServico != null ? String(raw.materialOuServico) : null,
    criterioJulgamentoNome: raw.criterioJulgamentoNome != null ? String(raw.criterioJulgamentoNome)
                          : raw.criterioJulgamento       != null ? String(raw.criterioJulgamento)
                          : null,
  }
}

function resolveCompraParams(sp: URLSearchParams) {
  let cnpj = (sp.get("cnpj") ?? sp.get("orgaoCnpj") ?? "").replace(/\D/g, "")
  let ano = parseInt(sp.get("ano") ?? "")
  let seq = parseInt(sp.get("seq") ?? "")

  if ((!ano || !seq) && sp.get("pncpUrl")) {
    const m = String(sp.get("pncpUrl")).match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i)
    if (m) {
      if (!cnpj) cnpj = m[1]
      if (!ano) ano = parseInt(m[2])
      if (!seq) seq = parseInt(m[3])
    }
  }

  if ((!ano || !seq) && sp.get("pncpId")) {
    const m = String(sp.get("pncpId")).match(/^(.*)-(\d{4})-(\d+)$/)
    if (m) {
      if (!cnpj) cnpj = m[1].replace(/\D/g, "")
      if (!ano) ano = parseInt(m[2])
      if (!seq) seq = parseInt(m[3])
    }
  }

  if (!cnpj || cnpj.length !== 14 || !ano || !seq) return null
  return { cnpj, ano, seq }
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids")
  if (err) return err

  const sp = req.nextUrl.searchParams
  const resolved = resolveCompraParams(sp)

  if (!resolved) {
    return NextResponse.json(
      { error: "Informe cnpj/ano/seq ou pncpId/pncpUrl válidos" },
      { status: 400 },
    )
  }

  const { cnpj, ano, seq } = resolved

  // Busca todas as páginas de itens (PNCP pagina os itens também)
  const PAGE_SIZE = 50
  const allItens: PncpItem[] = []

  async function fetchWithRetry(url: string, retries = 2): Promise<Response> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          cache:   "no-store",
          signal:  AbortSignal.timeout(15000),
        })
        if (res.ok || res.status === 404 || res.status === 204) return res
        if (attempt < retries) { await new Promise(r => setTimeout(r, 1000 * (attempt + 1))); continue }
        return res
      } catch (e) {
        if (attempt < retries) { await new Promise(r => setTimeout(r, 1000 * (attempt + 1))); continue }
        throw e
      }
    }
    throw new Error("Max retries exceeded")
  }

  try {
    for (let pagina = 1; pagina <= 10; pagina++) {
      const url = `${BASE_URL}/orgaos/${cnpj}/compras/${ano}/${seq}/itens?pagina=${pagina}&tamanhoPagina=${PAGE_SIZE}`

      const res = await fetchWithRetry(url)

      if (res.status === 404 || res.status === 204) break

      if (!res.ok) {
        if (allItens.length > 0) break // já temos dados — retorna o que tiver
        return NextResponse.json({ error: `PNCP retornou ${res.status}` }, { status: 502 })
      }

      const data = await res.json().catch(() => null)
      if (!data) break

      // A API pode retornar array direto ou { data: [...], totalPaginas: N }
      const rawList: Record<string, unknown>[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.data) ? data.data : []

      if (rawList.length === 0) break

      allItens.push(...rawList.map(normalizeItem))

      // Se retornou menos que PAGE_SIZE, é a última página
      const totalPaginas: number = data?.totalPaginas ?? 1
      if (pagina >= totalPaginas || rawList.length < PAGE_SIZE) break
    }

    return NextResponse.json({ itens: allItens })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // Se já carregamos alguns itens, retorna parcialmente
    if (allItens.length > 0) return NextResponse.json({ itens: allItens })
    return NextResponse.json({ error: msg }, { status: 502 })
  }
}

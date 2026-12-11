import { NextRequest, NextResponse } from "next/server"
import {
  fetchPncpContratos,
  fetchPncpDetalhes as fetchPncpContratoDetalhes,
  fetchContratosDeCompra as fetchContratosByOrgaoCnpj,
  buildPncpUrl as buildPncpContratoUrl,
} from "@/lib/pncp"
import { requirePermission } from "@/lib/auth"

type PncpContrato = any

const PNCP_BASE = "https://pncp.gov.br/api/consulta/v1"

function normalizeCnpj(s: string): string {
  return s.replace(/\D/g, "")
}

function toYYYYMMDD(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "")
}

/**
 * Busca contratações (licitações) onde o CNPJ é o órgão comprador.
 * Endpoint: GET /v1/contratacoes/publicacao
 */
async function fetchContratacoesByOrgao(
  cnpj: string,
  anos = 3,
): Promise<any[]> {
  const dateTo = new Date()
  const dateFrom = new Date()
  dateFrom.setFullYear(dateFrom.getFullYear() - anos)

  const results: any[] = []
  let chunkStart = new Date(dateFrom)

  while (chunkStart < dateTo) {
    const chunkEnd = new Date(chunkStart)
    chunkEnd.setMonth(chunkEnd.getMonth() + 6)
    if (chunkEnd > dateTo) chunkEnd.setTime(dateTo.getTime())

    const inicio = toYYYYMMDD(chunkStart)
    const fim = toYYYYMMDD(chunkEnd)

    // Busca todas as modalidades (1-9)
    for (let modalidade = 1; modalidade <= 9; modalidade++) {
      for (let pagina = 1; pagina <= 20; pagina++) {
        const url = `${PNCP_BASE}/contratacoes/publicacao?dataInicial=${inicio}&dataFinal=${fim}&codigoModalidadeContratacao=${modalidade}&cnpj=${cnpj}&pagina=${pagina}`
        try {
          const res = await fetch(url, {
            headers: { Accept: "application/json" },
            cache: "no-store",
            signal: AbortSignal.timeout(12000),
          })
          if (res.status === 204 || res.status === 404) break
          if (!res.ok) break
          const data = await res.json().catch(() => null)
          if (!data) break
          const list = Array.isArray(data) ? data : (data?.data ?? [])
          if (list.length === 0) break
          results.push(...list)
          if (list.length < 50) break
        } catch {
          break
        }
      }
    }

    chunkStart = new Date(chunkEnd)
    chunkStart.setDate(chunkStart.getDate() + 1)
  }

  return results
}

/**
 * Busca atas de registro de preço onde o CNPJ é o órgão.
 * Endpoint: GET /v1/atas
 */
async function fetchAtasByOrgao(
  cnpj: string,
  anos = 3,
): Promise<any[]> {
  const dateTo = new Date()
  const dateFrom = new Date()
  dateFrom.setFullYear(dateFrom.getFullYear() - anos)

  const results: any[] = []
  let chunkStart = new Date(dateFrom)

  while (chunkStart < dateTo) {
    const chunkEnd = new Date(chunkStart)
    chunkEnd.setMonth(chunkEnd.getMonth() + 6)
    if (chunkEnd > dateTo) chunkEnd.setTime(dateTo.getTime())

    const inicio = toYYYYMMDD(chunkStart)
    const fim = toYYYYMMDD(chunkEnd)

    for (let pagina = 1; pagina <= 20; pagina++) {
      const url = `${PNCP_BASE}/atas?dataInicial=${inicio}&dataFinal=${fim}&cnpj=${cnpj}&pagina=${pagina}`
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        })
        if (res.status === 204 || res.status === 404) break
        if (!res.ok) break
        const data = await res.json().catch(() => null)
        if (!data) break
        const list = Array.isArray(data) ? data : (data?.data ?? [])
        if (list.length === 0) break
        results.push(...list)
        if (list.length < 50) break
      } catch {
        break
      }
    }

    chunkStart = new Date(chunkEnd)
    chunkStart.setDate(chunkStart.getDate() + 1)
  }

  return results
}

/**
 * Busca contratos onde o CNPJ é o fornecedor.
 * A API não tem filtro por fornecedor, então baixamos por chunk e filtramos.
 * ATENÇÃO: operação pesada — baixa todos os contratos do período.
 */
async function fetchContratosByFornecedor(
  niFornecedor: string,
  anos = 2,
): Promise<PncpContrato[]> {
  const buscado = normalizeCnpj(niFornecedor)
  const dateTo = new Date()
  const dateFrom = new Date()
  dateFrom.setFullYear(dateFrom.getFullYear() - anos)

  const results: PncpContrato[] = []
  let chunkStart = new Date(dateFrom)

  while (chunkStart < dateTo) {
    const chunkEnd = new Date(chunkStart)
    chunkEnd.setMonth(chunkEnd.getMonth() + 1) // chunks de 1 mês para reduzir volume
    if (chunkEnd > dateTo) chunkEnd.setTime(dateTo.getTime())

    const chunk = await fetchPncpContratos(chunkStart, chunkEnd, undefined, 10)
    const filtered = chunk.filter((c) => {
      const ni = normalizeCnpj(c.niFornecedor ?? "")
      if (!ni) return false
      return ni === buscado || ni.startsWith(buscado) || buscado.startsWith(ni)
    })
    results.push(...filtered)

    chunkStart = new Date(chunkEnd)
    chunkStart.setDate(chunkStart.getDate() + 1)

    // Delay entre chunks para evitar rate limiting (429)
    await new Promise((r) => setTimeout(r, 500))
  }

  return results
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canAccessConfig")
  if (err) return err

  const { searchParams } = new URL(req.url)
  const cnpjParam = searchParams.get("cnpj") ?? ""
  const cnpj = normalizeCnpj(cnpjParam)

  if (!cnpj || cnpj.length < 11) {
    return NextResponse.json(
      { error: "CNPJ inválido. Forneça um CNPJ válido com pelo menos 11 dígitos." },
      { status: 400 },
    )
  }

  const anos = Number(searchParams.get("anos") ?? "3")
  const mode = searchParams.get("mode") ?? "all" // all | orgao | fornecedor

  console.log(`[pncp-search] Buscando CNPJ ${cnpj}, anos=${anos}, mode=${mode}`)

  const response: any = {
    cnpj,
    anos,
    searchedAt: new Date().toISOString(),
    contratosComoOrgao: [] as any[],
    contratosComoFornecedor: [] as any[],
    contratacoes: [] as any[],
    atas: [] as any[],
    resumo: {
      totalContratosOrgao: 0,
      totalContratosFornecedor: 0,
      totalContratacoes: 0,
      totalAtas: 0,
    },
  }

  const tasks: Promise<void>[] = []

  // 1. Contratos como órgão comprador
  if (mode === "all" || mode === "orgao") {
    tasks.push(
      (async () => {
        try {
          console.log(`[pncp-search] Buscando contratos como órgão...`)
          const contratos = await fetchContratosByOrgaoCnpj(cnpj, anos, 50)
          response.contratosComoOrgao = contratos.map((c: any) => ({
            numeroControlePNCP: c.numeroControlePNCP,
            numeroContratoEmpenho: c.numeroContratoEmpenho,
            tipoContrato: c.tipoContrato?.nome,
            anoContrato: c.anoContrato,
            sequencialContrato: c.sequencialContrato,
            orgao: c.orgaoEntidade?.razaoSocial,
            fornecedor: c.nomeRazaoSocialFornecedor,
            niFornecedor: c.niFornecedor,
            objeto: c.objetoContrato,
            valorInicial: c.valorInicial,
            valorGlobal: c.valorGlobal,
            dataAssinatura: c.dataAssinatura,
            dataVigenciaInicio: c.dataVigenciaInicio,
            dataVigenciaFim: c.dataVigenciaFim,
            dataPublicacaoPncp: c.dataPublicacaoPncp,
            url: buildPncpContratoUrl(c.orgaoEntidade?.cnpj ?? cnpj, c.anoContrato, c.sequencialContrato),
          }))
          response.resumo.totalContratosOrgao = contratos.length
          console.log(`[pncp-search] Contratos como órgão: ${contratos.length}`)
        } catch (err) {
          console.error(`[pncp-search] Erro contratos órgão:`, err)
        }
      })(),
    )
  }

  // 2. Contratações (licitações) como órgão
  if (mode === "all" || mode === "orgao") {
    tasks.push(
      (async () => {
        try {
          console.log(`[pncp-search] Buscando contratações...`)
          const contratacoes = await fetchContratacoesByOrgao(cnpj, anos)
          response.contratacoes = contratacoes.map((c: any) => ({
            numeroControlePNCP: c.numeroControlePNCP,
            numeroCompra: c.numeroCompra,
            anoCompra: c.anoCompra,
            sequencialCompra: c.sequencialCompra,
            orgao: c.orgaoEntidade?.razaoSocial,
            objeto: c.objetoCompra,
            modalidade: c.modalidadeNome,
            valorTotalEstimado: c.valorTotalEstimado,
            valorTotalHomologado: c.valorTotalHomologado,
            situacaoCompraNome: c.situacaoCompraNome,
            dataPublicacaoPncp: c.dataPublicacaoPncp,
            dataAberturaProposta: c.dataAberturaProposta,
            dataEncerramentoProposta: c.dataEncerramentoProposta,
            linkSistemaOrigem: c.linkSistemaOrigem,
          }))
          response.resumo.totalContratacoes = contratacoes.length
          console.log(`[pncp-search] Contratações: ${contratacoes.length}`)
        } catch (err) {
          console.error(`[pncp-search] Erro contratações:`, err)
        }
      })(),
    )
  }

  // 3. Atas de registro de preço
  if (mode === "all" || mode === "orgao") {
    tasks.push(
      (async () => {
        try {
          console.log(`[pncp-search] Buscando atas...`)
          const atas = await fetchAtasByOrgao(cnpj, anos)
          response.atas = atas.map((a: any) => ({
            numeroControlePNCPAta: a.numeroControlePNCPAta,
            numeroAtaRegistroPreco: a.numeroAtaRegistroPreco,
            anoAta: a.anoAta,
            orgao: a.nomeOrgao,
            objeto: a.objetoContratacao,
            dataAssinatura: a.dataAssinatura,
            vigenciaInicio: a.vigenciaInicio,
            vigenciaFim: a.vigenciaFim,
            dataPublicacaoPncp: a.dataPublicacaoPncp,
            cancelado: a.cancelado,
            possibilidadeAdesao: a.possibilidadeAdesao,
          }))
          response.resumo.totalAtas = atas.length
          console.log(`[pncp-search] Atas: ${atas.length}`)
        } catch (err) {
          console.error(`[pncp-search] Erro atas:`, err)
        }
      })(),
    )
  }

  // 4. Contratos como fornecedor (pesado — baixa todos os contratos do período)
  if (mode === "all" || mode === "fornecedor") {
    tasks.push(
      (async () => {
        try {
          console.log(`[pncp-search] Buscando contratos como fornecedor (pesado)...`)
          const fornecedorAnos = Math.min(anos, 1) // limita a 1 ano por ser muito pesado
          const contratos = await fetchContratosByFornecedor(cnpj, fornecedorAnos)
          response.contratosComoFornecedor = contratos.map((c) => ({
            numeroControlePNCP: c.numeroControlePNCP,
            numeroContratoEmpenho: c.numeroContratoEmpenho,
            tipoContrato: c.tipoContrato?.nome,
            anoContrato: c.anoContrato,
            orgao: c.orgaoEntidade?.razaoSocial,
            cnpjOrgao: c.orgaoEntidade?.cnpj,
            fornecedor: c.nomeRazaoSocialFornecedor,
            niFornecedor: c.niFornecedor,
            objeto: c.objetoContrato,
            valorInicial: c.valorInicial,
            valorGlobal: c.valorGlobal,
            dataAssinatura: c.dataAssinatura,
            dataVigenciaInicio: c.dataVigenciaInicio,
            dataVigenciaFim: c.dataVigenciaFim,
            dataPublicacaoPncp: c.dataPublicacaoPncp,
            url: buildPncpContratoUrl(c.orgaoEntidade?.cnpj ?? "", c.anoContrato, c.sequencialContrato),
          }))
          response.resumo.totalContratosFornecedor = contratos.length
          console.log(`[pncp-search] Contratos como fornecedor: ${contratos.length}`)
        } catch (err) {
          console.error(`[pncp-search] Erro contratos fornecedor:`, err)
        }
      })(),
    )
  }

  await Promise.all(tasks)

  return NextResponse.json(response)
}

/**
 * GET  /api/contratos        — lista contratos da org
 * POST /api/contratos        — cria contrato
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

// ─── GET ─────────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const orgId = user.organizationId
  if (!orgId) return NextResponse.json({ contratos: [] })

  const { searchParams } = req.nextUrl
  const status = searchParams.get("status") ?? undefined
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1"))
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") ?? "200")))
  const skip = (page - 1) * limit

  // Atualizar status dos contratos vencidos automaticamente (batch update)
  const hoje = new Date()
  const contratosVigentes = await prisma.contrato.findMany({
    where: { organizationId: orgId, status: "VIGENTE" },
    select: { id: true, dataFim: true, contratoAditivo: { select: { novaDataFim: true } } },
  })
  const idsVencidos = contratosVigentes
    .filter((c) => {
      const ultimaDataFim = c.contratoAditivo.reduce((acc: Date, a: any) => {
        return a.novaDataFim && a.novaDataFim > acc ? a.novaDataFim : acc
      }, c.dataFim)
      return ultimaDataFim < hoje
    })
    .map((c) => c.id)
  if (idsVencidos.length > 0) {
    await prisma.contrato.updateMany({
      where: { id: { in: idsVencidos } },
      data: { status: "VENCIDO" },
    }).catch(() => {})
  }

  const contratos = await prisma.contrato.findMany({
    where: {
      organizationId: orgId,
      ...(status ? { status: status as any } : {}),
    },
    include: {
      company: { select: { id: true, name: true, cnpj: true } },
      contratoAditivo: { orderBy: { dataAssinatura: "asc" } },
    },
    orderBy: { dataFim: "asc" },
    skip,
    take: limit,
  })

  // Calcular dataFimAtual (dataFim com prorrogações) e valorAtual
  // Mapeia contratoAditivo -> aditivos para compatibilidade com o frontend
  const enriquecidos = contratos.map((c) => {
    const aditivos = c.contratoAditivo
    const ultimaDataFim = aditivos.reduce((acc: Date, a: any) => {
      return a.novaDataFim && a.novaDataFim > acc ? a.novaDataFim : acc
    }, c.dataFim)
    const valorAtual = c.valorInicial + aditivos.reduce((s, a) => s + (a.acrescimoValor ?? 0), 0)
    const diasRestantes = Math.ceil((ultimaDataFim.getTime() - hoje.getTime()) / 86400000)
    const { contratoAditivo, ...rest } = c
    return { ...rest, aditivos, dataFimAtual: ultimaDataFim, valorAtual, diasRestantes }
  })

  return NextResponse.json({ contratos: enriquecidos })
}

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canCreateBids")
  if (err) return err

  const orgId = user.organizationId
  if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 403 })

  const body = await req.json()
  const { numero, objeto, orgao, companyId, bidId, valorInicial, dataInicio, dataFim, indiceReajuste, diasAviso, observacao } = body

  if (!objeto || !orgao || !valorInicial || !dataInicio || !dataFim) {
    return NextResponse.json({ error: "Campos obrigatórios: objeto, orgao, valorInicial, dataInicio, dataFim" }, { status: 400 })
  }

  const contrato = await prisma.contrato.create({
    data: {
      organizationId: orgId,
      numero: numero ?? null,
      objeto,
      orgao,
      companyId: companyId ?? null,
      bidId: bidId ?? null,
      valorInicial: parseFloat(valorInicial),
      dataInicio: new Date(dataInicio),
      dataFim: new Date(dataFim),
      indiceReajuste: indiceReajuste ?? "NENHUM",
      diasAviso: diasAviso ?? [30, 15, 7],
      observacao: observacao ?? null,
    },
  })

  return NextResponse.json({ contrato }, { status: 201 })
}

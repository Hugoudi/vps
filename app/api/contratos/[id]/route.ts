/**
 * GET    /api/contratos/[id]  — detalhe do contrato
 * PUT    /api/contratos/[id]  — editar contrato
 * DELETE /api/contratos/[id]  — excluir contrato
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Ctx) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  const { id } = await params

  const contrato = await prisma.contrato.findFirst({
    where: { id, organizationId: user.organizationId ?? undefined },
    include: {
      company: { select: { id: true, name: true, cnpj: true } },
      contratoAditivo: { orderBy: { dataAssinatura: "asc" } },
    },
  })
  if (!contrato) return NextResponse.json({ error: "Não encontrado" }, { status: 404 })
  // Mapeia contratoAditivo -> aditivos para compatibilidade com o frontend
  const { contratoAditivo, ...rest } = contrato
  return NextResponse.json({ contrato: { ...rest, aditivos: contratoAditivo } })
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const [user, err] = await requirePermission("canEditBids")
  if (err) return err
  const { id } = await params
  const orgId = user.organizationId!

  const existing = await prisma.contrato.findFirst({ where: { id, organizationId: orgId } })
  if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 })

  const body = await req.json()
  const { numero, objeto, orgao, companyId, valorInicial, dataInicio, dataFim, indiceReajuste, diasAviso, status, observacao } = body

  const contrato = await prisma.contrato.update({
    where: { id },
    data: {
      ...(numero !== undefined && { numero }),
      ...(objeto && { objeto }),
      ...(orgao && { orgao }),
      ...(companyId !== undefined && { companyId }),
      ...(valorInicial !== undefined && { valorInicial: parseFloat(valorInicial) }),
      ...(dataInicio && { dataInicio: new Date(dataInicio) }),
      ...(dataFim && { dataFim: new Date(dataFim) }),
      ...(indiceReajuste && { indiceReajuste }),
      ...(diasAviso && { diasAviso }),
      ...(status && { status }),
      ...(observacao !== undefined && { observacao }),
    },
  })
  return NextResponse.json({ contrato })
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const [user, err] = await requirePermission("canDeleteBids")
  if (err) return err
  const { id } = await params
  const orgId = user.organizationId!

  const existing = await prisma.contrato.findFirst({ where: { id, organizationId: orgId } })
  if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 })

  await prisma.contrato.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}

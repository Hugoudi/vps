/**
 * POST /api/contratos/[id]/aditivos  — adiciona aditivo ao contrato
 * DELETE /api/contratos/[id]/aditivos/[aditivoId]  — remove aditivo
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"
import { z, ZodError } from "zod"

export const runtime = "nodejs"
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> }

// Mapeia valores do frontend para os valores do enum AditivoTipo no banco
const TIPO_MAP: Record<string, string> = {
  PRAZO: "PRORROGACAO_PRAZO",
  VALOR: "ACRESCIMO_VALOR",
  PRAZO_E_VALOR: "PRORROGACAO_PRAZO",
  SUPRESSAO: "SUPRESSAO",
  OBJETO: "ALTERACAO_CLAUSULA",
  // aceita também valores já no formato do enum (caso venham direto)
  PRORROGACAO_PRAZO: "PRORROGACAO_PRAZO",
  ACRESCIMO_VALOR: "ACRESCIMO_VALOR",
  REDUCAO_VALOR: "REDUCAO_VALOR",
  ACRESCIMO_QUANTIDADE: "ACRESCIMO_QUANTIDADE",
  ACRESSIMO_QUANTIDADE: "ACRESCIMO_QUANTIDADE",
  ALTERACAO_CLAUSULA: "ALTERACAO_CLAUSULA",
  OUTRO: "OUTRO",
}

const aditivoSchema = z.object({
  numero: z.string().optional(),
  tipo: z.string().min(1),
  dataAssinatura: z.string().min(1),
  novaDataFim: z.string().optional(),
  acrescimoValor: z.any().optional(),
  motivo: z.string().optional(),
  observacao: z.string().optional(),
}).passthrough()

export async function POST(req: NextRequest, { params }: Ctx) {
  const [user, err] = await requirePermission("canEditBids")
  if (err) return err
  const { id } = await params
  const orgId = user.organizationId!

  const contrato = await prisma.contrato.findFirst({ where: { id, organizationId: orgId } })
  if (!contrato) return NextResponse.json({ error: "Contrato não encontrado" }, { status: 404 })

  let body
  try {
    body = aditivoSchema.parse(await req.json())
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: "Dados inválidos", issues: e.errors }, { status: 400 })
    return NextResponse.json({ error: "Erro ao processar requisição" }, { status: 500 })
  }

  const { numero, tipo, dataAssinatura, novaDataFim, acrescimoValor, motivo, observacao } = body

  const tipoPrisma = TIPO_MAP[tipo]
  if (!tipoPrisma) {
    return NextResponse.json({ error: `Tipo de aditivo inválido: ${tipo}` }, { status: 400 })
  }

  // Se VALOR com acrescimoValor negativo, usar REDUCAO_VALOR
  let tipoFinal = tipoPrisma
  if (tipo === "VALOR" && acrescimoValor != null && parseFloat(acrescimoValor) < 0) {
    tipoFinal = "REDUCAO_VALOR"
  }

  const aditivo = await prisma.contratoAditivo.create({
    data: {
      contratoId: id,
      numero: numero ?? null,
      tipo: tipoFinal as any,
      dataAssinatura: new Date(dataAssinatura),
      novaDataFim: novaDataFim ? new Date(novaDataFim) : null,
      acrescimoValor: acrescimoValor ? parseFloat(acrescimoValor) : null,
      motivo: motivo ?? null,
      observacao: observacao ?? null,
    },
  })

  return NextResponse.json({ aditivo }, { status: 201 })
}

/**
 * /api/pncp-notifications/cidades
 *
 * Retorna todas as cidades disponíveis para filtro.
 * Usa o cadastro global (tabela Cidade — IBGE com 5571 municípios).
 *
 * Query params:
 *   uf — filtrar por estado (ex: SP)
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { checkAuth } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  const [, err] = await checkAuth()
  if (err) return err

  const uf = req.nextUrl.searchParams.get("uf")?.toUpperCase() || undefined

  // Busca todas as cidades do cadastro IBGE
  const cidades = await prisma.cidade.findMany({
    where: uf ? { uf } : undefined,
    select: { nome: true },
    orderBy: { nome: "asc" },
  })

  return NextResponse.json({
    cidades: cidades.map((c) => c.nome),
    total: cidades.length,
  })
}

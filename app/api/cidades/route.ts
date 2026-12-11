/**
 * /api/cidades
 *
 * Lista cidades do cadastro global (tabela Cidade — IBGE).
 * Usado para filtros de UF/cidade em todo o sistema.
 *
 * Query params:
 *   uf       — filtrar por estado (ex: SP)
 *   busca    — busca por nome (prefix match, min 2 chars)
 *   limit    — máximo de resultados (padrão: 500, max: 5000)
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { checkAuth } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  const [, err] = await checkAuth()
  if (err) return err

  const sp = req.nextUrl.searchParams
  const uf = sp.get("uf")?.toUpperCase() || undefined
  const busca = sp.get("busca")?.trim() || undefined
  const limit = Math.min(5000, Math.max(1, parseInt(sp.get("limit") ?? "500", 10)))

  const where = {
    ...(uf ? { uf } : {}),
    ...(busca && busca.length >= 2 ? { nome: { startsWith: busca, mode: "insensitive" as const } } : {}),
  }

  const cidades = await prisma.cidade.findMany({
    where,
    select: {
      id: true,
      codigoIbge: true,
      nome: true,
      uf: true,
      capital: true,
    },
    orderBy: [{ uf: "asc" }, { nome: "asc" }],
    take: limit,
  })

  return NextResponse.json({
    total: cidades.length,
    cidades,
  })
}

/**
 * GET /api/nicho?q=<cnae|cnpj|texto>&uf=RO&cidade=Porto+Velho&meses=12
 *
 * Raio-X do Nicho — panorama do mercado público de um segmento numa região.
 * Pensado para prospecção: mostrar ao prospect quanto o governo da região
 * dele compra do que ele vende, quais órgãos compram e quem vende hoje.
 */
import { NextRequest, NextResponse } from "next/server"
import { requirePermission } from "@/lib/auth"
import { searchNicho } from "@/lib/nicho"

export const runtime = "nodejs"
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids")
  if (err) return err

  const q      = (req.nextUrl.searchParams.get("q") ?? "").trim()
  const uf     = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase() || null
  const cidade = (req.nextUrl.searchParams.get("cidade") ?? "").trim() || null
  const meses  = parseInt(req.nextUrl.searchParams.get("meses") ?? "12") || 12

  if (q.length < 3) {
    return NextResponse.json({ error: "Informe CNAE, CNPJ ou segmento (mín. 3 caracteres)" }, { status: 400 })
  }

  try {
    return NextResponse.json(await searchNicho({ q, uf, cidade, meses }))
  } catch (e) {
    console.error("[nicho] erro:", e)
    return NextResponse.json({ error: "Falha ao gerar raio-x do nicho" }, { status: 500 })
  }
}

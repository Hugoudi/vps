/**
 * GET /api/precos?q=café+3+corações&uf=RO&meses=6
 *
 * Radar de Preços — busca valores unitários praticados em atas de registro
 * de preço (PNCP), filtrados por UF e janela de meses.
 *
 * 1. Filtra atas candidatas no cache local (UF + janela + termo no objeto)
 * 2. Hidrata sob demanda os itens das atas que ainda não têm preços gravados
 * 3. Retorna itens ordenados por valor + agregados (mediana/min/max, vigentes)
 *
 * Se quiser restringir a planos pagos, troque o gate por canUseCatalog(org.plan).
 */
import { NextRequest, NextResponse } from "next/server"
import { requirePermission } from "@/lib/auth"
import { searchPrecos } from "@/lib/precos"

export const runtime = "nodejs"
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids")
  if (err) return err

  const q      = (req.nextUrl.searchParams.get("q") ?? "").trim()
  const uf     = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase() || null
  const meses  = parseInt(req.nextUrl.searchParams.get("meses") ?? "6") || 6
  const limite = parseInt(req.nextUrl.searchParams.get("limite") ?? "200") || 200

  if (q.length < 2) {
    return NextResponse.json({ error: "Informe um termo de busca (mín. 2 caracteres)" }, { status: 400 })
  }

  try {
    const result = await searchPrecos({ q, uf, meses, limite })
    return NextResponse.json(result)
  } catch (e) {
    console.error("[precos] erro:", e)
    return NextResponse.json({ error: "Falha ao buscar preços" }, { status: 500 })
  }
}

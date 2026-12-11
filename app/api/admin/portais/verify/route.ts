/**
 * POST /api/admin/portais/verify
 *
 * Verifica quais portais inativos têm URL real e os ativa automaticamente.
 * Roda dentro do servidor Vercel — tem acesso ao banco e faz fetch das URLs.
 *
 * Body (opcional): { plataforma, uf, limite, concorrencia }
 */

import { NextRequest, NextResponse } from "next/server"
import { requireSuperAdmin } from "@/lib/auth"
import { prisma } from "@/lib/db"

export const runtime = "nodejs"
export const maxDuration = 300

const AGREGADORES = new Set([
  "COMPRASNET", "LICITACOES_E", "TCE_SP", "TCE_MG",
  "TCE_BA", "TCE_GO", "PORTAL_COMPRAS", "LICITANET",
])

async function checkUrl(url: string, ms = 6000): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
      signal: AbortSignal.timeout(ms),
      redirect: "follow",
    })
    return res.ok || (res.status >= 200 && res.status < 400)
  } catch {
    return false
  }
}

async function processLote<T>(
  items: T[],
  fn: (item: T) => Promise<unknown>,
  concorrencia: number
) {
  for (let i = 0; i < items.length; i += concorrencia) {
    await Promise.all(items.slice(i, i + concorrencia).map(fn))
  }
}

export async function POST(req: NextRequest) {
  const [, err] = await requireSuperAdmin()
  if (err) return err

  const body = await req.json().catch(() => ({}))
  const {
    plataforma,
    uf,
    limite      = 500,
    concorrencia = 20,
  } = body as { plataforma?: string; uf?: string; limite?: number; concorrencia?: number }

  // Busca portais inativos para verificar
  const where: Record<string, unknown> = { isActive: false }
  if (plataforma && plataforma !== "ALL") where.plataforma = plataforma
  if (uf && uf !== "ALL") where.uf = uf

  const portais = await prisma.portalScraperConfig.findMany({
    where,
    select: { id: true, plataforma: true, baseUrl: true },
    orderBy: [{ plataforma: "asc" }, { nome: "asc" }],
    take: Math.min(limite, 2000),
  })

  if (portais.length === 0) {
    return NextResponse.json({ ok: true, message: "Nenhum portal inativo encontrado", ativados: 0, inativos: 0 })
  }

  const ativar: string[]   = []
  const manter: string[]   = []

  // Testa URLs em paralelo
  await processLote(portais as any[], async (p: any) => {
    const ok = AGREGADORES.has(p.plataforma)
      ? await checkUrl(p.baseUrl)   // testa agregadores normalmente
      : await checkUrl(p.baseUrl)

    if (ok) ativar.push(p.id)
    else manter.push(p.id)
  }, concorrencia)

  // Ativa os confirmados
  if (ativar.length > 0) {
    await prisma.portalScraperConfig.updateMany({
      where: { id: { in: ativar } },
      data: { isActive: true },
    })
  }

  // Relatório por plataforma
  const stats = await prisma.portalScraperConfig.groupBy({
    by: ["plataforma"],
    _count: { id: true },
    where: { isActive: true },
    orderBy: { _count: { id: "desc" } },
  })

  const totalBanco = await prisma.portalScraperConfig.count()
  const totalAtivos = await prisma.portalScraperConfig.count({ where: { isActive: true } })

  return NextResponse.json({
    ok: true,
    testados: portais.length,
    ativados: ativar.length,
    permanecemInativos: manter.length,
    banco: { total: totalBanco, ativos: totalAtivos },
    porPlataforma: stats.map(s => ({ plataforma: s.plataforma, ativos: s._count.id })),
  })
}

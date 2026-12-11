/**
 * GET /api/admin/portais/health
 *
 * Verifica se o scraper-worker está online e retorna stats gerais.
 * Acesso: apenas super_admin.
 */

import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET() {
  const user = await getCurrentUser()
  if (!user || !(user as Record<string, unknown>).isSuperAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const workerUrl = process.env.SCRAPER_WORKER_URL ?? null

  // Verificar se o worker está online
  let workerOnline = false
  let workerError: string | null = null

  if (workerUrl) {
    try {
      const ctrl = new AbortController()
      const timeout = setTimeout(() => ctrl.abort(), 5_000)
      const r = await fetch(`${workerUrl}/health`, { signal: ctrl.signal })
      clearTimeout(timeout)
      workerOnline = r.ok
    } catch (e) {
      workerError = e instanceof Error ? e.message : String(e)
    }
  }

  // Stats do banco
  const [totalPortais, portaisAtivos, portaisComErro, alertas24h] = await Promise.all([
    prisma.portalScraperConfig.count(),
    prisma.portalScraperConfig.count({ where: { isActive: true } }),
    prisma.portalScraperConfig.count({
      where: { isActive: true, lastError: { not: null } },
    }),
    prisma.portalAlerta.count({
      where: { createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    }),
  ])

  // Último scan mais recente
  const ultimoScan = await prisma.portalScraperConfig.findFirst({
    where: { lastScrapedAt: { not: null } },
    orderBy: { lastScrapedAt: "desc" },
    select: { lastScrapedAt: true, nome: true },
  })

  return NextResponse.json({
    workerUrl,
    workerOnline,
    workerError,
    stats: {
      totalPortais,
      portaisAtivos,
      portaisComErro,
      alertas24h,
      ultimoScan: ultimoScan?.lastScrapedAt ?? null,
      ultimoScanPortal: ultimoScan?.nome ?? null,
    },
  })
}

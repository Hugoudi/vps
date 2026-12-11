/**
 * POST /api/admin/portais/trigger-scan
 *
 * Dispara o scan manualmente a partir da UI admin.
 * Chama internamente o cron /api/cron/portais-scan.
 *
 * Acesso: apenas admins (super_admin)
 */

import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/auth"

export async function POST() {
  const user = await getCurrentUser()
  if (!user || !(user as Record<string, unknown>).isSuperAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const baseUrl = process.env.APP_URL ?? `http://localhost:${process.env.PORT ?? 3000}`
  const cronSecret = process.env.CRON_SECRET ?? ""

  try {
    const res = await fetch(`${baseUrl}/api/cron/portais-scan`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cronSecret}`,
        "Content-Type": "application/json",
      },
    })

    const data = await res.json()
    return NextResponse.json(data, { status: res.status })
  } catch (err) {
    return NextResponse.json(
      { error: "Erro ao disparar scan", details: String(err) },
      { status: 500 }
    )
  }
}

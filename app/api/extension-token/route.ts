/**
 * GET  /api/extension-token  → retorna token atual (ou null)
 * POST /api/extension-token  → gera novo token
 * DELETE /api/extension-token → revoga token
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"
import { randomBytes } from "crypto"

export const runtime = "nodejs"

function corsHeaders(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  const allowed = origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://");
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "null",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Max-Age": "86400",
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { extensionApiToken: true },
  })

  return NextResponse.json({ token: dbUser?.extensionApiToken ?? null }, { headers: corsHeaders(req) })
}

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const token = randomBytes(32).toString("hex")

  await prisma.user.update({
    where: { id: user.id },
    data: { extensionApiToken: token },
  })

  return NextResponse.json({ token }, { headers: corsHeaders(req) })
}

export async function DELETE(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  await prisma.user.update({
    where: { id: user.id },
    data: { extensionApiToken: null },
  })

  return NextResponse.json({ ok: true }, { headers: corsHeaders(req) })
}

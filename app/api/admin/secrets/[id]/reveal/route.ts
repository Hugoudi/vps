/**
 * POST /api/admin/secrets/[id]/reveal — revela o valor (auditado)
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { decryptSecret } from "@/lib/secrets-vault";

export const runtime = "nodejs";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const [user, err] = await requireSuperAdmin();
  if (err) return err;

  const { id } = await params;
  const secret = await prisma.adminSecret.findUnique({ where: { id } });
  if (!secret) return NextResponse.json({ error: "não encontrado" }, { status: 404 });

  const value = decryptSecret(secret.ciphertext);

  await prisma.adminSecret.update({
    where: { id },
    data: { lastRevealedAt: new Date(), lastRevealById: user?.id },
  });
  await prisma.auditLog.create({
    data: {
      userId: user?.id,
      action: "OTHER",
      entityType: "AdminSecret",
      entityId: id,
      description: `secret ${secret.key} revelado`,
      ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: req.headers.get("user-agent") ?? null,
    },
  }).catch(() => {});

  return NextResponse.json({ value });
}

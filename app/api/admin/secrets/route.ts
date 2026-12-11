/**
 * GET    /api/admin/secrets      — lista secrets (sem valores) + status do env
 * POST   /api/admin/secrets      — cria/atualiza {key, value, category?, notes?}
 * DELETE /api/admin/secrets?id=  — remove
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { encryptSecret } from "@/lib/secrets-vault";

export const runtime = "nodejs";

function envStatus(key: string): "set" | "placeholder" | "missing" {
  const v = process.env[key];
  if (v === undefined || v === "") return "missing";
  if (/SENSITIVE|PLACEHOLDER|CHANGEME/i.test(v)) return "placeholder";
  return "set";
}

async function audit(userId: string | undefined, entityId: string, description: string, req: NextRequest) {
  await prisma.auditLog.create({
    data: {
      userId,
      action: "CONFIG_UPDATED",
      entityType: "AdminSecret",
      entityId,
      description,
      ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: req.headers.get("user-agent") ?? null,
    },
  }).catch(() => {});
}

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const rows = await prisma.adminSecret.findMany({
    orderBy: [{ category: "asc" }, { key: "asc" }],
    include: { createdBy: { select: { email: true } }, lastRevealBy: { select: { email: true } } },
  });

  return NextResponse.json({
    secrets: rows.map((s) => ({
      id: s.id,
      key: s.key,
      category: s.category,
      notes: s.notes,
      envStatus: envStatus(s.key),
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      lastRevealedAt: s.lastRevealedAt,
      lastRevealBy: s.lastRevealBy?.email ?? null,
      createdBy: s.createdBy?.email ?? null,
    })),
  });
}

export async function POST(req: NextRequest) {
  const [user, err] = await requireSuperAdmin();
  if (err) return err;

  const body = await req.json().catch(() => ({}));
  const key = String(body.key ?? "").trim();
  const value = String(body.value ?? "");
  if (!key || !/^[A-Z0-9_]+$/i.test(key)) {
    return NextResponse.json({ error: "key inválida" }, { status: 400 });
  }
  if (!value) {
    return NextResponse.json({ error: "value obrigatório" }, { status: 400 });
  }

  const ciphertext = encryptSecret(value);
  const secret = await prisma.adminSecret.upsert({
    where: { key },
    create: {
      key,
      ciphertext,
      category: String(body.category ?? "geral").trim() || "geral",
      notes: body.notes ? String(body.notes) : null,
      createdById: user?.id,
    },
    update: {
      ciphertext,
      category: body.category !== undefined ? String(body.category).trim() || "geral" : undefined,
      notes: body.notes !== undefined ? String(body.notes) : undefined,
    },
  });

  await audit(user?.id, secret.id, `secret ${key} salvo no cofre`, req);
  return NextResponse.json({ ok: true, id: secret.id });
}

export async function DELETE(req: NextRequest) {
  const [user, err] = await requireSuperAdmin();
  if (err) return err;

  const id = req.nextUrl.searchParams.get("id") ?? "";
  const secret = await prisma.adminSecret.findUnique({ where: { id } });
  if (!secret) return NextResponse.json({ error: "não encontrado" }, { status: 404 });

  await prisma.adminSecret.delete({ where: { id } });
  await audit(user?.id, id, `secret ${secret.key} removido do cofre`, req);
  return NextResponse.json({ ok: true });
}

/**
 * GET  /api/settings/empresa  — retorna cnpj e razaoSocial da org
 * POST /api/settings/empresa  — salva cnpj e razaoSocial da org
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  const [user, err] = await requirePermission("canAccessConfig");
  if (err) return err;
  if (!user.organizationId) return NextResponse.json({ cnpj: null, razaoSocial: null });

  const org = await prisma.organization.findUnique({
    where:  { id: user.organizationId },
    select: { cnpj: true, razaoSocial: true },
  });

  return NextResponse.json({ cnpj: org?.cnpj ?? null, razaoSocial: org?.razaoSocial ?? null });
}

export async function POST(req: Request) {
  const [user, err] = await requirePermission("canAccessConfig");
  if (err) return err;
  if (!user.organizationId) return NextResponse.json({ error: "Org não encontrada" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const cnpj       = (body.cnpj       ?? "").replace(/\D/g, "").substring(0, 14);
  const razaoSocial = (body.razaoSocial ?? "").trim().substring(0, 255);

  if (cnpj && cnpj.length !== 14) {
    return NextResponse.json({ error: "CNPJ inválido — deve ter 14 dígitos" }, { status: 400 });
  }

  await prisma.organization.update({
    where: { id: user.organizationId },
    data:  { cnpj: cnpj || null, razaoSocial: razaoSocial || null },
  });

  return NextResponse.json({ ok: true, cnpj: cnpj || null, razaoSocial: razaoSocial || null });
}

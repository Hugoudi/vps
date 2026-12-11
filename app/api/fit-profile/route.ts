/**
 * GET  /api/fit-profile  — retorna perfil da organização
 * PUT  /api/fit-profile  — salva/atualiza perfil
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { DEFAULT_FIT_PROFILE, type FitProfile } from "@/lib/fit-score";

export const runtime = "nodejs";

const KEY = "fit_profile";

export async function GET() {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  if (!user.organizationId) {
    return NextResponse.json({ error: "Sem organização" }, { status: 400 });
  }

  const setting = await prisma.appSettings.findFirst({
    where: { key: KEY, organizationId: user.organizationId },
  });

  const profile: FitProfile = setting
    ? (JSON.parse(setting.value) as FitProfile)
    : DEFAULT_FIT_PROFILE;

  return NextResponse.json({ profile });
}

export async function PUT(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  if (!user.organizationId) {
    return NextResponse.json({ error: "Sem organização" }, { status: 400 });
  }

  const body = await req.json().catch(() => null) as FitProfile | null;
  if (!body) return NextResponse.json({ error: "Body inválido" }, { status: 400 });

  const profile: FitProfile = {
    keywords:    Array.isArray(body.keywords)   ? body.keywords.map(String).filter(Boolean)   : [],
    ufs:         Array.isArray(body.ufs)        ? body.ufs.map((u) => String(u).toUpperCase()).filter(Boolean) : [],
    valorMin:    typeof body.valorMin  === "number" ? body.valorMin  : null,
    valorMax:    typeof body.valorMax  === "number" ? body.valorMax  : null,
    porte:       ["ME", "EPP", "GRANDE"].includes(body.porte as string) ? body.porte : null,
    modalidades: Array.isArray(body.modalidades) ? body.modalidades.map(String).filter(Boolean) : [],
  };

  await prisma.appSettings.upsert({
    where:  { key_organizationId: { key: KEY, organizationId: user.organizationId } },
    create: { key: KEY, value: JSON.stringify(profile), organizationId: user.organizationId },
    update: { value: JSON.stringify(profile) },
  });

  return NextResponse.json({ ok: true, profile });
}

/**
 * GET/PUT /api/admin/whatsapp-number
 *
 * Número do WhatsApp comercial da plataforma — canal humano de dúvidas.
 * SuperAdmin only. Salvo em AppSettings com key="whatsapp_comercial"
 * e organizationId=null (setting global, não por org).
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { WA_NUMBER_KEY } from "@/lib/whatsapp-settings";

async function getNumber(): Promise<string | null> {
  const s = await prisma.appSettings.findFirst({
    where: { key: WA_NUMBER_KEY, organizationId: null },
  });
  return s?.value ?? null;
}

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;
  return NextResponse.json({ number: await getNumber() });
}

export async function PUT(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { number } = await req.json().catch(() => ({}));
  const digits = String(number ?? "").replace(/\D/g, "");
  if (digits && (digits.length < 12 || digits.length > 13)) {
    return NextResponse.json(
      { error: "Use DDI+DDD+número, só dígitos (ex: 5569912345678)" },
      { status: 400 },
    );
  }

  const existing = await prisma.appSettings.findFirst({
    where: { key: WA_NUMBER_KEY, organizationId: null },
  });
  if (existing) {
    await prisma.appSettings.update({ where: { id: existing.id }, data: { value: digits } });
  } else {
    await prisma.appSettings.create({ data: { key: WA_NUMBER_KEY, value: digits } });
  }

  return NextResponse.json({ ok: true, number: digits });
}

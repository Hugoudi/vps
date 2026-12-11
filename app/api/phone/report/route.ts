import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

/**
 * POST /api/phone/report
 * O app Android reporta o resultado da validação SMTP local.
 * Body: { tier?: string, origem?: string, stats?: object,
 *         results: [{ email, source: "bounce"|"catchall"|"disposable"|"unverifiable", reason?: string }] }
 * Grava optouts em EmailOptOut + marcador AppSettings["prospeccao.lastLocalValidation"].
 * Auth: header x-phone-key === PHONE_API_KEY.
 */

function authed(req: Request): boolean {
  const key = process.env.PHONE_API_KEY;
  return !!key && req.headers.get("x-phone-key") === key;
}

const ALLOWED_SOURCES = new Set(["bounce", "catchall", "disposable", "unverifiable"]);

export async function POST(req: Request) {
  if (!authed(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: { results?: { email: string; source: string; reason?: string }[]; validEmails?: string[]; tier?: string; origem?: string; stats?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const results = Array.isArray(body.results) ? body.results : [];
  const valid = results.filter(r => r?.email && ALLOWED_SOURCES.has(r.source));

  let suprimidos = 0;
  for (const r of valid) {
    const email = r.email.toLowerCase().trim();
    if (!email) continue;
    await prisma.emailOptOut.upsert({
      where: { email },
      create: { email, source: r.source, reason: r.reason ?? null },
      update: {},
    }).then(() => suprimidos++).catch(() => {});
  }

  // Whitelist: emails com mailbox_exists confirmado no probe SMTP.
  // Sai da fila /pending por 30 dias; o disparo em lote pode exigir
  // validação fresca (zero-bounce).
  const validEmails = Array.isArray(body.validEmails) ? body.validEmails : [];
  let validados = 0;
  for (const e of validEmails) {
    const email = String(e || "").toLowerCase().trim();
    if (!email) continue;
    await prisma.emailValidado.upsert({
      where: { email },
      create: { email, origem: body.origem ?? "celular" },
      update: { validadoEm: new Date(), origem: body.origem ?? "celular" },
    }).then(() => validados++).catch(() => {});
  }

  // Marcador que o painel lê para liberar/avisar o disparo
  const marker = JSON.stringify({
    at: new Date().toISOString(),
    origem: body.origem ?? "celular",
    tier: body.tier ?? null,
    stats: body.stats ?? {},
    suprimidos,
    validados,
    totalRecebido: results.length,
  });
  const existing = await prisma.appSettings.findFirst({
    where: { key: "prospeccao.lastLocalValidation", organizationId: null },
    select: { id: true },
  });
  if (existing) {
    await prisma.appSettings.update({ where: { id: existing.id }, data: { value: marker } });
  } else {
    await prisma.appSettings.create({
      data: { key: "prospeccao.lastLocalValidation", value: marker, organizationId: null },
    });
  }

  return NextResponse.json({ ok: true, recebidos: results.length, suprimidos });
}

/**
 * GET /api/cron/checkout-abandono — a cada 5 min
 *
 * Quem clicou em pagar (checkout:started) e não teve desfecho
 * (payment:approved/pending/rejected) em até ~10min é lead quente:
 * a 1 clique de pagar. Antes isso só aparecia no recovery email
 * do dia seguinte — agora o dono é alertado na hora via WhatsApp/
 * ntfy + email, pra chamar a pessoa enquanto ainda está quente.
 *
 * Dedup via AuditLog (checkout_abandono:alert por evento).
 * Autorizado por Bearer CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";
import { sendWhatsAppText } from "@/lib/whatsapp-notify";
import { sendEmailOrThrow } from "@/lib/email";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

const JANELA_MIN = 90; // olha abandonos das últimas 90min
const GRACE_MIN = 10;  // só alerta se passou X min sem desfecho

const FROM = (process.env.EMAIL_FROM ?? "noreply@liciteagora.com.br").replace(/[\r\n]+/g, "").trim();

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const inicio = new Date(Date.now() - JANELA_MIN * 60_000);
  const grace = new Date(Date.now() - GRACE_MIN * 60_000);

  const inicios = await prisma.funnelEvent.findMany({
    where: { event: "checkout:started", createdAt: { gte: inicio, lte: grace } },
    select: { id: true, email: true, organizationId: true, createdAt: true, data: true },
    orderBy: { createdAt: "desc" },
  });
  if (!inicios.length) return NextResponse.json({ ok: true, abandonos: 0 });

  let alertados = 0;
  const detalhes: { nome: string; plano: unknown; valor: unknown }[] = [];

  for (const ev of inicios) {
    // desfecho posterior? (pagou, Pix pendente, recusado ou completou)
    const fechou = await prisma.funnelEvent.findFirst({
      where: {
        ...(ev.organizationId ? { organizationId: ev.organizationId } : { email: ev.email }),
        event: { in: ["payment:approved", "payment:pending", "payment:rejected", "checkout:completed"] },
        createdAt: { gte: ev.createdAt },
      },
      select: { id: true },
    });
    if (fechou) continue;

    // já alertado?
    const ja = await prisma.auditLog.findFirst({
      where: { action: "OTHER", entityType: "FunnelEvent", entityId: ev.id },
      select: { id: true },
    });
    if (ja) continue;

    const org = ev.organizationId
      ? await prisma.organization.findUnique({
          where: { id: ev.organizationId },
          select: { name: true, user: { select: { name: true, whatsappNumber: true }, take: 1, orderBy: { createdAt: "asc" } } },
        })
      : null;
    const u = org?.user?.[0];
    const data = (ev.data ?? {}) as Record<string, unknown>;
    const plano = data.plan ?? "?";
    const valor = data.amount;

    const hora = ev.createdAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    const nome = org?.name ?? u?.name ?? ev.email ?? "desconhecido";
    const zap = u?.whatsappNumber ? String(u.whatsappNumber).replace(/\D/g, "") : null;
    const waLink = zap ? `https://wa.me/${zap.length >= 12 ? zap : `55${zap}`}` : null;

    const linhas = [
      "🔥 Checkout abandonado — LiciteAgora",
      `${nome} clicou em pagar${valor ? ` R$${valor}` : ""} (${plano}) às ${hora} e não concluiu.`,
      ev.email ? `Email: ${ev.email}` : null,
      u?.whatsappNumber ? `WhatsApp: ${u.whatsappNumber}` : null,
      waLink ? `Chamar: ${waLink}` : null,
    ].filter(Boolean).join("\n");

    // WhatsApp/push pro dono — mesmo canal do alerta de novo cadastro
    const notifyNumber = process.env.WHATSAPP_NOTIFY_NUMBER ?? "";
    if (notifyNumber || process.env.WHATSAPP_PROVIDER === "ntfy") {
      await sendWhatsAppText(notifyNumber, linhas).catch(() => {});
    }

    // Email paralelo pro dono — canal que sempre chega
    const dono = process.env.CHECKOUT_ALERT_EMAIL ?? (await prisma.user.findFirst({
      where: { organization: { status: "ACTIVE" } },
      orderBy: { createdAt: "asc" },
      select: { email: true },
    }))?.email;
    if (dono) {
      await sendEmailOrThrow({
        from: FROM,
        to: dono,
        subject: `🔥 Checkout abandonado: ${nome} — ${String(plano)}${valor ? ` R$${valor}` : ""}`,
        text: linhas,
      }, "checkout-abandono").catch((e) => logger.warn({ err: String(e) }, "[checkout-abandono] email falhou"));
    }

    await prisma.auditLog.create({
      data: {
        action: "OTHER",
        entityType: "FunnelEvent",
        entityId: ev.id,
        organizationId: ev.organizationId ?? undefined,
        description: "checkout_abandono:alert",
      },
    }).catch(() => {});
    alertados++;
    detalhes.push({ nome, plano, valor });
  }

  logger.info({ alertados }, "[checkout-abandono] concluído");
  return NextResponse.json({ ok: true, abandonos: alertados, detalhes });
}

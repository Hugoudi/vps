/**
 * POST /api/email/webhook
 *
 * Webhook de eventos do Resend (e compatível com Brevo).
 * Resend envia JSON com { type, data: { to: ["email@..."], email_id, ... } }
 * Brevo envia JSON com { event, email, ... }
 *
 * Eventos tratados:
 *   - bounced / hard_bounced / soft_bounced  → suprime (hard) ou loga (soft)
 *   - complaint / marked_as_spam             → suprime
 *   - delivered / opened / clicked           → loga (métrica)
 *
 * Supressão é gravada em EmailOptOut com source = "bounce" | "complaint".
 * Idempotente (upsert).
 *
 * Segurança: verifica assinatura Svix (Resend) usando RESEND_WEBHOOK_SECRET.
 * Ref: https://resend.com/docs/webhooks/verify-webhooks-requests
 */
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { prisma } from "@/lib/db";
import {
  trackEmailDelivered,
  trackEmailDelayed,
  trackEmailOpened,
  trackEmailClicked,
  trackEmailBounced,
  trackEmailComplaint,
  markEmailAsScanner,
} from "@/lib/funnel-db";
import { classifyEmailEngagement } from "@/lib/visitor";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (process.env.NODE_ENV === "production" && !secret) {
    console.error("[email-webhook] RESEND_WEBHOOK_SECRET ausente em produção");
    return NextResponse.json({ ok: false, error: "Webhook não configurado" }, { status: 503 });
  }

  // Resend usa Svix para assinar webhooks. Precisamos do body RAW (não parsed)
  // porque a assinatura é sensível a qualquer alteração no payload.
  const payload = await req.text();

  let body: any;
  if (secret) {
    // Verificação via SDK da Resend (Svix)
    const resend = new Resend("dummy"); // key não usada para verify
    const svixId = req.headers.get("svix-id");
    const svixTimestamp = req.headers.get("svix-timestamp");
    const svixSignature = req.headers.get("svix-signature");

    if (!svixId || !svixTimestamp || !svixSignature) {
      // Fallback: compatibilidade com Brevo — ela não assina nem envia
      // Authorization configurável, então aceita ?key= na URL além do header.
      // BREVO_WEBHOOK_KEY é uma chave dedicada (o RESEND_WEBHOOK_SECRET é o
      // signing secret do Svix e fica inacessível fora da Vercel).
      const provided = req.headers.get("Authorization");
      const providedKey = req.nextUrl.searchParams.get("key");
      const brevoKey = process.env.BREVO_WEBHOOK_KEY;
      const authOk =
        provided === `Bearer ${secret}` || provided === secret || providedKey === secret ||
        (brevoKey != null && brevoKey !== "" &&
          (provided === `Bearer ${brevoKey}` || provided === brevoKey || providedKey === brevoKey));
      if (!authOk) {
        console.warn("[email-webhook] 401 — sem headers Svix e Authorization inválida");
        return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      // Brevo: parse do body normalmente
      try { body = JSON.parse(payload); } catch {
        return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
      }
    } else {
      // Resend: verifica assinatura Svix
      try {
        body = resend.webhooks.verify({
          payload,
          headers: {
            id: svixId,
            timestamp: svixTimestamp,
            signature: svixSignature,
          },
          webhookSecret: secret,
        });
      } catch (err: any) {
        console.error("[email-webhook] Assinatura Svix inválida:", err?.message ?? err);
        return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 401 });
      }
    }
  } else {
    // Dev: sem secret configurado, parse direto
    try { body = JSON.parse(payload); } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
    }
  }

  // Normaliza formato Resend vs Brevo
  const type: string | undefined =
    body?.data?.type ?? body?.event ?? body?.type ?? body?.data?.event;
  // Resend novo formato: data.to é um array ["email@..."]
  const rawEmail: string | undefined =
    body?.data?.email ?? body?.email ?? body?.recipient ??
    (Array.isArray(body?.data?.to) ? body.data.to[0] : undefined) ??
    (Array.isArray(body?.to) ? body.to[0] : undefined);
  const messageId: string | undefined =
    body?.data?.email_id ?? body?.messageId ?? body?.message_id ??
    body?.["message-id"]; // Brevo envia com hífen
  // URL clicada — Resend envia em data.click.url; Brevo manda top-level link.
  const clickUrl: string | undefined =
    body?.data?.click?.url ?? body?.data?.link ?? body?.data?.url ??
    body?.link ?? body?.url;
  // Resend inclui userAgent/ipAddress no evento de click — usado para
  // separar clique humano de scanner de gateway (SafeLinks, Proofpoint...).
  const clickUa: string | undefined =
    body?.data?.click?.userAgent ?? body?.data?.click?.user_agent ??
    body?.data?.userAgent ?? body?.userAgent ?? body?.user_agent;
  const clickIp: string | undefined =
    body?.data?.click?.ipAddress ?? body?.data?.click?.ip ??
    body?.data?.ipAddress ?? body?.ipAddress ?? body?.ip;
  // Tipo de bounce (Resend pode mandar em bounceType, bounce.type ou bounce_type)
  const bounceType: string = (
    body?.data?.bounceType ?? body?.data?.bounce?.type ??
    body?.data?.bounce_type ?? ""
  ).toLowerCase();

  if (!type || !rawEmail) {
    return NextResponse.json({ ok: false, error: "Missing type or email" }, { status: 400 });
  }

  // Resend pode enviar o destinatário formatado ("Nome <email>" ou
  // "=?utf-8?q?...?= <email>") — extrai o endereço puro para a chave
  // de supressão casar com o email armazenado no banco.
  const addrMatch = rawEmail.match(/<([^<>\s]+@[^<>\s]+)>/);
  const emailNorm = (addrMatch ? addrMatch[1] : rawEmail).toLowerCase().trim();
  const typeNorm = type.toLowerCase();

  try {
    // Eventos que suprimem (hard bounce, complaint)
    // Soft bounce NÃO suprime — caixa cheia/temporário não mata o contato.
    const isBounce = typeNorm.includes("bounced") || typeNorm.includes("bounce");
    const isHardBounce =
      isBounce && !typeNorm.includes("soft") && !bounceType.includes("soft");

    const isComplaint =
      typeNorm.includes("complaint") || typeNorm.includes("spam") || typeNorm.includes("marked_as_spam");

    // Brevo: nomes de evento diferentes do Resend
    const isClick = typeNorm.includes("clicked") || typeNorm === "click" || typeNorm === "unique_click";
    const isUnsubscribe = typeNorm === "unsubscribed" || typeNorm === "list_unsubscription";
    // Brevo transacional: bounce permanente chega como "invalid", "blocked"
    // ou "error" (a API rejeita hard_bounce/blocked_email como nomes de evento)
    const isInvalidEmail = ["invalid_email", "blocked_email", "invalid", "blocked", "error"].includes(typeNorm);

    // Todos os writes são awaited — na Vercel a lambda congela ao enviar a
    // resposta e promises fire-and-forget são mortas antes de gravar.
    if (isHardBounce) {
      await prisma.emailOptOut.upsert({
        where: { email: emailNorm },
        create: { email: emailNorm, source: "bounce" },
        update: { source: "bounce" },
      });
      await trackEmailBounced(emailNorm, "hard").catch(() => {});
      console.log(`[email-webhook] SUPPRESS bounce: ${emailNorm} (msg=${messageId ?? "-"} type=${bounceType || "?"})`);
    } else if (isComplaint) {
      await prisma.emailOptOut.upsert({
        where: { email: emailNorm },
        create: { email: emailNorm, source: "complaint" },
        update: { source: "complaint" },
      });
      await trackEmailComplaint(emailNorm).catch(() => {});
      console.log(`[email-webhook] SUPPRESS complaint: ${emailNorm} (msg=${messageId ?? "-"})`);
    } else if (isInvalidEmail) {
      // Brevo invalid_email/blocked: endereço inexistente — suprime como bounce
      await prisma.emailOptOut.upsert({
        where: { email: emailNorm },
        create: { email: emailNorm, source: "bounce" },
        update: { source: "bounce" },
      });
      await trackEmailBounced(emailNorm, "hard").catch(() => {});
      console.log(`[email-webhook] SUPPRESS ${typeNorm}: ${emailNorm}`);
    } else if (isUnsubscribe) {
      await prisma.emailOptOut.upsert({
        where: { email: emailNorm },
        create: { email: emailNorm, source: "unsubscribe" },
        update: { source: "unsubscribe" },
      });
      console.log(`[email-webhook] SUPPRESS unsubscribe: ${emailNorm}`);
    } else if (isBounce) {
      // Soft bounce: loga mas não suprime (caixa cheia, temporário)
      await trackEmailBounced(emailNorm, "soft").catch(() => {});
      console.warn(`[email-webhook] soft bounce: ${emailNorm} (msg=${messageId ?? "-"})`);
    } else if (typeNorm.includes("delayed") || typeNorm.includes("deferred")) {
      // Entrega adiada (greylisting/retry) — explica o gap sent→delivered
      await trackEmailDelayed(emailNorm, messageId).catch(() => {});
      console.log(`[email-webhook] ${typeNorm}: ${emailNorm}`);
    } else if (typeNorm.includes("delivered")) {
      // Idempotência: Resend pode reenviar o mesmo evento (retry do Svix) —
      // delivered é único por email_id, dedupar evita contagem dupla.
      const existing = await prisma.funnelEvent.findFirst({
        where: messageId
          ? { email: emailNorm, event: "email:delivered", data: { path: ["messageId"], equals: messageId } }
          : { email: emailNorm, event: "email:delivered", createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
        select: { id: true },
      }).catch(() => null);
      if (!existing) await trackEmailDelivered(emailNorm, messageId).catch(() => {});
      console.log(`[email-webhook] ${typeNorm}: ${emailNorm}`);
    } else if (typeNorm.includes("opened")) {
      // Open é só um pixel — sem UA do abridor. Classifica por timing:
      // abertura <2min após envio é gateway renderizando, não humano.
      const v = await classifyEmailEngagement({ email: emailNorm }).catch(() => null);
      await trackEmailOpened(emailNorm, messageId, v ?? undefined).catch(() => {});
      console.log(`[email-webhook] ${typeNorm}: ${emailNorm}`);
    } else if (isClick) {
      // Clique no honeypot (link invisível) = prova definitiva de máquina:
      // classifica este clique como scanner E rotula retroativamente todos
      // os eventos anteriores deste email.
      const isHoneypot = !!clickUrl && clickUrl.includes("/api/email/hp");
      const v = await classifyEmailEngagement({ email: emailNorm, ua: clickUa, ip: clickIp, isHoneypot }).catch(() => null);
      await trackEmailClicked(emailNorm, messageId, clickUrl, v ?? undefined).catch(() => {});
      if (isHoneypot) {
        const n = await markEmailAsScanner(emailNorm).catch(() => 0);
        console.log(`[email-webhook] honeypot click: ${emailNorm} → ${n} eventos rotulados scanner`);
      }
      console.log(`[email-webhook] ${typeNorm}: ${emailNorm} url=${clickUrl ?? "-"} ua=${clickUa ? clickUa.slice(0, 60) : "-"}`);
    } else {
      console.log(`[email-webhook] unhandled event: ${typeNorm} for ${emailNorm}`);
    }
  } catch (err) {
    console.error("[email-webhook] erro DB:", err);
    // Retorna 200 mesmo assim para Resend não reenviar
  }

  return NextResponse.json({ ok: true });
}

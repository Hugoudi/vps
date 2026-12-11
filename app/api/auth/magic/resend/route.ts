/**
 * POST /api/auth/magic/resend — "me mande um novo link de acesso".
 *
 * É a saída do beco /login?magic=expired: usuário sem senha que clicou num
 * link morto (consumido ou substituído por um email mais novo) pede outro
 * sem precisar lembrar senha nenhuma — o email dele É a credencial.
 *
 * Responde 200 sempre (mesmo para email inexistente): não vaza se um
 * endereço está cadastrado. Rate limit por IP e por destinatário.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import { createMagicSession } from "@/lib/magic-link";
import { sendMagicAccessEmail } from "@/lib/email";

export const runtime = "nodejs";

function clientIp(request: NextRequest) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown"
  );
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request);
  const rlIp = await rateLimit(`magic-resend-ip:${ip}`, 5, 15 * 60_000);
  if (!rlIp.ok) {
    // Mesmo no 429 não confirmamos existência — só limitamos volume.
    return NextResponse.json(
      { error: "Muitas tentativas. Tente novamente em alguns minutos." },
      { status: 429 }
    );
  }

  let email = "";
  try {
    const body = await request.json();
    email = String(body?.email ?? "").toLowerCase().trim();
  } catch {
    email = "";
  }
  if (!email || !email.includes("@")) {
    return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
  }

  const rlEmail = await rateLimit(`magic-resend:${email}`, 3, 60 * 60_000);
  if (!rlEmail.ok) {
    return NextResponse.json({ ok: true }); // finge sucesso, não amplia enumeração
  }

  const user = await prisma.user.findFirst({
    where: { email, isActive: true },
    select: { id: true, name: true },
  });

  if (user) {
    try {
      const magic = await createMagicSession(email);
      if (magic) {
        await sendMagicAccessEmail({ to: email, name: user.name ?? "", link: magic("/alerts") });
        logger.info({ userId: user.id }, "[auth/magic] link de acesso reenviado");
      }
    } catch (err: any) {
      // Falha de envio não deve vazar para o cliente — loga e responde ok.
      logger.error({ err: err?.message, email }, "[auth/magic] falha ao reenviar link");
    }
  }

  return NextResponse.json({ ok: true });
}

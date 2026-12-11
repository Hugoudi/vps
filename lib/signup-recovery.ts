/**
 * lib/signup-recovery.ts
 *
 * Recuperação de abandono do /convite: quando o lead abre a página com
 * SignupToken e sai sem concluir (evento signup:abandoned), enviamos um
 * email de recuperação com o MESMO link — o "carrinho abandonado" do funil.
 *
 * Regras de segurança:
 *  - Token precisa existir, estar válido e não ter sido usado
 *  - Só envia se o token tiver emailForn (preenchedo no envio do outreach)
 *  - 1 email por token (dedupe via FunnelEvent signup:recovery_sent)
 *  - Não envia se o email já concluiu signup (signup:complete no mesmo email)
 */

import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { trackFunnelEvent } from "@/lib/funnel-db";
import { sendSignupRecoveryEmail } from "@/lib/email";

export async function maybeRecoverAbandonedSignup(token: string): Promise<void> {
  try {
    const record = await prisma.signupToken.findUnique({ where: { token } });
    if (!record || record.usedAt || record.expiresAt < new Date()) return;

    const data = (record.data ?? {}) as Record<string, unknown>;
    const email = typeof data.emailForn === "string" ? data.emailForn : null;
    if (!email) return;

    // Já converteu ou já recebeu recuperação → não reenvia
    const [completed, alreadySent] = await Promise.all([
      prisma.funnelEvent.findFirst({
        where: { event: "signup:complete", email },
        select: { id: true },
      }),
      prisma.funnelEvent.findFirst({
        where: {
          event: "signup:recovery_sent",
          data: { path: ["t"], equals: token },
        },
        select: { id: true },
      }),
    ]);
    if (completed || alreadySent) return;

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";
    const link = `${appUrl}/convite?t=${token}`;
    const nome = typeof data.nomeForn === "string" ? data.nomeForn : "";

    await sendSignupRecoveryEmail(email, nome, link, {
      orgao: typeof data.orgao === "string" ? data.orgao : null,
      valor: typeof data.valor === "number" ? data.valor : null,
    });

    await trackFunnelEvent({
      stage: "acquisition",
      event: "signup:recovery_sent",
      email,
      source: "email_token",
      campaignId: typeof data.campaignId === "string" ? data.campaignId : undefined,
      data: { t: token },
    });

    logger.info({ email }, "[signup-recovery] Email de recuperação enviado");
  } catch (err: any) {
    // Recuperação nunca pode quebrar o tracking do evento original
    logger.warn({ err: err?.message ?? err }, "[signup-recovery] Falha ao enviar email de recuperação");
  }
}

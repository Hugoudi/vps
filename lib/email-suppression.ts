/**
 * Supressão global de email — quem clicou em "descadastrar" (ou bounceou,
 * marcou spam, tem catch-all) não recebe NENHUM email de lifecycle,
 * marketing ou digest. Compliance LGPD + proteção de reputação de domínio:
 * um opt-out que continua recebendo vira complaint, e complaint derruba a
 * entrega de TODOS os emails — inclusive os alertas de clientes pagantes.
 *
 * Uso: carregue o Set uma vez por execução (cron/loop) e cheque antes de
 * cada envio. Para cheque único, use isEmailSuppressed(email).
 *
 * O que NÃO passa por aqui (transacional legítimo): magic link de login,
 * reset de senha, verificação de email, recibo de pagamento — solicitados
 * pelo próprio usuário no momento.
 */
import { prisma } from "@/lib/db";

/** Carrega todos os emails suprimidos (opt-out/bounce/complaint/catch-all). */
export async function loadSuppressedEmails(): Promise<Set<string>> {
  const rows = await prisma.emailOptOut
    .findMany({ select: { email: true } })
    .catch(() => [] as { email: string }[]);
  return new Set(rows.map((r) => r.email.toLowerCase()));
}

/** Checagem única — prefira o Set em loops para não fazer N queries. */
export async function isEmailSuppressed(email: string): Promise<boolean> {
  const row = await prisma.emailOptOut
    .findUnique({ where: { email: email.toLowerCase() }, select: { id: true } })
    .catch(() => null);
  return row != null;
}

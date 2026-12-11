/**
 * Magic link — login em 1 clique a partir dos emails de lifecycle.
 *
 * Por que existe: o signup passwordless do /convite cria a conta com um hash
 * aleatório que o usuário nunca vê, e o passo "defina sua senha" é opcional
 * (85% dos trials de outubro pularam). Sem magic link, o CTA de qualquer
 * email cai no /login pedindo uma senha que não existe — diagnóstico de
 * produção em 18/10 registrou 6 usuários clicando nos emails depois do trial
 * expirar e ZERO eventos de app em seguida: clicavam e não conseguiam entrar.
 *
 * Decisões de segurança:
 *   - UM token por envio de email, N destinos. `createMagicSession` devolve um
 *     builder de URLs: dois CTAs no mesmo email compartilham o mesmo token.
 *   - Cada token vira um registro em `SignupToken` com `data.kind="magic"` e
 *     o HASH no campo token: N links vivem em paralelo e nenhum email mata o
 *     CTA do anterior. Antes eram 2 slots no User (loginOtp/loginOtpPrev) e o
 *     3º email do dia expelia o mais antigo — em produção (22/10) jobs de
 *     lifecycle da manhã invalidavam o link do digest clicado à tarde.
 *     Reusar SignupToken evita migration — o Neon estourou o limite de 1GB
 *     (E53100) e CREATE TABLE não aloca; esta tabela já tem páginas livres.
 *   - No banco fica só o SHA-256 do token; o segredo existe apenas na URL.
 *   - O consumo é atômico e acontece no POST (ver /api/auth/magic): scanners
 *     de email (SafeLinks/Proofpoint) seguem links com GET e consumiriam o
 *     token antes do humano — o mesmo motivo que já faz verify-email e
 *     unsubscribe exigirem POST (ver AGENTS.md).
 */
import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";

const TTL_MS = 7 * 24 * 3600 * 1000; // 7 dias: o email pode ser aberto dias depois

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ??
  process.env.APP_URL ??
  "https://www.liciteagora.com.br";

/** Destinos permitidos — evita que o parâmetro `next` vire redirect aberto. */
export const MAGIC_NEXT_ALLOWLIST = [
  "/alerts",
  "/pncp",
  "/config/plan",
  "/meu-desempenho",
  "/checkout",
  // Segunda chance de trial: cai no wizard, que impõe o passo "crie sua senha"
  // quando mustSetPassword — o recomeço termina com o usuário dono da conta.
  "/welcome",
  // Destinos dos emails de produto (digest diário, contratos/empenhos,
  // homologação, certidões). Prefixos: `/atas/:id` e `/bids/:id` passam.
  "/atas",
  "/bids",
  "/certidoes",
  "/monitor",
  // Links secundários dos emails de produto: resumo semanal aponta para o
  // buscador, e o pós-pagamento para o painel ("/" só casa exato — o
  // startsWith(`${p}/`) viraria "//", que já é bloqueado acima).
  "/buscador",
  "/",
];

export function isAllowedMagicNext(next: string): boolean {
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return false;
  // Query string é permitida (?tab=diarios) — só o path casa com a allowlist
  const path = next.split(/[?#]/)[0];
  return MAGIC_NEXT_ALLOWLIST.some((p) => path === p || path.startsWith(`${p}/`));
}

export function hashMagicToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Gera UM token para o usuário e devolve um builder de URLs. Use uma vez por
 * email e chame o builder para cada CTA. Retorna null se o usuário não existir
 * (prospecção, por exemplo) — o chamador cai no link normal.
 */
export async function createMagicSession(
  email: string,
): Promise<((next: string) => string) | null> {
  const normalized = email.toLowerCase().trim();
  const user = await prisma.user.findFirst({
    where: { email: normalized, isActive: true },
    select: { id: true },
  });
  if (!user) return null;

  const token = randomBytes(32).toString("hex");
  const hash = hashMagicToken(token);
  const expiresAt = new Date(Date.now() + TTL_MS);

  // Um registro por link — nenhum email novo invalida os anteriores. O campo
  // `token` guarda o HASH (nunca o plaintext): mesmo vazado, não dá login.
  // A limpeza oportunista remove só tokens magic mortos — convites ficam.
  await prisma.signupToken.create({
    data: {
      token: hash,
      expiresAt,
      data: { kind: "magic", userId: user.id, email: normalized },
    },
  });
  prisma.signupToken
    .deleteMany({
      where: {
        OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { not: null } }],
        data: { path: ["kind"], equals: "magic" },
      },
    })
    .catch(() => {});

  return (next: string) => {
    const url = new URL(`${APP_URL}/api/auth/magic`);
    url.searchParams.set("token", token);
    url.searchParams.set("e", normalized);
    url.searchParams.set("next", isAllowedMagicNext(next) ? next : "/alerts");
    return url.toString();
  };
}

/**
 * Versão tolerante a falhas para um único CTA: nunca lança e cai no link
 * normal se algo der errado — um email sem magic link ainda é melhor que um
 * email não enviado. Para emails com DOIS ou mais CTAs use
 * `createMagicSession`, senão o segundo token invalida o primeiro.
 */
export async function magicLinkOrFallback(
  email: string,
  next: string,
  fallback: string,
): Promise<string> {
  try {
    const build = await createMagicSession(email);
    return build ? build(next) : fallback;
  } catch {
    return fallback;
  }
}

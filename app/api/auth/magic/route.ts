/**
 * /api/auth/magic?token=...&e=email&next=/alerts
 *
 * Login em 1 clique a partir dos emails de lifecycle.
 *
 *   GET  → valida SEM consumir e renderiza uma página com um botão que faz POST.
 *   POST → consome o token atomicamente, cria a sessão e redireciona.
 *
 * Por que GET não entra direto: gateways corporativos de email (SafeLinks,
 * Proofpoint, Mimecast) seguem todos os links automaticamente. Um GET que
 * consumisse o token gastaria o uso único antes do humano clicar — e, pior,
 * criaria sessão e lastSeenAt falsos, poluindo exatamente as métricas que o
 * projeto trata em lib/visitor.ts. É a mesma regra que verify-email e
 * unsubscribe já seguem (AGENTS.md: "Ações críticas só via POST").
 *
 * Rota pública: o usuário chega deslogado, é esse o ponto. A segurança vem do
 * token de 256 bits (guardado só como SHA-256), uso único atômico, validade de
 * 7 dias, allowlist de destino e rate limit por IP.
 */
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { createAuditLog } from "@/lib/audit";
import { generateSessionToken, sessionCookieOptions, sessionExpiresAt, SESSION_COOKIE } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import { hashMagicToken, isAllowedMagicNext } from "@/lib/magic-link";
import { sendSupportMagicExpiredAlert } from "@/lib/email";

export const runtime = "nodejs";

// Link morto ≠ fim de linha: registra o evento e avisa o suporte pra resgatar
// o usuário manualmente. Dedup de 24h por email — scanner prefetching link
// velho não pode transformar isso em spam de suporte.
async function notifyMagicExpired(email: string, origem: string) {
  try {
    const normalized = email.toLowerCase().trim();
    const desde = new Date(Date.now() - 24 * 3600_000);
    const ja = await prisma.funnelEvent.findFirst({
      where: { event: "magic:expired", email: normalized, createdAt: { gte: desde } },
      select: { id: true },
    });
    const { trackFunnelEvent } = await import("@/lib/funnel-db");
    await trackFunnelEvent({
      stage: "activation", event: "magic:expired", email: normalized,
      data: { origem },
    });
    if (!ja) await sendSupportMagicExpiredAlert(normalized, origem);
  } catch {
    // alerta falhou — não bloqueia o redirect
  }
}

const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL ??
  process.env.APP_URL ??
  "https://www.liciteagora.com.br";

function redirectToLogin(reason: string, email?: string | null) {
  const url = new URL("/login", APP_URL);
  url.searchParams.set("magic", reason);
  // Carrega o email para o /login pré-preencher o campo do reenvio — um
  // passo a menos entre "link morto" e "link novo na caixa de entrada".
  if (email) url.searchParams.set("e", email);
  return NextResponse.redirect(url);
}

/**
 * Se o token já morreu MAS o usuário tem sessão válida, o link cumpriu seu
 * papel — manda direto para o destino em vez do erro. É o caso mais comum
 * do "expired" em produção: o usuário clica no mesmo email duas vezes (o
 * segundo clique encontra o token consumido) estando logado.
 */
async function redirectIfSessionAlive(request: NextRequest, next: string) {
  const cookie = request.cookies.get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  const session = await prisma.session.findUnique({
    where: { token: cookie },
    select: { expiresAt: true, user: { select: { isActive: true } } },
  });
  if (!session || session.expiresAt < new Date() || !session.user.isActive) return null;
  return NextResponse.redirect(new URL(next, APP_URL));
}

function clientIp(request: NextRequest) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown"
  );
}

function parseParams(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const nextRaw = p.get("next") ?? "/alerts";
  return {
    token: p.get("token"),
    email: p.get("e"),
    next: isAllowedMagicNext(nextRaw) ? nextRaw : "/alerts",
  };
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Página de confirmação — o clique humano no botão é que loga. */
function confirmPage(token: string, email: string, next: string) {
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Entrar — LiciteAgora</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    background:#033872;color:#e8ecf4;font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:24px}
  .card{background:#02264b;border:1px solid rgba(255,255,255,.08);border-radius:16px;
    padding:32px;max-width:400px;width:100%;text-align:center}
  h1{font-size:20px;margin:0 0 8px}
  p{font-size:14px;color:#8a93a8;margin:0 0 24px;line-height:1.5}
  button{width:100%;height:48px;background:#f07a0a;color:#fff;border:0;border-radius:12px;
    font-size:15px;font-weight:700;cursor:pointer}
  button:hover{background:#d97706}
</style></head>
<body><div class="card">
  <h1>Acessar sua conta</h1>
  <p>Você chegou pelo link do e-mail${email ? ` de <strong>${esc(email)}</strong>` : ""}.
     Clique abaixo para entrar.</p>
  <form method="POST" action="/api/auth/magic">
    <input type="hidden" name="token" value="${esc(token)}">
    <input type="hidden" name="e" value="${esc(email)}">
    <input type="hidden" name="next" value="${esc(next)}">
    <button type="submit">Entrar agora</button>
  </form>
  <script>
    (function(){
      var f=document.forms[0];
      if(!f) return;
      function go(){
        if(f.dataset.sent) return;
        f.dataset.sent="1";
        f.submit();
      }
      ["pointerdown","keydown","touchstart"].forEach(function(ev){
        document.addEventListener(ev, go, {once:true});
      });
      // Aba visível + foco = humano. Prefetch/scanner de GET não tem isso
      // e o token continua intacto (consumo só no POST).
      if(document.visibilityState==="visible"){
        setTimeout(function(){ if(document.hasFocus()) go(); }, 350);
      }
    })();
  </script>
</div></body></html>`;
  return new NextResponse(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest) {
  const rl = await rateLimit(`magic-view:${clientIp(request)}`, 30, 15 * 60_000);
  if (!rl.ok) return redirectToLogin("rate_limited");

  const { token, email, next } = parseParams(request);
  if (!token || !email) return redirectToLogin("invalid");

  // Valida SEM consumir — só para não mostrar o botão de um link morto.
  // Prioridade: tabela MagicLinkToken (link por email, sem rotação). Os slots
  // legados loginOtp/loginOtpPrev ficam como fallback pros links emitidos
  // antes desta mudança (morrem naturalmente em até 7 dias).
  const tokenHash = hashMagicToken(token);
  const now = new Date();
  const normalized = email.toLowerCase().trim();
  const valid =
    (await prisma.signupToken.findFirst({
      where: {
        token: tokenHash,
        usedAt: null,
        expiresAt: { gt: now },
        data: { path: ["kind"], equals: "magic" },
        AND: { data: { path: ["email"], equals: normalized } },
      },
      select: { id: true },
    })) ??
    (await prisma.user.findFirst({
      where: {
        email: normalized,
        isActive: true,
        OR: [
          { loginOtp: tokenHash, loginOtpExpiresAt: { gt: now } },
          { loginOtpPrev: tokenHash, loginOtpPrevExpiresAt: { gt: now } },
        ],
      },
      select: { id: true },
    }));
  if (!valid) {
    const alive = await redirectIfSessionAlive(request, next);
    if (alive) return alive;
    void notifyMagicExpired(email, "GET");
    return redirectToLogin("expired", email);
  }

  return confirmPage(token, email.toLowerCase().trim(), next);
}

export async function POST(request: NextRequest) {
  const rl = await rateLimit(`magic:${clientIp(request)}`, 20, 15 * 60_000);
  if (!rl.ok) return redirectToLogin("rate_limited");

  // Aceita o form da página de confirmação e, como fallback, a própria query.
  let token: string | null = null;
  let email: string | null = null;
  let next = "/alerts";
  try {
    const form = await request.formData();
    token = (form.get("token") as string) ?? null;
    email = (form.get("e") as string) ?? null;
    const n = (form.get("next") as string) ?? "/alerts";
    next = isAllowedMagicNext(n) ? n : "/alerts";
  } catch {
    const q = parseParams(request);
    token = q.token; email = q.email; next = q.next;
  }
  if (!token || !email) return redirectToLogin("invalid");

  const normalized = email.toLowerCase().trim();
  const tokenHash = hashMagicToken(token);

  const user = await prisma.user.findFirst({
    where: { email: normalized, isActive: true },
    select: { id: true, name: true, email: true, organizationId: true },
  });
  if (!user) {
    const alive = await redirectIfSessionAlive(request, next);
    return alive ?? redirectToLogin("expired", email);
  }

  const sessionToken = generateSessionToken();
  const expiresAt = sessionExpiresAt();

  // Consumo atômico + criação da sessão na mesma transação: o updateMany
  // condicional garante uso único mesmo com dois cliques simultâneos, e se a
  // sessão falhar o token volta atrás (sem isso o usuário perderia o link E
  // ficaria sem senha).
  try {
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      // 1) SignupToken(kind=magic): um registro por link — updateMany
      //    condicional mantém uso único mesmo com cliques simultâneos.
      const consumedTable = await tx.signupToken.updateMany({
        where: {
          token: tokenHash,
          usedAt: null,
          expiresAt: { gt: now },
          data: { path: ["kind"], equals: "magic" },
          AND: { data: { path: ["email"], equals: normalized } },
        },
        data: { usedAt: now },
      });
      // 2) Slots legados — links emitidos antes da tabela existir.
      let consumedLegacy = 0;
      if (consumedTable.count === 0) {
        const cur = await tx.user.updateMany({
          where: { id: user.id, loginOtp: tokenHash, loginOtpExpiresAt: { gt: now } },
          data: { loginOtp: null, loginOtpExpiresAt: null },
        });
        const prev =
          cur.count === 0
            ? await tx.user.updateMany({
                where: { id: user.id, loginOtpPrev: tokenHash, loginOtpPrevExpiresAt: { gt: now } },
                data: { loginOtpPrev: null, loginOtpPrevExpiresAt: null },
              })
            : { count: 0 };
        consumedLegacy = cur.count + prev.count;
      }
      if (consumedTable.count === 0 && consumedLegacy === 0) {
        throw new Error("magic_token_invalid");
      }

      await tx.user.update({ where: { id: user.id }, data: { lastSeenAt: now } });

      await tx.session.create({
        data: {
          id: randomUUID(),
          token: sessionToken,
          userId: user.id,
          organizationId: user.organizationId ?? null,
          expiresAt,
        },
      });
    });
  } catch (err: any) {
    if (err?.message !== "magic_token_invalid") {
      logger.error({ userId: user.id, err: err?.message }, "[auth/magic] falha ao criar sessão");
    }
    const alive = await redirectIfSessionAlive(request, next);
    if (alive) return alive;
    void notifyMagicExpired(email, "POST");
    return redirectToLogin("expired", email);
  }

  await createAuditLog({
    userId: user.id,
    organizationId: user.organizationId ?? undefined,
    action: "USER_LOGIN",
    entityType: "User",
    entityId: user.id,
    description: `Login via magic link do email: ${user.name} (${user.email})`,
  }).catch(() => {});

  const response = NextResponse.redirect(new URL(next, APP_URL));
  response.cookies.set({ ...sessionCookieOptions(expiresAt), value: sessionToken });
  logger.info({ userId: user.id, next }, "[auth/magic] login ok");
  return response;
}

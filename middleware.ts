import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getCachedOrgStatus, setCachedOrgStatus } from "@/lib/session-cache";

/**
 * Middleware de proteção de acesso
 * - Rate limiting por IP e rota
 * - Redireciona usuários com trial expirado para /config/plan
 * - Redireciona orgs suspensas/canceladas para /config/plan
 * - Permite acesso livre a rotas públicas
 */

// Rotas públicas que não precisam de verificação
const PUBLIC_PATHS = [
  "/",
  "/login",
  "/signup",
  "/signup/sucesso",
  "/convite",
  "/welcome",
  "/boas-vindas",
  "/config/plan",
  "/api/billing",
  "/api/auth",
  "/termos",
  "/politica-privacidade",
  "/privacidade",
  "/lgpd",
  "/cookies",
  "/landing",
  "/landpage",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/invite",
  "/unsubscribe",
  "/blocked",
  "/apresentacao",
  "/oferta", // página de dados do nicho — token próprio, decide pelo status da org
  "/favicon.ico",
  "/inteligencia-mercado",
  "/homologacao",
  "/design-preview", // protótipo visual — público em qualquer ambiente
];

// Prefixos públicos
const PUBLIC_PREFIXES = [
  "/api/auth",
  "/api/welcome",
  "/api/billing/webhook",
  "/api/billing/webhook-mp",
  "/api/landing",
  "/api/extension-monitors",
  "/api/extension-login",
  "/api/extension-companies",
  "/api/health",
  "/api/cron",
  "/api/internal", // wa-analyze etc. — auth própria via CRON_SECRET
  "/api/diagnostico",
  "/api/monitors/relay",
  "/api/pncp-live",
  "/api/pncp-preview",
  "/api/pncp-latest",
  "/api/pncp-test",
  "/api/email/unsubscribe",
  "/api/email/webhook",
  "/api/email/hp",
  "/api/funnel/track",
  "/api/auth/magic",
  "/api/phone", // app Android — auth própria via PHONE_API_KEY (x-phone-key)
  "/api/public/cnpj-preview",
  "/api/public/lead",
  "/api/public/stats",
  "/_next",
  "/public",
];

// Extensões de arquivos estáticos para ignorar
const STATIC_EXTENSIONS = [
  ".ico", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".css", ".js", ".json",
  ".woff", ".woff2", ".ttf", ".eot", ".otf", ".map", ".txt", ".xml",
];

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// Origens permitidas para requisições mutáveis (CSRF protection via Origin).
// Em produção, apenas o domínio da aplicação e a extensão do navegador.
function getAllowedOrigins(): string[] {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const origins = new Set<string>();
  if (appUrl) {
    try { origins.add(new URL(appUrl).origin); } catch {}
  }
  // Vercel expõe a URL de produção; fallback para o host da requisição.
  origins.add("https://www.liciteagora.com.br");
  origins.add("https://liciteagora.com.br");
  return Array.from(origins);
}

function isOriginAllowed(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  // Requisições sem Origin/Referer (mesmo-origin) são permitidas por padrão.
  // Navegadores enviam Origin em POST cross-site; same-origin POST pode omitir.
  if (!origin && !referer) return true;

  const allowed = getAllowedOrigins();
  // Extensões do navegador (chrome-extension://, moz-extension://) — permitidas
  // para integrações autenticadas por token próprio.
  if (origin && (origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://"))) {
    return true;
  }
  if (origin && allowed.includes(origin)) return true;
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (allowed.includes(refOrigin)) return true;
      if (refOrigin.startsWith("chrome-extension://") || refOrigin.startsWith("moz-extension://")) {
        return true;
      }
    } catch {}
  }
  return false;
}

type OrgStatus = {
  ok: boolean;
  plan?: string;
  status?: string;
  superAdmin?: boolean;
  error?: string;
};

// Cache Redis (60s) → fallback: /api/auth/check-org-status com o cookie de sessão.
async function resolveOrgStatus(request: NextRequest, sessionToken: string): Promise<OrgStatus | null> {
  const cached = await getCachedOrgStatus(sessionToken);
  if (cached) return cached;
  const checkUrl = new URL("/api/auth/check-org-status", request.url);
  const checkRes = await fetch(checkUrl, {
    headers: { cookie: `sessionToken=${sessionToken}` },
  });
  const data = await checkRes.json().catch(() => ({}));
  const status: OrgStatus = checkRes.ok
    ? { ok: true, plan: data.plan, status: data.status, superAdmin: data.superAdmin }
    : { ok: false, error: data?.error ?? "Erro desconhecido" };
  await setCachedOrgStatus(sessionToken, status);
  return status;
}

function isBlockedStatus(status: OrgStatus | null): status is OrgStatus & { error: string } {
  if (!status || status.ok) return false;
  const error = status.error ?? "";
  return (
    error.includes("Trial expirado") ||
    error.includes("suspensa") ||
    error.includes("cancelada")
  );
}

function getPathScope(pathname: string): string {
  let slashCount = 0;
  for (let i = 0; i < pathname.length; i++) {
    if (pathname[i] === "/") {
      slashCount++;
      if (slashCount === 4) {
        return pathname.slice(0, i);
      }
    }
  }
  return pathname;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Ignora arquivos estáticos
  if (STATIC_EXTENSIONS.some((ext) => pathname.endsWith(ext))) {
    return NextResponse.next();
  }

  // Geo-block cirúrgico: o produto é BR-only. Gateways de segurança de email
  // (SafeLinks, Proofpoint, Mimecast) pré-renderizam os links dos emails a
  // partir de datacenters fora do Brasil, gerando sessões e eventos de funil
  // falsos. Bloquear essas rotas impede que scanners cheguem à página e ao
  // tracking. x-vercel-ip-country só existe atrás da Vercel — em dev não bloqueia.
  // Rotas de conversão bloqueadas fora do BR. NÃO incluir: /api/email/*
  // (webhook Resend e List-Unsubscribe-Post do Gmail vêm de fora do BR e
  // /api/email/hp é o detector de scanner — precisa ficar acessível).
  const GEO_BLOCKED_PATHS = [
    "/convite",
    "/signup",
    "/landing",
    "/landpage",
    "/homologacao",
    "/api/funnel/track",
    "/api/auth/signup-token",
  ];
  const reqCountry = request.headers.get("cf-ipcountry") ?? request.headers.get("x-vercel-ip-country");
  if (
    reqCountry &&
    reqCountry !== "BR" &&
    GEO_BLOCKED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return new NextResponse(
      JSON.stringify({ error: "Not available in your region" }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }

  // Verifica se é rota pública (caminho exato ou prefixo)
  const isPublicPath = PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  ) || PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  // Rate limiting (exceto para arquivos estáticos)
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
             request.headers.get("x-real-ip") ?? "unknown";
  const pathScope = getPathScope(pathname);

  const isCronRoute = pathname.startsWith("/api/cron");
  const isAuthRoute = pathname.startsWith("/api/auth");
  const isWriteMethod = WRITE_METHODS.has(request.method);

  const rlConfig = isAuthRoute
    ? RATE_LIMITS.AUTH
    : isWriteMethod
    ? RATE_LIMITS.WRITE
    : RATE_LIMITS.READ;

  // Para rotas autenticadas, usa o sessionToken (hash) como chave de rate limit
  // em vez de IP — assim cada usuário tem seu próprio bucket, evitando que
  // usuários atrás do mesmo NAT compartilhem o mesmo limite.
  const sessionTokenForRl = request.cookies.get("sessionToken")?.value;
  const rlKey = isCronRoute
    ? `cron:${pathScope}`
    : (!isPublicPath && sessionTokenForRl)
    ? `user:${sessionTokenForRl.slice(0, 16)}:${pathScope}`
    : `${ip}:${pathScope}`;
  const rl = await rateLimit(rlKey, rlConfig.limit, rlConfig.windowMs);

  if (!rl.ok) {
    return new NextResponse(
      JSON.stringify({ error: "Muitas requisições. Tente novamente em instantes." }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "X-RateLimit-Limit": String(rl.limit),
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(Math.ceil(rl.resetAt / 1000)),
          "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)),
        },
      }
    );
  }

  // Se for rota pública, permite passar (mas já com rate limit aplicado)
  if (isPublicPath) {
    // Exceção: usuário LOGADO e suspenso que cai no /convite (link antigo de
    // email) está tentando voltar — a landing de cadastro não serve pra quem
    // já tem conta. Leva direto ao paywall, como qualquer outra rota interna.
    if (pathname.startsWith("/convite")) {
      const st = request.cookies.get("sessionToken")?.value;
      if (st) {
        try {
          const orgStatus = await resolveOrgStatus(request, st);
          if (isBlockedStatus(orgStatus)) {
            const planUrl = new URL("/config/plan", request.url);
            planUrl.searchParams.set("expired", "true");
            return NextResponse.redirect(planUrl);
          }
        } catch {
          // Em caso de erro, deixa passar (fallback seguro)
        }
      }
    }
    // Webhooks públicos ainda precisam de proteção CSRF via Origin.
    // Exceção: webhooks do MP/Resend validam assinatura própria; crons validam CRON_SECRET.
    return NextResponse.next();
  }

  // CSRF: valida Origin em requisições mutáveis (POST/PUT/PATCH/DELETE).
  // Não aplica a rotas públicas (webhooks/crons têm validação própria de assinatura/secret).
  if (isWriteMethod && !isOriginAllowed(request)) {
    return NextResponse.json(
      { error: "Origem não permitida" },
      { status: 403 }
    );
  }

  // Verifica o cookie de sessão
  const sessionToken = request.cookies.get("sessionToken")?.value;
  if (!sessionToken) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Adiciona header de sessão para APIs
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-session-token", sessionToken);

  try {
    const orgStatus = await resolveOrgStatus(request, sessionToken);

    // Telemetria continua autenticada e com checagem de Origin (não é
    // rota pública), mas é isenta do gate de status: sem isso os eventos
    // de checkout/pagamento do usuário suspenso — justamente quem está
    // tentando reativar — eram descartados com 403.
    const statusExempt = pathname === "/api/funnel/activity";
    // Trial expirado ou org suspensa/cancelada → redireciona para planos
    if (!statusExempt && isBlockedStatus(orgStatus)) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ error: orgStatus.error }, { status: 403 });
      }
      // /checkout (Pix/Brick) fica acessível para org suspensa — bloquear
      // o suspenso do checkout é bloquear a própria reativação.
      if (!pathname.startsWith("/checkout")) {
        const planUrl = new URL("/config/plan", request.url);
        planUrl.searchParams.set("expired", "true");
        return NextResponse.redirect(planUrl);
      }
    }
  } catch {
    // Em caso de erro, deixa passar (fallback seguro)
  }

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    // Aplica a todas as rotas exceto arquivos estáticos do Next.js
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";

type CheckResult = {
  name: string;
  status: "ok" | "warn" | "error";
  latencyMs?: number;
  detail: string;
  extra?: Record<string, unknown>;
};

// ── Checks individuais ──────────────────────────────────────────────────────

async function checkDatabase(): Promise<CheckResult> {
  const t0 = Date.now();
  try {
    const result = await (prisma.$queryRaw<{ count: bigint }[]>`SELECT COUNT(*) as count FROM "Organization"`);
    const latencyMs = Date.now() - t0;
    const orgCount = Number(result[0]?.count ?? 0);
    return {
      name: "Banco de dados (Neon/Postgres)",
      status: latencyMs > 2000 ? "warn" : "ok",
      latencyMs,
      detail: latencyMs > 2000
        ? `Consulta lenta (${latencyMs}ms). Verifique a conexão Neon.`
        : `Conexão OK — ${orgCount} organizações`,
      extra: { organizations: orgCount },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "erro desconhecido";
    return {
      name: "Banco de dados (Neon/Postgres)",
      status: "error",
      latencyMs: Date.now() - t0,
      detail: `Falha na conexão: ${message}`,
    };
  }
}

async function checkMercadoPago(): Promise<CheckResult> {
  const t0 = Date.now();
  const accessToken = process.env.MP_ACCESS_TOKEN;

  if (!accessToken) {
    return { name: "Mercado Pago (gateway)", status: "error", detail: "MP_ACCESS_TOKEN não configurado" };
  }

  try {
    const res = await fetch("https://api.mercadopago.com/users/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - t0;

    if (!res.ok) {
      return { name: "Mercado Pago (gateway)", status: "error", latencyMs, detail: `HTTP ${res.status}` };
    }

    const isSandbox = accessToken.startsWith("TEST-");
    return {
      name: "Mercado Pago (gateway)",
      status: isSandbox ? "warn" : "ok",
      latencyMs,
      detail: isSandbox ? "Token de TESTE — pagamentos não são reais" : `API respondeu em ${latencyMs}ms`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "timeout";
    return {
      name: "Mercado Pago (gateway)",
      status: "error",
      latencyMs: Date.now() - t0,
      detail: `Erro: ${message}`,
    };
  }
}

async function checkOpenAI(): Promise<CheckResult> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return { name: "OpenAI", status: "error", detail: "OPENAI_API_KEY não configurado" };
  }

  const t0 = Date.now();
  try {
    const res = await fetch("https://api.openai.com/v1/models?limit=1", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - t0;

    if (res.status === 401) {
      return { name: "OpenAI", status: "error", latencyMs, detail: "API key inválida (401 Unauthorized)" };
    }
    if (res.status === 429) {
      return { name: "OpenAI", status: "warn", latencyMs, detail: "Rate limit atingido (429) — key válida mas em cooldown" };
    }
    if (!res.ok) {
      return { name: "OpenAI", status: "warn", latencyMs, detail: `Resposta inesperada: HTTP ${res.status}` };
    }

    return {
      name: "OpenAI",
      status: "ok",
      latencyMs,
      detail: `API key válida — resposta em ${latencyMs}ms`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "erro";
    return {
      name: "OpenAI",
      status: "error",
      latencyMs: Date.now() - t0,
      detail: `Timeout ou falha de rede: ${message}`,
    };
  }
}

async function checkResend(): Promise<CheckResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    return { name: "Resend (e-mail)", status: "error", detail: "RESEND_API_KEY não configurado" };
  }

  const t0 = Date.now();
  try {
    const res = await fetch("https://api.resend.com/domains", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - t0;

    if (res.status === 401) {
      return { name: "Resend (e-mail)", status: "error", latencyMs, detail: "API key inválida" };
    }
    if (!res.ok) {
      return { name: "Resend (e-mail)", status: "warn", latencyMs, detail: `Resposta inesperada: HTTP ${res.status}` };
    }

    const data = await res.json() as { data?: Array<{ name: string; status: string }> };
    const domains = data.data ?? [];
    const verifiedDomains = domains.filter((d) => d.status === "verified");

    return {
      name: "Resend (e-mail)",
      status: verifiedDomains.length === 0 && domains.length > 0 ? "warn" : "ok",
      latencyMs,
      detail: domains.length === 0
        ? "Nenhum domínio cadastrado no Resend"
        : `${verifiedDomains.length}/${domains.length} domínio${domains.length !== 1 ? "s" : ""} verificado${verifiedDomains.length !== 1 ? "s" : ""}`,
      extra: { domains: domains.map((d) => ({ name: d.name, status: d.status })) },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "erro";
    return {
      name: "Resend (e-mail)",
      status: "error",
      latencyMs: Date.now() - t0,
      detail: `Timeout ou falha de rede: ${message}`,
    };
  }
}

async function checkPNCP(): Promise<CheckResult> {
  const t0 = Date.now();
  try {
    const res = await fetch(
      "https://pncp.gov.br/api/pncp/v1/orgaos?pagina=1&tamanhoPagina=1",
      { signal: AbortSignal.timeout(10000) }
    );
    const latencyMs = Date.now() - t0;

    if (!res.ok) {
      return { name: "PNCP API", status: "warn", latencyMs, detail: `Resposta HTTP ${res.status}` };
    }

    return {
      name: "PNCP API",
      status: latencyMs > 5000 ? "warn" : "ok",
      latencyMs,
      detail: latencyMs > 5000
        ? `API respondeu, mas lenta (${latencyMs}ms)`
        : `API pública respondeu em ${latencyMs}ms`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "timeout";
    return {
      name: "PNCP API",
      status: "error",
      latencyMs: Date.now() - t0,
      detail: `Sem resposta: ${message}`,
    };
  }
}

function checkEnvVars(): CheckResult {
  const required: [string, string][] = [
    ["DATABASE_URL", "Banco de dados"],
    ["OPENAI_API_KEY", "OpenAI"],
    ["RESEND_API_KEY", "E-mail (Resend)"],
    ["MP_ACCESS_TOKEN", "Mercado Pago (gateway)"],
    ["NEXT_PUBLIC_MP_PUBLIC_KEY", "Mercado Pago (public key)"],
    ["NEXT_PUBLIC_APP_URL", "URL da aplicação"],
    ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", "Captcha (Turnstile)"],
    ["CRON_SECRET", "Proteção de Crons"],
  ];

  const optional: [string, string][] = [
    ["UPSTASH_REDIS_REST_URL", "Redis (rate limiting distribuído)"],
    ["UPSTASH_REDIS_REST_TOKEN", "Redis Token"],
  ];

  const missing = required.filter(([k]) => !process.env[k]);
  const optionalMissing = optional.filter(([k]) => !process.env[k]);

  return {
    name: "Variáveis de ambiente",
    status: missing.length > 0 ? "error" : optionalMissing.length > 0 ? "warn" : "ok",
    detail: missing.length > 0
      ? `Variáveis obrigatórias faltando: ${missing.map(([, l]) => l).join(", ")}`
      : optionalMissing.length > 0
        ? `Opcionais não configuradas: ${optionalMissing.map(([, l]) => l).join(", ")}`
        : "Todas as variáveis obrigatórias configuradas",
    extra: {
      missing: missing.map(([k, l]) => ({ key: k, label: l })),
      optionalMissing: optionalMissing.map(([k, l]) => ({ key: k, label: l })),
    },
  };
}

async function checkCronActivity(): Promise<CheckResult> {
  const t0 = Date.now();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const since48h = new Date(Date.now() - 48 * 60 * 60 * 1000);

  try {
    const [pncpNotifs, pcaMatches, radarOrgao, contratos, auditLogs] = await Promise.all([
      // pncp-scan / pncp-sync → cria PncpNotification
      prisma.pncpNotification.count({ where: { createdAt: { gte: since24h } } }),
      // pca-scan → cria/atualiza PcaMatch
      prisma.pcaMatch.count({ where: { createdAt: { gte: since48h } } }).catch(() => 0),
      // radar → cria/atualiza RadarOrgao
      prisma.radarOrgao.count({ where: { updatedAt: { gte: since48h } } }).catch(() => 0),
      // populate-contract-cache → cria PncpContratoCache
      prisma.pncpContratoCache.count({ where: { createdAt: { gte: since48h } } }).catch(() => 0),
      // qualquer cron que gera audit log
      prisma.auditLog.count({ where: { createdAt: { gte: since24h } } }).catch(() => 0),
    ]);

    const cronSigns = [
      { name: "pncp-scan/sync (notificações 24h)", count: pncpNotifs, warn: 0 },
      { name: "pca-scan (matches 48h)", count: pcaMatches, warn: 0 },
      { name: "radar-orgao (registros 48h)", count: radarOrgao, warn: 0 },
      { name: "contract-cache (contratos 48h)", count: contratos, warn: 0 },
    ];

    const inactive = cronSigns.filter((c) => c.count === 0);
    const latencyMs = Date.now() - t0;

    return {
      name: "Atividade dos Crons (últimas 24-48h)",
      status: inactive.length >= 3 ? "warn" : "ok",
      latencyMs,
      detail: inactive.length === 0
        ? `Todos os crons com atividade recente`
        : `Sem atividade recente: ${inactive.map((c) => c.name).join(", ")}`,
      extra: {
        pncpNotificacoes24h: pncpNotifs,
        pcaMatches48h: pcaMatches,
        radarOrgao48h: radarOrgao,
        contratosCache48h: contratos,
        auditLogs24h: auditLogs,
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "erro";
    return {
      name: "Atividade dos Crons",
      status: "warn",
      latencyMs: Date.now() - t0,
      detail: `Não foi possível verificar: ${message}`,
    };
  }
}

// ── Handler ────────────────────────────────────────────────────────────────

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const startedAt = new Date().toISOString();

  // Executa checks em paralelo (exceto os que compartilham recursos)
  const [db, mpCheck, openai, resend, pncp, cronActivity] = await Promise.all([
    checkDatabase(),
    checkMercadoPago(),
    checkOpenAI(),
    checkResend(),
    checkPNCP(),
    checkCronActivity(),
  ]);

  const envCheck = checkEnvVars();

  const checks: CheckResult[] = [db, mpCheck, openai, resend, pncp, envCheck, cronActivity];

  const overall =
    checks.some((c) => c.status === "error") ? "error" :
    checks.some((c) => c.status === "warn") ? "warn" : "ok";

  return NextResponse.json({ overall, checkedAt: startedAt, checks });
}

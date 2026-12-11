import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { logger } from "./logger";

const globalForPrisma = global as unknown as { prisma?: PrismaClient };

/**
 * Transporte alternativo via WebSocket (porta 443) do driver serverless
 * do Neon. Ativado por PRISMA_TRANSPORT=neon — usado por scripts locais
 * quando a rede local quebra IPv6/5432. Em produção (Vercel) a flag não
 * existe e o Prisma segue no TCP/pooler atual.
 */
function buildTransportOptions(): Record<string, unknown> {
  if (process.env.PRISMA_TRANSPORT !== "neon") {
    return { datasourceUrl: buildDatasourceUrl() };
  }
  return { adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) };
}

/**
 * Adiciona parâmetros de connection pool à DATABASE_URL se ainda não presentes.
 *
 * - connection_limit=2: cada instância Vercel usa no máximo 2 conexões Postgres.
 *   O Neon Pooler (já ativo no hostname -pooler.) gerencia o pool real.
 * - pool_timeout=20: espera até 20s por uma conexão livre antes de falhar.
 *
 * NOTA: NÃO adicionamos pgbouncer=true porque o Neon Pooler já faz pooling
 * a nível de rede, e o pgbouncer=true no Prisma desativa prepared statements,
 * o que degrada a performance das queries.
 */
function buildDatasourceUrl(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.has("connection_limit")) {
      parsed.searchParams.set("connection_limit", "2");
    }
    if (!parsed.searchParams.has("pool_timeout")) {
      parsed.searchParams.set("pool_timeout", "20");
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

// Log de queries lentas apenas em desenvolvimento (emit: "event" adiciona
// overhead significativo em produção — captura TODAS as queries)
const isDev = process.env.NODE_ENV === "development";

const usingAdapter = process.env.PRISMA_TRANSPORT === "neon";

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    // Com driver adapter (neon ws) não há eventos "query" do engine —
    // o log de queries lentas fica desligado nesse modo.
    log: isDev && !usingAdapter
      ? [
          { level: "error", emit: "stdout" },
          { level: "query", emit: "event" },
        ]
      : [{ level: "error", emit: "stdout" }],
    ...buildTransportOptions(),
  });

export { PrismaClient };

globalForPrisma.prisma = prisma;

// ── Log de queries lentas (> 100ms) — apenas em dev ──────────────────────────
if (isDev && !usingAdapter && !(globalForPrisma as any).__slowQueryLoggerAttached) {
  type QueryEvent = { query: string; duration: number; params: string };
  const _p = prisma as unknown as {
    $on: (event: "query", cb: (e: QueryEvent) => void) => void;
  };
  _p.$on("query", (e) => {
    if (e.duration > 100) {
      console.warn(`[slow-query] ${e.duration}ms | ${e.query.slice(0, 120)}`);
    }
  });
  (globalForPrisma as any).__slowQueryLoggerAttached = true;
}

// ── Graceful shutdown ──────────────────────────────────────────────────────────
// Garante que o pool de conexões do Prisma é liberado antes do processo encerrar.
// Essencial em produção para evitar conexões orfãs no PostgreSQL.
if (process.env.NODE_ENV === "production") {
  const shutdown = async (signal: string) => {
    logger.info({ signal }, "[db] encerrando conexões do Prisma...");
    await prisma.$disconnect();
    process.exit(0);
  };

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

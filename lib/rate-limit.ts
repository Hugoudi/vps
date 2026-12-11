/**
 * Rate limiter com sliding window.
 *
 * Modo automático:
 *  - Se UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN estiverem definidos,
 *    usa Redis (distribuído — funciona com múltiplas instâncias).
 *  - Caso contrário, usa in-memory (single instance / desenvolvimento).
 *
 * Para ativar Redis: defina as variáveis no .env ou nas secrets do deploy.
 * Provedor recomendado: https://upstash.com (free tier disponível)
 */

import { Redis } from "@upstash/redis";

export interface RateLimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
}

/** Limites por tipo de operação */
export const RATE_LIMITS = {
  /** Rotas de autenticação (login, signup) — mais restritivas */
  AUTH: { limit: 10, windowMs: 60_000 },
  /** Mutations em geral (POST/PUT/PATCH/DELETE) */
  WRITE: { limit: 60, windowMs: 60_000 },
  /** Leituras (GET) */
  READ: { limit: 200, windowMs: 60_000 },
} as const;

// ── Redis (distribuído) ──────────────────────────────────────────────────────

let redis: Redis | null = null;

if (
  process.env.UPSTASH_REDIS_REST_URL &&
  process.env.UPSTASH_REDIS_REST_TOKEN
) {
  redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

async function rateLimitRedis(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const resetAt = now + windowMs;
  const pipeline = redis!.pipeline();
  pipeline.incr(key);
  pipeline.pexpire(key, windowMs);
  const [count] = (await pipeline.exec()) as [number, number];
  const remaining = Math.max(0, limit - count);
  return { ok: count <= limit, limit, remaining, resetAt };
}

// ── In-memory fallback ───────────────────────────────────────────────────────

interface RateEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateEntry>();
const MAX_IN_MEMORY_KEYS = 10_000;

function cleanupExpiredEntries(now = Date.now()): void {
  for (const [key, entry] of store) {
    if (now > entry.resetAt) store.delete(key);
  }
}

function trimStoreIfNeeded(now: number): void {
  if (store.size < MAX_IN_MEMORY_KEYS) return;
  cleanupExpiredEntries(now);
  if (store.size < MAX_IN_MEMORY_KEYS) return;

  // Evita crescimento sem limite em ambientes sem Redis.
  const overflow = store.size - MAX_IN_MEMORY_KEYS + 1;
  let removed = 0;
  for (const key of store.keys()) {
    store.delete(key);
    removed++;
    if (removed >= overflow) break;
  }
}

if (typeof setInterval !== "undefined") {
  const cleanupTimer = setInterval(() => {
    if (store.size === 0) return;
    cleanupExpiredEntries();
  }, 5 * 60 * 1000);

  if (typeof cleanupTimer.unref === "function") {
    cleanupTimer.unref();
  }
}

function rateLimitInMemory(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  trimStoreIfNeeded(now);
  const entry = store.get(key);

  if (!entry || now > entry.resetAt) {
    const resetAt = now + windowMs;
    store.set(key, { count: 1, resetAt });
    return { ok: true, limit, remaining: limit - 1, resetAt };
  }

  entry.count++;
  const remaining = Math.max(0, limit - entry.count);
  return { ok: entry.count <= limit, limit, remaining, resetAt: entry.resetAt };
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * @param key      Identificador único (ex: IP:rota)
 * @param limit    Máximo de requisições por janela
 * @param windowMs Tamanho da janela em ms
 *
 * Usa Redis automaticamente se UPSTASH_REDIS_REST_URL estiver configurado.
 * Retorna Promise para suportar ambos os modos sem alterar o call-site.
 */
export async function rateLimit(
  key: string,
  limit = 120,
  windowMs = 60_000
): Promise<RateLimitResult> {
  if (redis) {
    try {
      return await rateLimitRedis(key, limit, windowMs);
    } catch {
      // Redis indisponível: degrada graciosamente para in-memory
    }
  }
  // Em produção sem Redis, degrada para in-memory (melhor que quebrar a aplicação)
  return rateLimitInMemory(key, limit, windowMs);
}

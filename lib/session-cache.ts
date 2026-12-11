/**
 * Cache de sessão/org via Redis (Upstash).
 *
 * Elimina a chamada HTTP interna que o middleware fazia a /api/auth/check-org-status
 * em cada requisição autenticada, reduzindo queries ao banco em ~50% e cortando
 * a latência de cada request em ~20-80ms.
 *
 * TTL de 300s: mudanças de status (suspend, cancel, trial expirado) propagam
 * em até 5 minutos — aceitável para um sistema de cobrança.
 * Aumenta para 5 min para reduzir ~80% das chamadas ao check-org-status.
 *
 * Fallback: se Redis não estiver configurado, retorna null (cache miss).
 * O middleware cai no caminho lento (fetch HTTP) normalmente.
 */

import { Redis } from "@upstash/redis";

let redis: Redis | null = null;

if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

/** TTL do cache de status de org (em segundos) */
const ORG_STATUS_TTL = 300;

export interface CachedOrgStatus {
  ok: boolean;
  error?: string;
  plan?: string;
  status?: string;
  superAdmin?: boolean;
}

// ── Leitura ───────────────────────────────────────────────────────────────────

export async function getCachedOrgStatus(
  sessionToken: string,
): Promise<CachedOrgStatus | null> {
  if (!redis) return null;
  try {
    return await redis.get<CachedOrgStatus>(`sess:org:${sessionToken}`);
  } catch {
    return null;
  }
}

// ── Escrita ───────────────────────────────────────────────────────────────────

export async function setCachedOrgStatus(
  sessionToken: string,
  data: CachedOrgStatus,
): Promise<void> {
  if (!redis) return;
  try {
    await redis.set(`sess:org:${sessionToken}`, data, { ex: ORG_STATUS_TTL });
  } catch {
    // cache é best-effort: falha silenciosa
  }
}

// ── Invalidação ───────────────────────────────────────────────────────────────

/**
 * Invalida o cache de sessão imediatamente.
 * Chamar no logout, suspend ou cancel de uma organização.
 */
export async function invalidateSessionCache(sessionToken: string): Promise<void> {
  if (!redis) return;
  try {
    await redis.del(`sess:org:${sessionToken}`);
  } catch {
    // silently fail
  }
}


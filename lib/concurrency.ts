/**
 * Limitador de concorrência distribuído via Redis (Upstash).
 *
 * Garante que operações pesadas (parse de PDF com IA, scraping Playwright)
 * não sobrecarreguem o sistema quando há muitos usuários simultâneos.
 *
 * Uso padrão:
 *   const slot = await acquireSlot("ai-parse", 10);
 *   if (!slot.ok) return NextResponse.json({ error: "Sistema ocupado. Tente em instantes." }, { status: 429 });
 *   try {
 *     // ... lógica pesada ...
 *   } finally {
 *     await releaseSlot("ai-parse");
 *   }
 *
 * Slots disponíveis (configurados por domínio):
 *   "ai-parse"   → máx 10 jobs de IA simultâneos (parse de PDF)
 *   "ai-summary" → máx 10 jobs de IA simultâneos (resumo de edital)
 *   "scraping"   → máx 3 browsers Playwright simultâneos
 *
 * Fallback: se Redis não estiver configurado, permite tudo (modo dev).
 * TTL de segurança: 10 min — evita slots presos caso o processo trave.
 */

import { Redis } from "@upstash/redis";

let redis: Redis | null = null;

if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

const KEY_PREFIX = "concurrency:";
/** TTL de segurança: libera o slot automaticamente se releaseSlot não for chamado */
const SLOT_TTL = 600; // 10 minutos

export interface SlotResult {
  ok: boolean;
  current: number;
  max: number;
}

/**
 * Tenta reservar um slot de concorrência para a operação `key`.
 * Retorna `{ ok: true }` se o slot foi reservado, `{ ok: false }` se o limite foi atingido.
 */
export async function acquireSlot(key: string, max: number): Promise<SlotResult> {
  const rKey = `${KEY_PREFIX}${key}`;

  if (!redis) {
    return { ok: true, current: 0, max };
  }

  try {
    const current = await redis.incr(rKey);

    // Garante TTL de segurança na primeira criação da chave
    if (current === 1) {
      await redis.expire(rKey, SLOT_TTL);
    }

    if (current > max) {
      await redis.decr(rKey);
      return { ok: false, current: current - 1, max };
    }

    return { ok: true, current, max };
  } catch {
    // Redis indisponível → fail-open (permite a operação)
    return { ok: true, current: 0, max };
  }
}

/**
 * Libera um slot de concorrência reservado por `acquireSlot`.
 * SEMPRE chamar no bloco `finally {}`.
 */
export async function releaseSlot(key: string): Promise<void> {
  if (!redis) return;
  const rKey = `${KEY_PREFIX}${key}`;
  try {
    const val = await redis.decr(rKey);
    if (val < 0) await redis.set(rKey, 0, { ex: SLOT_TTL });
  } catch {
    // silently fail
  }
}

/**
 * Retorna quantos slots da operação `key` estão em uso agora.
 */
export async function getSlotCount(key: string): Promise<number> {
  if (!redis) return 0;
  try {
    const val = await redis.get<number>(`${KEY_PREFIX}${key}`);
    return Math.max(0, val ?? 0);
  } catch {
    return 0;
  }
}

/**
 * Cache para resultados de busca no PNCP.
 *
 * Evita chamadas repetidas à API pública do PNCP para o mesmo produto/UF/ano,
 * que demoram 10-55s por requisição e consomem rate limit externo.
 *
 * TTL padrão: 2h — preços homologados raramente mudam no mesmo dia.
 * Fallback: sem Redis configurado, retorna null (cache miss) e continua normalmente.
 */

import { Redis } from "@upstash/redis";

let redis: Redis | null = null;

if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

const KEY_PREFIX = "pncp:";
const DEFAULT_TTL_SECONDS = 2 * 60 * 60; // 2 horas

/**
 * Recupera um resultado cacheado do PNCP.
 * Retorna null se não houver cache ou Redis indisponível.
 */
export async function getPncpCache<T>(key: string): Promise<T | null> {
  if (!redis) return null;
  try {
    return await redis.get<T>(`${KEY_PREFIX}${key}`);
  } catch {
    return null;
  }
}

/**
 * Armazena um resultado no cache do PNCP.
 * @param key    Chave única para o resultado (ex: "by-region:notebook:SP:2025")
 * @param value  Objeto a ser armazenado
 * @param ttl    TTL em segundos (padrão: 2h)
 */
export async function setPncpCache<T>(
  key: string,
  value: T,
  ttl = DEFAULT_TTL_SECONDS,
): Promise<void> {
  if (!redis) return;
  try {
    await redis.set(`${KEY_PREFIX}${key}`, value, { ex: ttl });
  } catch {
    // cache é best-effort
  }
}

/**
 * Invalida uma entrada específica do cache.
 */
export async function invalidatePncpCache(key: string): Promise<void> {
  if (!redis) return;
  try {
    await redis.del(`${KEY_PREFIX}${key}`);
  } catch {
    // silently fail
  }
}

/**
 * Gera chave de cache normalizada para busca por região.
 */
export function byRegionCacheKey(produto: string, uf: string, ano: string): string {
  const norm = produto.trim().toLowerCase().replace(/\s+/g, "_");
  return `by-region:${norm}:${uf || "all"}:${ano || "all"}`;
}

/**
 * Gera chave de cache normalizada para benchmark.
 */
export function benchmarkCacheKey(termo: string, uf: string, dataInicio: string, dataFim: string): string {
  const norm = termo.trim().toLowerCase().replace(/\s+/g, "_");
  return `benchmark:${norm}:${uf || "all"}:${dataInicio}:${dataFim}`;
}

/**
 * Gera chave de cache para raio-x de CNPJ (TTL mais longo — dados estáveis).
 */
export function raioXCacheKey(cnpj: string): string {
  return `raio-x:${cnpj}`;
}

/**
 * Gera chave de cache para busca por CNPJ de fornecedor.
 */
export function byCnpjCacheKey(cnpj: string): string {
  return `by-cnpj:${cnpj}`;
}

/**
 * Gera chave de cache para vencedores de licitações.
 */
export function winnersCacheKey(termo: string, uf: string, dataInicio: string, dataFim: string): string {
  const norm = termo.trim().toLowerCase().replace(/\s+/g, "_");
  return `winners:${norm}:${uf || "all"}:${dataInicio}:${dataFim}`;
}

/**
 * Gera chave de cache para radar de órgãos (muda raramente dentro do dia).
 */
export function radarOrgaoCacheKey(): string {
  const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  return `radar-orgao:${date}`;
}

/**
 * Gera chave de cache para licitações fracassadas/desertas.
 */
export function fracassadasCacheKey(uf: string, termo: string, dias: string): string {
  const norm = termo.trim().toLowerCase().replace(/\s+/g, "_");
  return `fracassadas:${uf || "all"}:${norm || "all"}:${dias}`;
}

/**
 * Gera chave de cache para top nichos por região.
 */
export function topNichosCacheKey(ano: string, limit: string, q: string): string {
  const norm = q.trim().toLowerCase().replace(/\s+/g, "_");
  return `top-nichos:${ano}:${limit}:${norm || "all"}`;
}

/** TTL estendido (6h) para dados muito estáveis como raio-x e by-cnpj */
export const CACHE_TTL_6H = 6 * 60 * 60;
/** TTL padrão 2h */
export const CACHE_TTL_2H = 2 * 60 * 60;
/** TTL curto 30min — para dados que podem mudar mais rápido (radar, fracassadas) */
export const CACHE_TTL_30M = 30 * 60;

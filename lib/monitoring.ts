/**
 * Monitoramento centralizado de erros.
 *
 * Usa o logger Pino para logar erros e avisos.
 *
 * Uso:
 *   import { captureError, captureWarning } from "@/lib/monitoring";
 *   captureError(err, { cnpj, rota: "/api/competitors/raio-x" });
 */

import { logger } from "./logger";

type Context = Record<string, unknown>;

/**
 * Captura um erro crítico: loga localmente.
 * Use para falhas que precisam de alerta imediato (integrações externas, pagamentos, auth).
 */
export function captureError(err: unknown, context?: Context): void {
  const message = err instanceof Error ? err.message : String(err);
  logger.error({ err, ...context }, message);
}

/**
 * Captura um aviso não-crítico: loga.
 * Use para degradações silenciosas (cache miss, fallback ativado, rate limit quase atingido).
 */
export function captureWarning(message: string, context?: Context): void {
  logger.warn({ ...context }, message);
}

/**
 * Registra um evento de negócio importante para rastreamento.
 */
export function captureEvent(name: string, data?: Context): void {
  logger.info({ event: name, ...data }, `[event] ${name}`);
}

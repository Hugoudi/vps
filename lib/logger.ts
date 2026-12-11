/**
 * Logger estruturado baseado em Pino.
 *
 * Em desenvolvimento: saída formatada (human-readable via pino-pretty).
 * Em produção:        saída JSON linha-a-linha, compatível com
 *                     Datadog, Papertrail, CloudWatch, Loki, etc.
 *
 * Uso:
 *   import { logger } from "@/lib/logger";
 *   logger.info({ userId, action }, "Usuário autenticado");
 *   logger.error({ err, importJobId }, "Falha no parse do edital");
 */

import pino from "pino";

const isDev = process.env.NODE_ENV !== "production";

// pino.transport e pino-pretty são Node.js only — não funcionam no browser.
// No lado do cliente retornamos um logger no-op para evitar erros de runtime.
const noop = () => {};
const noopLogger = {
  trace: noop, debug: noop, info: noop,
  warn: noop, error: noop, fatal: noop,
  child: () => noopLogger,
} as unknown as pino.Logger;

const isBrowser = typeof window !== "undefined";

export const logger: pino.Logger = isBrowser
  ? noopLogger
  : pino(
      {
        level: process.env.LOG_LEVEL ?? (isDev ? "debug" : "info"),
        base: { service: "licitaagora" },
        timestamp: pino.stdTimeFunctions.isoTime,
        formatters: {
          level(label) {
            return { level: label };
          },
        },
        redact: {
          // Nunca logar campos sensíveis
          paths: ["password", "token", "authorization", "cookie", "*.password", "*.token"],
          censor: "[REDACTED]",
        },
      },
      isDev
        ? pino.transport({
            target: "pino-pretty",
            options: { colorize: true, translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname,service" },
          })
        : undefined
    );

/** Logger com contexto de requisição (injete em cada route handler) */
export function requestLogger(meta: { method: string; path: string; ip?: string; userId?: string }) {
  return logger.child(meta);
}

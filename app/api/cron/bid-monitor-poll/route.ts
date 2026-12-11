/**
 * POST /api/cron/bid-monitor-poll
 *
 * Cron principal do sistema de monitoramento de sessões de pregão.
 *
 * ─── Arquitetura para escala ──────────────────────────────────────────────────
 *
 *  1. DEDUPLICAÇÃO DE URL
 *     Múltiplos monitores (de organizações diferentes) podem apontar para a
 *     mesma sessão pública. Fazemos 1 único fetch e distribuímos o resultado
 *     para todos os monitores que apontam para aquela URL.
 *
 *  2. LOTES COM CONCORRÊNCIA LIMITADA
 *     Processa URLs em lotes de `maxBatchSize` (padrão: 20) com
 *     `maxConcurrency` (padrão: 5) fetches paralelos.
 *     → 20 × 300ms / 5 workers = ~1.2s por lote → seguro em serverless.
 *
 *  3. RATE LIMIT POR DOMÍNIO (implementado em lib/bid-monitor.ts)
 *     Máximo 2 req/s por portal para não ser bloqueado.
 *
 *  4. MONITOR DE CAPACIDADE
 *     Após cada rodada, salva métricas em MonitorCapacityLog e dispara
 *     alertas ao superadmin quando ultrapassar thresholds configurados.
 *
 *  5. SEM ARMAZENAR HTML
 *     Guarda apenas hash SHA-256 e as mensagens extraídas (JSON),
 *     nunca o HTML bruto — economiza storage e memória.
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { Redis } from "@upstash/redis";
import { fetchSession, diffMessages, detectKeywords, calcCapacity } from "@/lib/bid-monitor";
import { sendBidMonitorKeywordAlert, sendCapacityAlert } from "@/lib/email";
import { sendPushToOrg } from "@/lib/push";
import { createHash } from "crypto";
import { logger } from "@/lib/logger";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";

// ─── Distributed Lock (Redis) ─────────────────────────────────────────────────
// Garante que apenas 1 instância do cron processa de cada vez.
// Sem isso, 2 invocações sobrepostas enviam emails duplicados.

const LOCK_KEY = "bid-monitor-poll:lock";
const LOCK_TTL = 55; // segundos — expira antes do próximo cron (60s)

let redisClient: Redis | null = null;
if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  redisClient = new Redis({
    url:   process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  });
}

async function acquireLock(): Promise<boolean> {
  if (!redisClient) return true; // sem Redis → assume lock (desenvolvimento local)
  // SET NX EX: só cria se não existir, expira em LOCK_TTL segundos
  const result = await redisClient.set(LOCK_KEY, "1", { nx: true, ex: LOCK_TTL });
  return result === "OK";
}

async function releaseLock(): Promise<void> {
  if (!redisClient) return;
  await redisClient.del(LOCK_KEY).catch(() => {});
}

// ─── Configuração padrão (override por MonitorCapacityConfig) ─────────────────
const DEFAULT_BATCH_SIZE   = 20;
const DEFAULT_CONCURRENCY  = 5;
const WARN_THRESHOLD       = 500;
const CRITICAL_THRESHOLD   = 1000;

// ─── Helpers ──────────────────────────────────────────────────────────────────
type ParsedMessage = {
  sender: string;
  text: string;
  timestamp: string;
};

function isParsedMessage(value: unknown): value is ParsedMessage {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.sender === "string" &&
    typeof v.text === "string" &&
    typeof v.timestamp === "string"
  );
}

function parseStoredMessages(value: unknown): ParsedMessage[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isParsedMessage);
}

/** Executa `items` em lotes com concorrência limitada. */
async function pLimit<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(fn));
    results.push(...batchResults);
  }
  return results;
}

// ─── Handler principal ────────────────────────────────────────────────────────

export async function POST(request: Request) { return GET(request); }
export async function GET(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  const runStart = Date.now();
  const metrics = {
    totalMonitors:  0,
    uniqueUrls:     0,
    processed:      0,
    newEvents:      0,
    alertsSent:     0,
    errorCount:     0,
    responseTimes:  [] as number[],
  };

  try {
    // Tenta adquirir o lock distribuído — se outra instância já está rodando, sai
    const locked = await acquireLock();
    if (!locked) {
      logger.warn("[bid-monitor-poll] outra instância já está rodando, abortando");
      return NextResponse.json({ ok: true, message: "Lock em uso, instância já rodando" });
    }

    // ── 1. Carrega config de capacidade (singleton) ───────────────────────────
    const capacityConfig = await prisma.monitor_capacity_config.findFirst();
    const batchSize      = capacityConfig?.maxBatchSize   ?? DEFAULT_BATCH_SIZE;
    const concurrency    = capacityConfig?.maxConcurrency ?? DEFAULT_CONCURRENCY;
    const warnThr        = capacityConfig?.warnThreshold  ?? WARN_THRESHOLD;
    const criticalThr    = capacityConfig?.criticalThreshold ?? CRITICAL_THRESHOLD;
    const alertEmails    = capacityConfig?.alertEmails    ?? [];

    // ── 2. Busca todos os monitores ativos que estão no prazo de polling ───────
    const now = new Date();

    // Filtra no banco: lastPolledAt IS NULL  ou  lastPolledAt + intervalSeconds <= agora
    // Usa Prisma raw para deixar o PostgreSQL calcular o intervalo — sem carregar tudo na memória.
    const allMonitors = await prisma.$queryRaw<Array<{
      id: string;
      organizationId: string;
      sessionUrl: string;
      platform: string;
      label: string;
      alertKeywords: string[];
      intervalSeconds: number;
      lastPolledAt: Date | null;
      lastHash: string | null;
      lastStatus: string;
      lastMessageAt: Date | null;
    }>>`
      SELECT
        m.id, m."organizationId", m."sessionUrl", m.platform,
        m.label, m."alertKeywords", m."intervalSeconds",
        m."lastPolledAt", m."lastHash", m."lastStatus", m."lastMessageAt"
      FROM "BidMonitor" m
      JOIN "Organization" o ON o.id = m."organizationId"
      WHERE m."isActive" = true
        AND o.status IN ('TRIAL', 'ACTIVE')
        AND (
          m."lastPolledAt" IS NULL
          OR m."lastPolledAt" + (m."intervalSeconds" * INTERVAL '1 second') <= ${now}
        )
      LIMIT 2000
    `;

    metrics.totalMonitors = allMonitors.length;

    // Busca emails dos usuários por organizationId (em lote, sem N+1)
    const orgIds = [...new Set(allMonitors.map((m) => m.organizationId))];
    const orgUsers = orgIds.length
      ? await prisma.user.findMany({
          where: { organizationId: { in: orgIds }, isActive: true },
          select: { organizationId: true, email: true, name: true },
          take: orgIds.length * 5,
        })
      : [];
    const usersByOrg = new Map<string, typeof orgUsers>();
    for (const u of orgUsers) {
      if (!u.organizationId) continue;
      const list = usersByOrg.get(u.organizationId) ?? [];
      list.push(u);
      usersByOrg.set(u.organizationId, list);
    }

    const due = allMonitors; // já filtrado no SQL

    if (due.length === 0) {
      return NextResponse.json({ ok: true, message: "Nenhum monitor para processar", metrics });
    }

    // ── 3. DEDUPLICAÇÃO: agrupa monitores por URL ─────────────────────────────
    const byUrl = new Map<string, typeof due>();
    for (const m of due) {
      const existing = byUrl.get(m.sessionUrl) ?? [];
      existing.push(m);
      byUrl.set(m.sessionUrl, existing);
    }

    const uniqueUrls = [...byUrl.entries()];
    metrics.uniqueUrls  = uniqueUrls.length;

    logger.info("[bid-monitor-poll] iniciando rodada");

    // ── 4. Processa em lotes (batchSize URLs por vez, concurrency paralelas) ──
    const urlBatches: [string, typeof due][][] = [];
    for (let i = 0; i < uniqueUrls.length; i += batchSize) {
      urlBatches.push(uniqueUrls.slice(i, i + batchSize));
    }

    for (const batch of urlBatches) {
      await pLimit(batch, concurrency, async ([url, monitors]) => {
        const platform = monitors[0].platform as string;
        const result   = await fetchSession(url, platform);

        metrics.processed++;
        metrics.responseTimes.push(result.responseMs);

        if (!result.ok || !result.session) {
          metrics.errorCount++;

          // Marca todos os monitores desta URL como OFFLINE
          await prisma.bidMonitor.updateMany({
            where: { id: { in: monitors.map((m) => m.id) } },
            data: { lastPolledAt: now, lastStatus: "OFFLINE" },
          });

          // Salva evento de erro
          await prisma.bidMonitorEvent.createMany({
            data: monitors.map((m) => ({
              monitorId: m.id,
              eventType: "POLL_ERROR" as const,
              messages:  [],
              keywords:  [],
            })),
          });

          return;
        }

        const { session } = result;

        // Para cada monitor que aponta para esta URL:
        for (const monitor of monitors) {
          const hashChanged = session.hash !== monitor.lastHash;

          // Sempre atualiza lastPolledAt e status
          const newStatus = session.isEnded ? "OFFLINE" : "ONLINE";

          await prisma.bidMonitor.update({
            where: { id: monitor.id },
            data: {
              lastPolledAt: now,
              lastStatus:   newStatus,
              lastHash:     session.hash,
              ...(hashChanged ? { lastMessageAt: now } : {}),
            },
          });

          if (!hashChanged) continue; // nada mudou, pula

          // ── Calcula mensagens novas (diff) ─────────────────────────────────
          const previousMessages =
            monitor.lastHash
              ? await prisma.bidMonitorEvent
                  .findFirst({
                    where:   { monitorId: monitor.id },
                    orderBy: { createdAt: "desc" },
                    select:  { messages: true },
                  })
                  .then((e) => parseStoredMessages(e?.messages))
              : [];

          const newMessages = diffMessages(previousMessages, session.messages);
          if (newMessages.length === 0 && !session.isEnded) continue;

          const eventType = session.isEnded
            ? ("SESSION_ENDED" as const)
            : ("NEW_MESSAGES" as const);

          // ── Detecta keywords ───────────────────────────────────────────────
          const triggeredKeywords = detectKeywords(
            newMessages,
            monitor.alertKeywords as string[],
          );

          // ── Salva evento ───────────────────────────────────────────────────
          await prisma.bidMonitorEvent.create({
            data: {
              monitorId: monitor.id,
              eventType: triggeredKeywords.length > 0 ? "KEYWORD_ALERT" : eventType,
              messages:  newMessages as any,
              keywords:  triggeredKeywords,
            },
          });

          // ── Persiste as mensagens novas no chat (visão mobile) ─────────────
          // externalId = mesma chave do diffMessages → dedup consistente.
          if (newMessages.length > 0) {
            await prisma.bidMonitorMessage
              .createMany({
                data: newMessages.slice(0, 200).map((m) => ({
                  monitorId:  monitor.id,
                  externalId: createHash("sha256")
                    .update(`${m.timestamp}|${m.sender}|${m.text.substring(0, 80)}`)
                    .digest("hex")
                    .slice(0, 40),
                  sender: (m.sender ?? "").slice(0, 120),
                  text:   m.text.slice(0, 1000),
                  sentAt: m.timestamp ? new Date(m.timestamp) : null,
                })),
                skipDuplicates: true,
              })
              .catch((e) => logger.warn({ e }, "[bid-monitor-poll] falha ao gravar mensagens"));
          }

          metrics.newEvents++;

          // ── Web Push: toda mensagem nova vira push no celular ──────────────
          if (newMessages.length > 0) {
            const first = newMessages[0];
            const preview = `${first.sender ? first.sender + ": " : ""}${first.text}`.slice(0, 180);
            await sendPushToOrg(monitor.organizationId, {
              title: triggeredKeywords.length > 0 ? `🚨 ${monitor.label}` : `💬 ${monitor.label}`,
              body:  newMessages.length === 1
                ? preview
                : `${newMessages.length} novas mensagens — ${preview}`,
              url:   `/monitor?m=${monitor.id}`,
              tag:   `monitor-${monitor.id}`,
            }).catch((e) => logger.warn({ e }, "[bid-monitor-poll] push falhou"));
          }

          // ── Dispara alertas por email ──────────────────────────────────────
          if (triggeredKeywords.length > 0) {
            const recipients = usersByOrg.get(monitor.organizationId) ?? [];
            for (const user of recipients) {
              try {
                await sendBidMonitorKeywordAlert(user.email, user.name ?? "", {
                  label:    monitor.label,
                  url,
                  keywords: triggeredKeywords,
                  messages: newMessages.slice(0, 5),
                });
                metrics.alertsSent++;
              } catch (e) {
                logger.warn({ e }, "[bid-monitor-poll] erro ao enviar email");
              }
            }
          }
        }
      });
    }

    // ── 5. Calcula métricas de performance ────────────────────────────────────
    const avgMs = metrics.responseTimes.length
      ? Math.round(metrics.responseTimes.reduce((a, b) => a + b, 0) / metrics.responseTimes.length)
      : 0;
    const maxMs = metrics.responseTimes.length ? Math.max(...metrics.responseTimes) : 0;

    // ── 6. Calcula capacidade e verifica thresholds ───────────────────────────
    const { pct, level } = calcCapacity(metrics.totalMonitors, warnThr, criticalThr);

    // Verifica se já enviou alerta recentemente (evita spam — máximo 1 por hora)
    const lastAlert = await prisma.monitorCapacityLog.findFirst({
      where:   { alertDispatched: true },
      orderBy: { createdAt: "desc" },
    });
    const lastAlertAge = lastAlert
      ? (Date.now() - lastAlert.createdAt.getTime()) / 1000 / 60
      : Infinity;

    let alertDispatched = false;
    if (level !== "ok" && lastAlertAge > 60 && alertEmails.length > 0) {
      for (const email of alertEmails) {
        try {
          await sendCapacityAlert(email, {
            level,
            totalMonitors:    metrics.totalMonitors,
            warnThreshold:    warnThr,
            criticalThreshold: criticalThr,
            capacityPct:      pct,
          });
          alertDispatched = true;
        } catch (e) {
          logger.warn({ e }, "[bid-monitor-poll] erro ao enviar alerta de capacidade");
        }
      }
    }

    // ── 7. Persiste log de capacidade ─────────────────────────────────────────
    await prisma.monitorCapacityLog.create({
      data: {
        totalMonitors:   metrics.totalMonitors,
        uniqueUrls:      metrics.uniqueUrls,
        newEvents:       metrics.newEvents,
        alertsSent:      metrics.alertsSent,
        errorCount:      metrics.errorCount,
        avgResponseMs:   avgMs,
        maxResponseMs:   maxMs,
        batchSize,
        capacityPct:     pct,
        alertDispatched,
      },
    });

    const totalMs = Date.now() - runStart;
    logger.info("[bid-monitor-poll] rodada concluída");

    // ── 8. Heartbeat Watchdog ─────────────────────────────────────────────────
    // Pinga URL externa (ex: Cronitor, Better Uptime) para confirmar que o cron rodou.
    // Configurado em /admin/monitor-capacity — desabilitado por padrão.
    if (capacityConfig?.heartbeatEnabled && capacityConfig?.heartbeatUrl) {
      try {
        await fetch(capacityConfig.heartbeatUrl, { method: "GET", signal: AbortSignal.timeout(5_000) });
        logger.info({ url: capacityConfig.heartbeatUrl }, "[bid-monitor-poll] heartbeat enviado");
      } catch (e) {
        // Não bloqueia a resposta — falha no heartbeat é só um warning
        logger.warn({ e }, "[bid-monitor-poll] falha ao enviar heartbeat");
      }
    }

    return NextResponse.json({
      ok: true,
      metrics: {
        totalMonitors:  metrics.totalMonitors,
        uniqueUrls:     metrics.uniqueUrls,
        processed:      metrics.processed,
        newEvents:      metrics.newEvents,
        alertsSent:     metrics.alertsSent,
        errorCount:     metrics.errorCount,
        avgResponseMs:  avgMs,
        maxResponseMs:  maxMs,
        capacityPct:    pct,
        capacityLevel:  level,
        totalRunMs:     totalMs,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("[cron/bid-monitor-poll] erro crítico");
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
  } finally {
    await releaseLock();
  }
}

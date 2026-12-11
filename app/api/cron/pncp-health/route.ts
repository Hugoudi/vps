/**
 * POST /api/cron/pncp-health
 *
 * Cron de monitoramento de disponibilidade do PNCP.
 * Recomendado: executar a cada 5 minutos.
 *
 * Grava o resultado no Redis como lista circular (máx. 288 entradas = 24h a cada 5min).
 * Protegido por CRON_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { Redis } from "@upstash/redis";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";
export const maxDuration = 30;

const REDIS_KEY = "pncp:health:history";
const MAX_ENTRIES = 288; // 24h a cada 5min

export type PncpHealthEntry = {
  ts: string;
  status: "ok" | "warn" | "error";
  latencyMs: number;
  detail: string;
};

async function checkPncp(): Promise<PncpHealthEntry> {
  const t0 = Date.now();
  const ts = new Date().toISOString();

  const endpoints = [
    "https://pncp.gov.br/api/pncp/v1/orgaos?pagina=1&tamanhoPagina=1",
    "https://pncp.gov.br/api/search/?q=licitacao&tipos_documento=edital&ordenacao=-data&pagina=1&tam_pagina=1",
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      const latencyMs = Date.now() - t0;

      if (res.ok) {
        return {
          ts,
          status: latencyMs > 6000 ? "warn" : "ok",
          latencyMs,
          detail: latencyMs > 6000 ? `Lento (${latencyMs}ms)` : `OK (${latencyMs}ms)`,
        };
      }

      return {
        ts,
        status: "warn",
        latencyMs,
        detail: `HTTP ${res.status} em ${url.includes("search") ? "Search" : "API"}`,
      };
    } catch (err: any) {
      // tenta próximo endpoint
    }
  }

  return {
    ts,
    status: "error",
    latencyMs: Date.now() - t0,
    detail: "Sem resposta em ambos os endpoints",
  };
}

export async function POST(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const entry = await checkPncp();

  const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (redisUrl && redisToken) {
    try {
      const redis = new Redis({ url: redisUrl, token: redisToken });
      await redis.lpush(REDIS_KEY, JSON.stringify(entry));
      await redis.ltrim(REDIS_KEY, 0, MAX_ENTRIES - 1);
    } catch {
      // melhor esforço
    }
  }

  return NextResponse.json({ ok: true, entry });
}

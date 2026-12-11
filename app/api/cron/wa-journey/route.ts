/**
 * GET/POST /api/cron/wa-journey
 *
 * Roda 1x/dia (vercel.json, 12h UTC). Para cada org TRIAL cujo usuário
 * principal tem whatsappNumber, garante uma WhatsJourney e enfileira a
 * próxima WhatsJourneyMessage (passo pendente real ou nudge de cobrança).
 *
 * O envio é manual: scripts/wa-jornada-hoje.mjs lista o lote com
 * links wa.me prontos. Aqui só enfileiramos + avisamos via ntfy.
 *
 * Autorizado por Bearer CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { runWaJourneyDaily } from "@/lib/wa-journey";
import { sendWhatsAppText } from "@/lib/whatsapp-notify";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 120;

const NTFY_TOPIC = process.env.WHATSAPP_NTFY_TOPIC ?? "";

export async function GET(req: NextRequest) {
  return run(req);
}
export async function POST(req: NextRequest) {
  return run(req);
}

async function run(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const stats = await runWaJourneyDaily();

  if (stats.mensagens > 0 && NTFY_TOPIC) {
    await sendWhatsAppText(
      "",
      `Jornada WhatsApp: ${stats.mensagens} mensagens prontas (${stats.criadas} jornadas novas). Rode: node scripts/wa-jornada-hoje.mjs`,
    ).catch(() => {});
  }

  logger.info(stats, "wa-journey cron");
  return NextResponse.json({ ok: true, ...stats });
}

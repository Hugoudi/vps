/**
 * GET /api/whatsapp
 *
 * Endpoint público: retorna o número do WhatsApp comercial para as
 * páginas montarem o link wa.me (convite, /blocked, planos, welcome).
 * É um número de contato público por definição — seguro expor.
 * Cache em memória: não bate no banco a cada request.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { WA_NUMBER_KEY } from "@/lib/whatsapp-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { number: string | null; at: number } | null = null;
const TTL_MS = 5 * 60 * 1000;

export async function GET() {
  try {
    if (!cache || Date.now() - cache.at > TTL_MS) {
      const s = await prisma.appSettings.findFirst({
        where: { key: WA_NUMBER_KEY, organizationId: null },
      });
      cache = { number: s?.value ?? null, at: Date.now() };
    }
    return NextResponse.json({ number: cache.number });
  } catch {
    return NextResponse.json({ number: cache?.number ?? null });
  }
}

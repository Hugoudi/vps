/**
 * GET /api/cron/pncp-sync
 *
 * Job diário que sincroniza automaticamente o ciclo PNCP para todas as orgs com CNPJ cadastrado:
 *
 * 1. Homologações novas → cria Bid(HOMOLOGADO) + BidItems + Proposal(HOMOLOGADA) + email
 * 2. ATA/Contrato publicado → atualiza Bid(ATA_PUBLICADA) + cria Ata + AtaItems + email
 * 3. Empenhos novos → vincula à Ata existente + cria Commitment + email
 *
 * A lógica vive em lib/pncp-sync.ts — compartilhada com scripts/pncp-sync-local.ts
 * (execução local sem o limite de 300s da Vercel).
 *
 * Protegido por CRON_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { syncAllOrgs } from "@/lib/pncp-sync";

export const runtime  = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const log = await syncAllOrgs();
  return NextResponse.json({ ok: true, syncedAt: new Date().toISOString(), orgs: log });
}

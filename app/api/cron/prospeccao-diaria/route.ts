/**
 * POST /api/cron/prospeccao-diaria
 *
 * Cron diário (09h00 BRT / 12h00 UTC) que dispara a prospecção por email
 * sem intervenção manual — mesma lógica do endpoint enviar-emails,
 * com limite conservador para proteger reputação e free tier.
 *
 * Autorizado por Bearer CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { isMarketingEmailEnabled } from "@/lib/email-marketing";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  if (!isMarketingEmailEnabled()) {
    return NextResponse.json({ ok: true, disabled: true, msg: "E-mail de marketing desabilitado (EMAIL_MARKETING_ENABLED)" });
  }

  try {
    // Overrides por query (disparo manual autorizado): ?limite=300&provider=brevo
    // ?data=YYYY-MM-DD processa um dia específico (backfill de pendências)
    const q = req.nextUrl.searchParams;
    const limite = Math.min(500, Math.max(1, parseInt(q.get("limite") ?? "100", 10) || 100));
    const provider = q.get("provider");
    const data = /^\d{4}-\d{2}-\d{2}$/.test(q.get("data") ?? "") ? q.get("data")! : undefined;
    // Piso de valor configurável — default histórico R$5k. Crons de régua
    // passam ?valorMinimo=1000 para incluir microempenhos (maioria dos docs).
    const vmQ = parseInt(q.get("valorMinimo") ?? "5000", 10);
    const valorMinimo = Math.max(0, isNaN(vmQ) ? 5000 : vmQ);
    const result = await runProspeccaoEnvio({
      limite,
      ...(provider === "brevo" || provider === "resend" ? { provider } : {}),
      ...(data ? { data } : {}),
      // Zero-bounce opcional (?somenteValidados=1): só envia a quem o celular
      // confirmou via probe SMTP (<30d em EmailValidado). Default off — o celular
      // valida em paralelo e o webhook do Resend suprime bounces retroativamente.
      somenteValidados: q.get("somenteValidados") === "1",
      valorMinimo,
      campanha: "prospeccao_diaria",
      // Empenho primeiro: obrigação de entrega imediata — único convertido
      // real até agora (abriu 48s após envio, cadastrou em 26s).
      // Ata em segundo (monitoramento contínuo), Contrato completa.
      tiposPrioritarios: [
        "Empenho",
        "Ata de Registro de Preços",
        "Contrato (termo inicial)",
        "Carta Contrato",
        "Termo de Adesão",
      ],
    });
    logger.info({ enviados: result.enviados, falhas: result.falhas }, "[prospeccao-diaria] concluído");
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("[prospeccao-diaria] erro fatal");
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
  }
}

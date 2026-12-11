import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

/**
 * GET /api/admin/email-metrics
 *
 * Retorna métricas de emails enviados via prospecção PNCP:
 * - Total enviados
 * - Opens (rastreados via webhook)
 * - Bounces
 * - Descadastros
 * - Por campanha
 *
 * Também consulta a API do Resend para métricas agregadas.
 */
export async function GET() {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  // 1. Métricas do banco local
  const [totalOptOut, optOutBySource] = await Promise.all([
    prisma.emailOptOut.count(),
    prisma.emailOptOut.groupBy({
      by: ["source"],
      _count: { _all: true },
    }),
  ]);

  // 2. Contratos com email enviado
  const totalEnviados = await prisma.pncpContratoCache.count({
    where: { emailProspeccaoEnviadoEm: { not: null } },
  });

  const enviadosPorDia = await prisma.pncpContratoCache.groupBy({
    by: ["emailProspeccaoEnviadoEm"],
    where: { emailProspeccaoEnviadoEm: { not: null } },
    _count: { _all: true },
    orderBy: { emailProspeccaoEnviadoEm: "desc" },
    take: 30,
  });

  // 3. Tenta buscar métricas da API do Resend
  let resendMetrics: any = null;
  const apiKey = process.env.RESEND_API_KEY;
  if (apiKey) {
    try {
      // Resend API: GET https://api.resend.com/emails
      // Lista últimos 100 emails com status
      const res = await fetch("https://api.resend.com/emails?limit=100", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const data = await res.json();
        const emails = data.data || data.emails || [];
        const opened = emails.filter((e: any) => e.opened_at || e.status === "opened").length;
        const delivered = emails.filter((e: any) => e.status === "delivered" || e.delivered_at).length;
        const bounced = emails.filter((e: any) => e.status === "bounced").length;
        const clicked = emails.filter((e: any) => e.clicked_at).length;
        resendMetrics = {
          total: emails.length,
          delivered,
          opened,
          clicked,
          bounced,
          openRate: delivered > 0 ? (opened / delivered * 100).toFixed(1) + "%" : "0%",
          clickRate: delivered > 0 ? (clicked / delivered * 100).toFixed(1) + "%" : "0%",
        };
      }
    } catch (e: any) {
      resendMetrics = { error: "Não foi possível consultar a API do Resend: " + (e?.message ?? "erro") };
    }
  }

  return NextResponse.json({
    local: {
      totalEnviados,
      enviadosPorDia: enviadosPorDia.map((d) => ({
        data: d.emailProspeccaoEnviadoEm?.toISOString().slice(0, 10),
        total: d._count._all,
      })),
      descadastros: {
        total: totalOptOut,
        porMotivo: optOutBySource.map((s) => ({
          motivo: s.source,
          total: s._count._all,
        })),
      },
    },
    resend: resendMetrics,
    dashboardUrl: "https://resend.com/emails",
  });
}

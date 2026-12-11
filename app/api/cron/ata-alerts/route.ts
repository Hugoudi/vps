import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { generateAlerts } from "@/lib/ata";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";

export async function POST(request: Request) { return GET(request); }
export async function GET(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

try {
  const today = new Date();
  // Busca apenas ATAs que podem gerar alertas relevantes:
  // - ATIVAS com dataFim nos próximos 365 dias (vencimento futuro)
  // - VENCIDAS (para marcar status)
  // Evita carregar histórico completo de ATAs antigas
  const oneYearAhead = new Date(today);
  oneYearAhead.setDate(oneYearAhead.getDate() + 365);
  const atas = await prisma.ata.findMany({
    where: {
      OR: [
        { status: "ATIVA", dataFim: { lte: oneYearAhead } },
        { status: "VENCIDA" },
      ],
    },
    select: { id: true, dataFim: true, diasAviso: true, status: true },
    take: 2000,
  });
  let created = 0;

  for (const ata of atas) {
    const alerts = generateAlerts({ dataFim: ata.dataFim, diasAviso: ata.diasAviso, hoje: today });
    for (const alert of alerts) {
      try {
        await prisma.ataAlert.create({
          data: {
            ataId: ata.id,
            type: alert.type === "VENCIMENTO" ? "VENCIMENTO" : "VENCIDA",
            daysRemaining: alert.daysRemaining,
          },
        });
        created += 1;
      } catch (err) {
        // ignore duplicates due to unique constraint
      }
    }

    if (alerts.some((a) => a.type === "VENCIDA") && ata.status !== "VENCIDA") {
      await prisma.ata.update({ where: { id: ata.id }, data: { status: "VENCIDA" } });
    }
  }

  return NextResponse.json({ created });
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[cron/ata-alerts] erro:", err);
  return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
}
}

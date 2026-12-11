import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";

/**
 * POST /api/cron/logout-all
 *
 * Limpa sessões EXPIRADAS (expiresAt < agora). Rodando diariamente, mantém a
 * tabela Session enxuta sem derrubar ninguém.
 *
 * ATENÇÃO — histórico: esta rota rodava `deleteMany({})`, apagando TODAS as
 * sessões todas as noites às 02:00 UTC. Combinado com o signup passwordless
 * do /convite (senha = hash aleatório que o usuário nunca vê), isso trancava
 * o usuário fora da conta no dia seguinte ao cadastro: ele clicava no email
 * de lifecycle, caía no /login e não tinha senha. Diagnóstico de produção em
 * 18/10: 195 logins históricos, 0 sessões vivas, e nenhum usuário jamais
 * acessou o app em dois dias distintos. Era a causa raiz da não-conversão.
 *
 * Force logout (invalidar TODAS as sessões — troca de secret, incidente de
 * segurança) continua disponível, mas só sob demanda explícita:
 *   curl -X POST ".../api/cron/logout-all?all=true" -H "Authorization: Bearer <CRON_SECRET>"
 */
export async function POST(request: Request) { return handle(request, "POST"); }
export async function GET(request: Request) { return handle(request, "GET"); }

async function handle(request: Request, method: "GET" | "POST") {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  const wantsAll = new URL(request.url).searchParams.get("all") === "true";

  // Force logout invalida a sessão de todos os clientes — exige POST e o
  // secret em header. checkCronAuth também aceita ?secret= na query (para
  // agendadores sem headers), e secret em URL vaza em access log: aceitável
  // para uma limpeza idempotente, não para uma ação destrutiva.
  const headerAuthed =
    request.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}` ||
    request.headers.get("x-cron-secret") === process.env.CRON_SECRET;
  const forceAll = wantsAll && method === "POST" && headerAuthed;

  if (wantsAll && !forceAll) {
    return NextResponse.json(
      { error: "Force logout requer POST com o secret em header (Authorization/x-cron-secret)." },
      { status: 400 },
    );
  }

  const result = forceAll
    ? await prisma.session.deleteMany({})
    : await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });

  if (forceAll) {
    logger.warn({ sessionsRemoved: result.count }, "[cron/logout-all] FORCE: todas as sessões invalidadas");
  } else {
    logger.info({ sessionsRemoved: result.count }, "[cron/logout-all] sessões expiradas removidas");
  }

  return NextResponse.json({
    ok: true,
    mode: forceAll ? "force_all" : "expired_only",
    sessionsRemoved: result.count,
    timestamp: new Date().toISOString(),
  });
}

import { NextResponse } from "next/server";

/**
 * Valida autenticação de cron jobs aceitando:
 * 1. Header `Authorization: Bearer <secret>` (padrão Vercel / cron-job.org com headers)
 * 2. Header `x-cron-secret: <secret>` (usado em alguns crons legacy)
 * 3. Query param `?secret=<secret>` (fallback para cron-job.org sem headers e Vercel nativo)
 *
 * Retorna null se autenticado, ou NextResponse com erro.
 */
export function checkCronAuth(req: Request | { headers: Headers; url: string }): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }

  // 1. Header Authorization: Bearer <secret>
  const authHeader = req.headers.get("authorization");
  if (authHeader === `Bearer ${cronSecret}`) {
    return null;
  }

  // 2. Header x-cron-secret: <secret> (legacy)
  const xSecret = req.headers.get("x-cron-secret");
  if (xSecret === cronSecret) {
    return null;
  }

  // 3. Query param ?secret=<secret>
  const url = new URL(req.url);
  const querySecret = url.searchParams.get("secret");
  if (querySecret === cronSecret) {
    return null;
  }

  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

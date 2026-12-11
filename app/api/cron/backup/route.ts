import { NextResponse } from "next/server";
import { saveFullBackupToDisk } from "@/lib/backup-service";
import { checkCronAuth } from "@/lib/cron-auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * POST /api/cron/backup
 * Backup completo diário: dump do Postgres + arquivo da aplicação
 * (inclui uploads/ — PDFs de certidões) + config JSON + manifesto.
 * Chamado pelo crontab da VPS via run-cron.sh.
 */
export async function POST(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  try {
    const result = await saveFullBackupToDisk();
    return NextResponse.json({
      ok: true,
      backupSetName: result.backupSetName,
      backupSetPath: result.backupSetPath,
      databaseMode: result.databaseMode,
      warning: result.warning || null,
    });
  } catch (e) {
    logger.error({ err: e }, "[cron/backup] erro");
    return NextResponse.json({ error: "Falha no backup" }, { status: 500 });
  }
}

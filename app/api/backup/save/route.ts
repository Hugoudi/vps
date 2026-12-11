import { NextResponse } from "next/server";
import { getBackupDirectoryPath, saveFullBackupToDisk } from "@/lib/backup-service";
import { ensureBackupAutoSchedulerStarted } from "@/lib/backup-auto";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST() {
  try {
    const [, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    await ensureBackupAutoSchedulerStarted();
    const result = await saveFullBackupToDisk();

    return NextResponse.json({
      ok: true,
      backupSetName: result.backupSetName,
      backupSetPath: result.backupSetPath,
      databaseFilePath: result.databaseFilePath,
      databaseMode: result.databaseMode,
      warning: result.warning || null,
      applicationArchivePath: result.applicationArchivePath,
      configFilePath: result.configFilePath,
      backupDirectory: getBackupDirectoryPath(),
    });
  } catch (error: any) {
    console.error("Erro ao salvar backup em disco:", error);
    return NextResponse.json({ error: String(error?.message || "Falha ao salvar backup") }, { status: 500 });
  }
}

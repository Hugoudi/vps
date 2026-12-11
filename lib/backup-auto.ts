import { prisma } from "@/lib/db";
import { saveFullBackupToDisk } from "@/lib/backup-service";
import { upsertSetting } from "@/lib/settings";

const BACKUP_SCHEDULE_KEY = "BACKUP_AUTO_SCHEDULE";

type BackupSchedule = {
  enabled: boolean;
  time: string;
  lastRunAt?: string | null;
};

type GlobalWithBackupScheduler = typeof globalThis & {
  __backupAutoInterval?: NodeJS.Timeout;
  __backupAutoRunning?: boolean;
};

function normalizeSchedule(input?: Partial<BackupSchedule> | null): BackupSchedule {
  const enabled = !!input?.enabled;
  const time = typeof input?.time === "string" && /^\d{2}:\d{2}$/.test(input.time) ? input.time : "02:00";
  const lastRunAt = input?.lastRunAt || null;
  return { enabled, time, lastRunAt };
}

async function loadSchedule(): Promise<BackupSchedule> {
  const setting = await prisma.appSettings.findFirst({ where: { key: BACKUP_SCHEDULE_KEY, organizationId: null } });
  if (!setting?.value) return normalizeSchedule();
  try {
    return normalizeSchedule(JSON.parse(setting.value));
  } catch {
    return normalizeSchedule();
  }
}

async function saveSchedule(schedule: BackupSchedule) {
  await upsertSetting(BACKUP_SCHEDULE_KEY, JSON.stringify(schedule), null);
}

export async function getBackupAutoSchedule() {
  return loadSchedule();
}

export async function updateBackupAutoSchedule(input: Partial<BackupSchedule>) {
  const current = await loadSchedule();
  const next = normalizeSchedule({ ...current, ...input });
  await saveSchedule(next);
  return next;
}

function getTodayKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function ensureBackupAutoSchedulerStarted() {
  // TODO:SCALING — setInterval no processo do servidor não funciona em ambiente serverless
  // (Vercel Functions são stateless e não mantêm processos vivos entre requisições).
  // Para migrar:
  //   - Vercel: usar Vercel Cron Jobs em vercel.json:
  //       { "crons": [{ "path": "/api/cron/backup", "schedule": "0 2 * * *" }] }
  //     e criar app/api/cron/backup/route.ts que chama saveFullBackupToDisk()
  //   - Railway/Render: usar o agendador nativo da plataforma (sem código)
  //   - VPS: usar crontab do sistema operacional
  // O setInterval abaixo funciona APENAS em instância única com processo persistente.
  const g = globalThis as GlobalWithBackupScheduler;
  if (g.__backupAutoInterval) return;

  g.__backupAutoInterval = setInterval(async () => {
    if (g.__backupAutoRunning) return;
    g.__backupAutoRunning = true;

    try {
      const schedule = await loadSchedule();
      if (!schedule.enabled || !/^\d{2}:\d{2}$/.test(schedule.time)) return;

      const now = new Date();
      const hh = String(now.getHours()).padStart(2, "0");
      const mm = String(now.getMinutes()).padStart(2, "0");
      const current = `${hh}:${mm}`;

      if (current !== schedule.time) return;

      const today = getTodayKey(now);
      const lastRun = schedule.lastRunAt ? getTodayKey(new Date(schedule.lastRunAt)) : null;
      if (lastRun === today) return;

      await saveFullBackupToDisk();
      await saveSchedule({ ...schedule, lastRunAt: new Date().toISOString() });
    } catch (error) {
      console.error("Erro no agendador automático de backup:", error);
    } finally {
      g.__backupAutoRunning = false;
    }
  }, 30000);
}

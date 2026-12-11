import { NextResponse } from "next/server";
import { ensureBackupAutoSchedulerStarted, getBackupAutoSchedule, updateBackupAutoSchedule } from "@/lib/backup-auto";
import { getBackupDirectoryPath } from "@/lib/backup-service";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

const backupScheduleSchema = z.object({
  time: z.string().optional(),
  enabled: z.boolean().optional(),
}).passthrough();

export const runtime = "nodejs";

export async function GET() {
  try {
    const [, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    await ensureBackupAutoSchedulerStarted();
    const schedule = await getBackupAutoSchedule();
    return NextResponse.json({
      schedule,
      backupDirectory: getBackupDirectoryPath(),
    });
  } catch (error) {
    console.error("Erro ao buscar agendamento de backup:", error);
    return NextResponse.json({ error: "Falha ao buscar agendamento" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const [, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    const body = backupScheduleSchema.parse(await request.json());
    const time = typeof body?.time === "string" ? body.time.trim() : "";
    const enabled = !!body?.enabled;

    if (!/^\d{2}:\d{2}$/.test(time)) {
      return NextResponse.json({ error: "Horário inválido. Use HH:mm." }, { status: 400 });
    }

    await ensureBackupAutoSchedulerStarted();
    const schedule = await updateBackupAutoSchedule({ enabled, time });

    return NextResponse.json({ ok: true, schedule });
  } catch (error) {
    console.error("Erro ao atualizar agendamento de backup:", error);
    return NextResponse.json({ error: "Falha ao atualizar agendamento" }, { status: 500 });
  }
}

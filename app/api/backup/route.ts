import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { ensureBackupAutoSchedulerStarted } from "@/lib/backup-auto";
import { buildBackupPayload } from "@/lib/backup-service";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

const backupRestoreSchema = z.object({
  meta: z.object({
    version: z.string().optional(),
    createdAt: z.string().optional(),
    source: z.string().optional(),
    scope: z.array(z.string()).optional(),
  }).passthrough(),
  data: z.object({
    companies: z.array(z.any()).optional(),
    promptConfigs: z.array(z.any()).optional(),
    reportTemplates: z.array(z.any()).optional(),
    appSettings: z.array(z.any()).optional(),
  }).passthrough(),
}).passthrough();

type BackupPayload = {
  meta: {
    version: string;
    createdAt: string;
    source: string;
    scope: string[];
  };
  data: {
    companies: any[];
    promptConfigs: any[];
    reportTemplates: any[];
    appSettings: any[];
  };
};

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const [user, err] = await requirePermission("canAccessConfig");
    if (err) return err;

    // ── Validação de OTP ────────────────────────────────────────────────────
    const { searchParams } = new URL(request.url);
    const otp = searchParams.get("otp");

    if (!otp) {
      return NextResponse.json(
        { error: "Código de confirmação obrigatório. Solicite um código em /api/backup/request-otp.", requireOtp: true },
        { status: 403 }
      );
    }

    const otpKey = `backup_otp_${user.id}`;
    const otpRecord = await prisma.appSettings.findFirst({
      where: { key: otpKey, organizationId: null },
    });

    if (!otpRecord) {
      return NextResponse.json(
        { error: "Nenhum código ativo. Solicite um novo código.", requireOtp: true },
        { status: 403 }
      );
    }

    let otpData: { code: string; expiresAt: string };
    try {
      otpData = JSON.parse(otpRecord.value);
    } catch {
      return NextResponse.json({ error: "Código inválido. Solicite um novo código.", requireOtp: true }, { status: 403 });
    }

    if (new Date(otpData.expiresAt) < new Date()) {
      await prisma.appSettings.delete({ where: { id: otpRecord.id } });
      return NextResponse.json({ error: "Código expirado. Solicite um novo código.", requireOtp: true }, { status: 403 });
    }

    if (otpData.code !== otp) {
      return NextResponse.json({ error: "Código incorreto.", requireOtp: true }, { status: 403 });
    }

    // Invalidar OTP após uso (código de uso único)
    await prisma.appSettings.delete({ where: { id: otpRecord.id } });
    // ───────────────────────────────────────────────────────────────────────

    await ensureBackupAutoSchedulerStarted();
    const payload = await buildBackupPayload();

    return NextResponse.json(payload, {
      headers: {
        "Content-Disposition": `attachment; filename=backup-config-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`,
      },
    });
  } catch (error) {
    console.error("Erro ao gerar backup:", error);
    return NextResponse.json({ error: "Falha ao gerar backup" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const [, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const body = backupRestoreSchema.parse(await request.json()) as BackupPayload;

    if (!body?.meta?.version || !body?.data) {
      return NextResponse.json({ error: "Arquivo de backup inválido." }, { status: 400 });
    }

    const companies = Array.isArray(body.data.companies) ? body.data.companies : [];
    const promptConfigs = Array.isArray(body.data.promptConfigs) ? body.data.promptConfigs : [];
    const reportTemplates = Array.isArray(body.data.reportTemplates) ? body.data.reportTemplates : [];
    const appSettings = Array.isArray(body.data.appSettings) ? body.data.appSettings : [];

    await prisma.$transaction(async (tx) => {
      for (const item of companies) {
        if (!item?.id || !item?.name) continue;
        await tx.company.upsert({
          where: { id: item.id },
          update: {
            name: item.name,
            cnpj: item.cnpj ?? null,
            endereco: item.endereco ?? null,
            numero: item.numero ?? null,
            bairro: item.bairro ?? null,
            cidade: item.cidade ?? null,
            cep: item.cep ?? null,
            isActive: item.isActive ?? true,
          },
          create: {
            id: item.id,
            name: item.name,
            cnpj: item.cnpj ?? null,
            endereco: item.endereco ?? null,
            numero: item.numero ?? null,
            bairro: item.bairro ?? null,
            cidade: item.cidade ?? null,
            cep: item.cep ?? null,
            isActive: item.isActive ?? true,
          },
        });
      }

      for (const item of promptConfigs) {
        if (!item?.id || !item?.name || !item?.systemPrompt) continue;
        await tx.promptConfig.upsert({
          where: { id: item.id },
          update: {
            name: item.name,
            description: item.description ?? null,
            systemPrompt: item.systemPrompt,
            userPromptTemplate: item.userPromptTemplate ?? "",
            isActive: item.isActive ?? false,
          },
          create: {
            id: item.id,
            name: item.name,
            description: item.description ?? null,
            systemPrompt: item.systemPrompt,
            userPromptTemplate: item.userPromptTemplate ?? "",
            isActive: item.isActive ?? false,
          },
        });
      }

      for (const item of reportTemplates) {
        if (!item?.id || !item?.name || !item?.entityType || !item?.template) continue;
        await tx.reportTemplate.upsert({
          where: { id: item.id },
          update: {
            name: item.name,
            description: item.description ?? null,
            entityType: item.entityType,
            template: item.template,
            format: item.format ?? "html",
            isActive: item.isActive ?? true,
          },
          create: {
            id: item.id,
            name: item.name,
            description: item.description ?? null,
            entityType: item.entityType,
            template: item.template,
            format: item.format ?? "html",
            isActive: item.isActive ?? true,
          },
        });
      }

      for (const item of appSettings) {
        if (!item?.key || typeof item?.value !== "string") continue;
        const orgId = item.organizationId ?? null;
        const _existSetting = await tx.appSettings.findFirst({ where: { key: item.key, organizationId: orgId } });
        if (_existSetting) {
          await tx.appSettings.update({ where: { id: _existSetting.id }, data: { value: item.value } });
        } else {
          await tx.appSettings.create({ data: { key: item.key, value: item.value, organizationId: orgId } });
        }
      }
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Erro ao restaurar backup:", error);
    return NextResponse.json({ error: "Falha ao restaurar backup" }, { status: 500 });
  }
}

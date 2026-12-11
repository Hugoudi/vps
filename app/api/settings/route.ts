import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { clearApiKeyCache, upsertSetting } from "@/lib/settings";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

const updateSchema = z.object({
  openaiApiKey: z.string().optional(),
});

export async function GET() {
  try {
    const [user, err] = await requirePermission("canAccessConfig");
    if (err) return err;
    if (!user.isSuperAdmin) {
      return NextResponse.json({
        openaiApiKey: "",
        hasKey: false,
        canManageOpenAIKey: false,
      });
    }

    const setting = await prisma.appSettings.findFirst({
      where: { key: "OPENAI_API_KEY", organizationId: null },
    });
    return NextResponse.json({
      openaiApiKey: setting?.value || "",
      hasKey: !!setting?.value,
      canManageOpenAIKey: true,
    });
  } catch (error) {
    console.error("get settings error", error);
    return NextResponse.json({ error: "Falha ao buscar configurações" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    if (!user.isSuperAdmin) {
      return NextResponse.json({ error: "Apenas o superadmin pode gerenciar a chave OpenAI" }, { status: 403 });
    }

    const body = updateSchema.parse(await req.json());

    if (body.openaiApiKey !== undefined) {
      clearApiKeyCache();

      if (body.openaiApiKey.trim() === "") {
        await prisma.appSettings.deleteMany({
          where: { key: "OPENAI_API_KEY", organizationId: null },
        });
      } else {
        await upsertSetting("OPENAI_API_KEY", body.openaiApiKey, null);
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("update settings error", error);
    return NextResponse.json({ error: "Falha ao atualizar configurações" }, { status: 500 });
  }
}

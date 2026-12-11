import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { upsertSetting } from "@/lib/settings";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

// GET  — informa se a org já tem token Infosimples (nunca devolve o valor)
// POST — grava/atualiza o token (ou remove com string vazia)
export async function GET() {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const s = await prisma.appSettings.findFirst({
      where: { key: "INFOSIMPLES_TOKEN", organizationId: orgId },
      select: { value: true },
    });
    return NextResponse.json({
      hasToken: !!s?.value,
      tokenPreview: s?.value ? `${s.value.slice(0, 4)}••••${s.value.slice(-4)}` : null,
    });
  } catch (e) {
    logger.error({ err: e }, "[certidoes/config] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const [user, err] = await requirePermission("canEditBids");
    if (err) return err;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const { token } = await req.json().catch(() => ({}));
    if (typeof token !== "string") {
      return NextResponse.json({ error: "token ausente" }, { status: 400 });
    }
    const v = token.trim();
    if (v === "") {
      await prisma.appSettings.deleteMany({
        where: { key: "INFOSIMPLES_TOKEN", organizationId: orgId },
      });
      return NextResponse.json({ ok: true, hasToken: false });
    }
    if (v.length < 10 || v.length > 200) {
      return NextResponse.json({ error: "token com tamanho inválido" }, { status: 400 });
    }
    await upsertSetting("INFOSIMPLES_TOKEN", v, orgId);
    return NextResponse.json({ ok: true, hasToken: true });
  } catch (e) {
    logger.error({ err: e }, "[certidoes/config] POST erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

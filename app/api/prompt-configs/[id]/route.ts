import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  systemPrompt: z.string().min(1).optional(),
  userPromptTemplate: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    const { id } = await params;
    const config = await prisma.promptConfig.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
    });
    if (!config) return NextResponse.json({ error: "Configuração não encontrada" }, { status: 404 });
    return NextResponse.json({ config });
  } catch (error) {
    console.error("get prompt config error", error);
    return NextResponse.json({ error: "Falha ao buscar configuração" }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    const { id } = await params;
    const body = updateSchema.parse(await req.json());

    const existing = await prisma.promptConfig.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
      select: { id: true },
    });
    if (!existing) return NextResponse.json({ error: "Configuração não encontrada" }, { status: 404 });

    // Se isActive=true, desativa todos os outros
    if (body.isActive) {
      await prisma.promptConfig.updateMany({
        where: user.isSuperAdmin
          ? { NOT: { id } }
          : { organizationId: user.organizationId ?? null, NOT: { id } },
        data: { isActive: false },
      });
    }

    const config = await prisma.promptConfig.update({ where: { id: existing.id }, data: body });
    return NextResponse.json({ config });
  } catch (error) {
    console.error("update prompt config error", error);
    return NextResponse.json({ error: "Falha ao atualizar configuração" }, { status: 500 });
  }
}

  export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
    return PATCH(req, { params });
  }

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    const { id } = await params;
    const existing = await prisma.promptConfig.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
      select: { id: true },
    });
    if (!existing) return NextResponse.json({ error: "Configuração não encontrada" }, { status: 404 });

    await prisma.promptConfig.delete({ where: { id: existing.id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("delete prompt config error", error);
    return NextResponse.json({ error: "Falha ao deletar configuração" }, { status: 500 });
  }
}

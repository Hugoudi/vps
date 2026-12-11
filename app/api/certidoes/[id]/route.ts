import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  tipo: z.string().min(1).optional(),
  orgaoEmissor: z.string().min(1).optional(),
  numero: z.string().optional().nullable(),
  dataEmissao: z.string().optional().nullable(),
  dataVencimento: z.string().optional(),
  diasAviso: z.array(z.number()).optional(),
  observacao: z.string().optional().nullable(),
});

// ── GET /api/certidoes/[id] ───────────────────────────────────────────────────
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const { id } = await params;

    const certidao = await prisma.certidao.findFirst({
      where: { id, organizationId: user.organizationId ?? undefined },
    });
    if (!certidao) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    return NextResponse.json(certidao);
  } catch (err) {
    logger.error({ err }, "[certidoes/id] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

// ── PATCH /api/certidoes/[id] ─────────────────────────────────────────────────
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canEditBids");
    if (err) return err;
    const { id } = await params;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const existing = await prisma.certidao.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    const body = bodySchema.parse(await request.json());

    const updated = await prisma.certidao.update({
      where: { id },
      data: {
        ...(body.tipo && { tipo: body.tipo }),
        ...(body.orgaoEmissor && { orgaoEmissor: body.orgaoEmissor }),
        ...(body.numero !== undefined && { numero: body.numero }),
        ...(body.dataEmissao !== undefined && { dataEmissao: body.dataEmissao ? new Date(body.dataEmissao) : null }),
        ...(body.dataVencimento && { dataVencimento: new Date(body.dataVencimento) }),
        ...(body.diasAviso && { diasAviso: body.diasAviso }),
        ...(body.observacao !== undefined && { observacao: body.observacao }),
      },
    });

    // Ao renovar a certidão, limpar alertas antigos para que sejam gerados novamente
    if (body.dataVencimento) {
      await prisma.certidaoAlert.deleteMany({ where: { certidaoId: id } });
    }

    await createAuditLog({
      userId: user.id,
      organizationId: user.organizationId ?? undefined,
      action: "OTHER",
      entityType: "Certidao",
      entityId: id,
      description: `Certidão atualizada: ${updated.tipo}`,
    });

    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.errors }, { status: 422 });
    }
    logger.error({ err }, "[certidoes/id] PATCH erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

// ── DELETE /api/certidoes/[id] ────────────────────────────────────────────────
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canDeleteBids");
    if (err) return err;
    const { id } = await params;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const existing = await prisma.certidao.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    await prisma.certidao.delete({ where: { id } });

    await createAuditLog({
      userId: user.id,
      organizationId: user.organizationId ?? undefined,
      action: "OTHER",
      entityType: "Certidao",
      entityId: id,
      description: `Certidão excluída: ${existing.tipo}`,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "[certidoes/id] DELETE erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

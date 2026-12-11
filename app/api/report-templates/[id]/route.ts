import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const { id } = await params;
    const data = await request.json();

    const oldTemplate = await prisma.reportTemplate.findUnique({ where: { id } });

    // Templates padrao do sistema nao podem ser alterados por usuarios comuns
    if (oldTemplate?.isDefault && !user.isSuperAdmin) {
      return NextResponse.json({ error: "Templates padrao do sistema so podem ser editados pelo superadmin" }, { status: 403 });
    }

    const template = await prisma.reportTemplate.update({
      where: { id },
      data: {
        name: data.name,
        description: data.description,
        category: data.category ?? oldTemplate?.category,
        entityType: data.entityType,
        template: data.template,
        format: data.format,
        isActive: data.isActive,
      },
    });

    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user?.organizationId ?? undefined,
        action: "CONFIG_UPDATED",
        entityType: "ReportTemplate",
        entityId: template.id,
        description: `Template de relatório atualizado: ${template.name}`,
        oldValues: oldTemplate as any,
        newValues: { id: template.id, name: template.name, entityType: template.entityType },
      });
    }

    return NextResponse.json({ template });
  } catch (error) {
    console.error("Erro ao atualizar template:", error);
    return NextResponse.json(
      { error: "Erro ao atualizar template" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const { id } = await params;

    const template = await prisma.reportTemplate.findUnique({ where: { id } });

    if (template?.isDefault) {
      return NextResponse.json({ error: "Templates padrao do sistema nao podem ser excluidos" }, { status: 403 });
    }

    await prisma.reportTemplate.delete({ where: { id } });

    if (user?.id && template) {
      await createAuditLog({
        userId: user.id,
        organizationId: user?.organizationId ?? undefined,
        action: "CONFIG_UPDATED",
        entityType: "ReportTemplate",
        entityId: id,
        description: `Template de relatório excluído: ${template.name}`,
        oldValues: template as any,
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao excluir template:", error);
    return NextResponse.json(
      { error: "Erro ao excluir template" },
      { status: 500 }
    );
  }
}

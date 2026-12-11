import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { z } from "zod";

const reportTemplateSchema = z.object({
  name: z.any().optional(),
  description: z.any().optional(),
  category: z.string().optional(),
  entityType: z.any().optional(),
  template: z.any().optional(),
  format: z.string().optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
}).passthrough();

export async function GET() {
  try {
    const [user, err] = await requirePermission("canAccessConfig");
    if (err) return err;
    const orgId = user.organizationId ?? null;
    const templates = await prisma.reportTemplate.findMany({
      where: orgId ? { organizationId: orgId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ templates });
  } catch (error) {
    console.error("Erro ao buscar templates:", error);
    return NextResponse.json(
      { error: "Erro ao buscar templates" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const data = reportTemplateSchema.parse(await request.json());

    const template = await prisma.reportTemplate.create({
      data: {
        name: data.name,
        description: data.description,
        category: data.category || "report",
        entityType: data.entityType,
        template: data.template,
        format: data.format || "html",
        isActive: data.isActive ?? true,
        isDefault: data.isDefault ?? false,
        organizationId: user.organizationId ?? undefined,
      },
    });

    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user?.organizationId ?? undefined,
        action: "CONFIG_UPDATED",
        entityType: "ReportTemplate",
        entityId: template.id,
        description: `Template de relatório criado: ${template.name}`,
        newValues: { id: template.id, name: template.name, entityType: template.entityType },
      });
    }

    return NextResponse.json({ template });
  } catch (error) {
    console.error("Erro ao criar template:", error);
    return NextResponse.json(
      { error: "Erro ao criar template" },
      { status: 500 }
    );
  }
}

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { deleteReportById, getReportById, updateReportById } from "@/app/api/bi/reports/store";
import { requirePermission } from "@/lib/auth";
import { z, ZodError } from "zod";

const biReportUpdateSchema = z.object({
  name: z.any().optional(),
  description: z.any().optional(),
  config: z.any().optional(),
  isPinned: z.boolean().optional(),
}).passthrough();

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;

  const { id } = await params;
  const organizationId = user.isSuperAdmin ? null : user.organizationId ?? null;
  const report = await getReportById(id, organizationId);

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  return NextResponse.json(report);
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;

  let body;
  try {
    body = biReportUpdateSchema.parse(await request.json());
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: "Dados inválidos", issues: e.errors }, { status: 400 });
    return NextResponse.json({ error: "Erro ao processar requisição" }, { status: 500 });
  }
  const { id } = await params;
  const organizationId = user.isSuperAdmin ? null : user.organizationId ?? null;

  const updated = await updateReportById(id, {
    name: body.name,
    description: body.description,
    config: body.config,
    isPinned: Boolean(body.isPinned),
  }, organizationId);

  if (!updated) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  return NextResponse.json(updated);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;

  const { id } = await params;
  const organizationId = user.isSuperAdmin ? null : user.organizationId ?? null;
  const deleted = await deleteReportById(id, organizationId);
  return NextResponse.json({ success: deleted });
}

import { NextResponse } from "next/server";
import { addReport, listReports } from "@/app/api/bi/reports/store";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

const biReportSchema = z.object({
  name: z.any().optional(),
  description: z.any().optional(),
  config: z.any().optional(),
  isPinned: z.boolean().optional(),
}).passthrough();

export async function GET() {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const organizationId = user.isSuperAdmin ? null : user.organizationId ?? null;
    const reports = await listReports(organizationId);
    return NextResponse.json(reports);
  } catch (error) {
    return NextResponse.json({ error: "Failed to load reports" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const body = biReportSchema.parse(await request.json());
    const organizationId = user.isSuperAdmin ? null : user.organizationId ?? null;

    const newReport = {
      id: `report-${Date.now()}`,
      name: body.name,
      description: body.description,
      config: body.config,
      isPinned: Boolean(body.isPinned),
      updatedAt: new Date().toISOString(),
    };

    const created = await addReport(newReport, organizationId);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: "Failed to save report" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";

function csvEscape(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const v = String(value);
  if (v.includes(",") || v.includes('"') || v.includes("\n")) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

export async function GET(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = req.nextUrl;
  const orgId = searchParams.get("orgId") || undefined;
  const action = searchParams.get("action") || undefined;
  const limit = Math.min(10000, Number(searchParams.get("limit") ?? "5000"));

  const where: Record<string, unknown> = {};
  if (orgId) where.organizationId = orgId;
  if (action) where.action = action;

  const logs = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      createdAt: true,
      action: true,
      entityType: true,
      entityId: true,
      description: true,
      ipAddress: true,
      user: { select: { name: true, email: true } },
      organization: { select: { name: true, slug: true } },
    },
  });

  const headers = ["ID", "Created At", "Action", "User Name", "User Email", "Org Name", "Entity Type", "Entity ID", "Description", "IP Address"];
  const rows = logs.map((l) => [
    l.id,
    new Date(l.createdAt).toISOString(),
    l.action,
    l.user?.name ?? "",
    l.user?.email ?? "",
    l.organization?.name ?? "",
    l.entityType ?? "",
    l.entityId ?? "",
    l.description ?? "",
    l.ipAddress ?? "",
  ].map(csvEscape).join(","));

  const csv = [headers.join(","), ...rows].join("\n");

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-logs-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}

import { NextResponse } from "next/server";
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

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const orgs = await prisma.organization.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      slug: true,
      plan: true,
      status: true,
      trialEndsAt: true,
      maxUsers: true,
      maxBids: true,
      createdAt: true,
      cnpj: true,
      razaoSocial: true,
      _count: { select: { user: true, bid: true } },
    },
  });

  const headers = ["ID", "Nome", "Slug", "Plano", "Status", "Trial Ends", "Max Users", "Max Bids", "CNPJ", "Razao Social", "Users Count", "Bids Count", "Created At"];
  const rows = orgs.map((o) => [
    o.id,
    o.name,
    o.slug,
    o.plan,
    o.status,
    o.trialEndsAt ? new Date(o.trialEndsAt).toISOString() : "",
    String(o.maxUsers),
    String(o.maxBids),
    o.cnpj ?? "",
    o.razaoSocial ?? "",
    String(o._count.user),
    String(o._count.bid),
    new Date(o.createdAt).toISOString(),
  ].map(csvEscape).join(","));

  const csv = [headers.join(","), ...rows].join("\n");

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="organizations-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}

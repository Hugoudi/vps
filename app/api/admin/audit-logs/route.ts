import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = new URL(request.url);
  const orgId  = searchParams.get("orgId")  || undefined;
  const userId = searchParams.get("userId") || undefined;
  const action = searchParams.get("action") || undefined;
  const page   = Math.max(1, Number(searchParams.get("page") || 1));
  const limit  = 50;

  const where: Record<string, unknown> = {};
  if (orgId)  where.organizationId = orgId;
  if (userId) where.userId = userId;
  if (action) where.action = action;

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        createdAt: true,
        action: true,
        entityType: true,
        entityId: true,
        description: true,
        ipAddress: true,
        userId: true,
        organizationId: true,
        user: {
          select: { name: true, email: true },
        },
        organization: {
          select: { name: true, slug: true },
        },
      },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return NextResponse.json({ logs, total, page, pages: Math.ceil(total / limit) });
}

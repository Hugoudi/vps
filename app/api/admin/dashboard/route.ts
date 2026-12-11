import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";

const ORGS_PER_PAGE = 20;
const PROFESSIONAL_PRICE = 397;

export async function GET(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = req.nextUrl;
  const page = Math.max(1, Number(searchParams.get("page") ?? "1"));
  const search = searchParams.get("search")?.trim() ?? "";
  const planFilter = searchParams.get("plan") ?? "";
  const statusFilter = searchParams.get("status") ?? "";

  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const d30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const d7  = new Date(now.getTime() -  7 * 24 * 60 * 60 * 1000);

  // Build where clause for filtered orgs
  const where: Record<string, unknown> = {};
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { slug: { contains: search, mode: "insensitive" } },
    ];
  }
  if (planFilter) where.plan = planFilter;
  if (statusFilter) where.status = statusFilter;

  // KPIs globais — sempre calculados sem filtro (visão geral da plataforma)
  const [
    totalOrgs,
    activeOrgs,
    trialOrgs,
    suspendedOrgs,
    cancelledOrgs,
    professionalActiveOrgs,
    newOrgs30d,
    newOrgs7d,
    engagedOrgs30d,
    convertedOrgs30d,
    totalTokensAggregate,
    trialsExpiringRaw,
    recentSignupsRaw,
    filteredOrgs,
    filteredCount,
    aiUsage,
    importJobCounts,
  ] = await Promise.all([
    prisma.organization.count(),
    prisma.organization.count({ where: { status: "ACTIVE" } }),
    prisma.organization.count({ where: { status: "TRIAL" } }),
    prisma.organization.count({ where: { status: "SUSPENDED" } }),
    prisma.organization.count({ where: { status: "CANCELLED" } }),
    prisma.organization.count({ where: { status: "ACTIVE", plan: "PROFESSIONAL" } }),
    prisma.organization.count({ where: { createdAt: { gte: d30 } } }),
    prisma.organization.count({ where: { createdAt: { gte: d7 } } }),
    prisma.organization.count({ where: { createdAt: { gte: d30 }, bid: { some: {} } } }),
    prisma.organization.count({ where: { createdAt: { gte: d30 }, status: "ACTIVE" } }),
    prisma.aiUsageLog.aggregate({ _sum: { totalTokens: true } }),
    prisma.organization.findMany({
      where: { status: "TRIAL", trialEndsAt: { gte: now, lte: in7Days } },
      orderBy: { trialEndsAt: "asc" },
      select: { id: true, name: true, plan: true, status: true, trialEndsAt: true, createdAt: true, _count: { select: { user: true, bid: true } } },
    }),
    prisma.organization.findMany({
      where: { createdAt: { gte: d30 } },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, plan: true, status: true, createdAt: true, _count: { select: { user: true, bid: true } }, user: { select: { lastSeenAt: true }, orderBy: { lastSeenAt: "desc" }, take: 1 } },
    }),
    prisma.organization.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * ORGS_PER_PAGE,
      take: ORGS_PER_PAGE,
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
        _count: { select: { user: true, bid: true } },
        user: { select: { lastSeenAt: true }, orderBy: { lastSeenAt: "desc" }, take: 1 },
      },
    }),
    prisma.organization.count({ where }),
    prisma.aiUsageLog.groupBy({
      by: ["organizationId"],
      _sum: { totalTokens: true },
      _count: { id: true },
    }),
    prisma.importJob.groupBy({
      by: ["organizationId"],
      where: { status: "CONFIRMED" },
      _count: { id: true },
    }),
  ]);

  const tokensByOrg = new Map<string, { tokens: number; calls: number }>(
    aiUsage.map((r) => [r.organizationId ?? "", { tokens: r._sum.totalTokens ?? 0, calls: r._count.id }])
  );
  const analysesByOrg = new Map<string, number>(
    importJobCounts.map((r) => [r.organizationId ?? "", r._count.id])
  );

  const organizations = filteredOrgs.map((org) => {
    const lastSeenAt = org.user[0]?.lastSeenAt ?? null;
    const usage = tokensByOrg.get(org.id);
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: org.plan,
      status: org.status,
      trialEndsAt: org.trialEndsAt,
      maxUsers: org.maxUsers,
      maxBids: org.maxBids,
      createdAt: org.createdAt,
      userCount: org._count.user,
      bidCount: org._count.bid,
      lastSeenAt,
      aiAnalyses: analysesByOrg.get(org.id) ?? 0,
      totalTokens: usage?.tokens ?? 0,
    };
  });

  const trialsExpiringSoon = trialsExpiringRaw.map((o) => ({
    id: o.id, name: o.name, plan: o.plan, status: o.status, trialEndsAt: o.trialEndsAt,
    createdAt: o.createdAt, userCount: o._count.user, bidCount: o._count.bid, lastSeenAt: null,
  }));

  const recentSignups = recentSignupsRaw.map((o) => ({
    id: o.id, name: o.name, plan: o.plan, status: o.status, createdAt: o.createdAt,
    userCount: o._count.user, bidCount: o._count.bid, lastSeenAt: o.user[0]?.lastSeenAt ?? null,
  }));

  const totalPages = Math.max(1, Math.ceil(filteredCount / ORGS_PER_PAGE));

  return NextResponse.json({
    kpis: {
      totalOrgs,
      activeOrgs,
      trialOrgs,
      suspendedOrgs,
      cancelledOrgs,
      estimatedMrr: professionalActiveOrgs * PROFESSIONAL_PRICE,
      totalTokensAllOrgs: totalTokensAggregate._sum.totalTokens ?? 0,
      newOrgs30d,
      newOrgs7d,
      engagedOrgs30d,
      convertedOrgs30d,
    },
    trialsExpiringSoon,
    recentSignups,
    organizations,
    pagination: {
      page,
      totalPages,
      totalItems: filteredCount,
      perPage: ORGS_PER_PAGE,
    },
  });
}

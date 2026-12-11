/**
 * GET /api/admin/check-alerts
 * Diagnóstico do sistema de alerts - verifica notificações, keywords e estado do scanner
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  try {
    // Estatísticas gerais — queries independentes rodam em paralelo
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const [
      totalNotifications, totalKeywords, activeKeywords, orgStats,
      recentNotifications, byUf, problemNotifications,
    ] = await Promise.all([
      prisma.pncpNotification.count(),
      prisma.pncpKeyword.count(),
      prisma.pncpKeyword.count({ where: { isActive: true } }),
      // Por organização
      prisma.organization.findMany({
        select: {
          id: true,
          name: true,
          _count: {
            select: {
              pncpNotification: true,
              pncpKeyword: true,
            }
          }
        },
        orderBy: {
          pncpNotification: { _count: "desc" }
        },
        take: 10
      }),
      // Notificações recentes (últimos 7 dias)
      prisma.pncpNotification.count({
        where: { createdAt: { gte: sevenDaysAgo } }
      }),
      // Notificações por UF
      prisma.pncpNotification.groupBy({
        by: ["uf"],
        _count: { id: true },
        orderBy: { _count: { id: "desc" } }
      }),
      // Notificações com problemas (sem orgaoNome, sem objeto, etc)
      prisma.pncpNotification.count({
        where: {
          OR: [
            { orgaoNome: "" },
            { objeto: "" },
          ]
        }
      }),
    ]);

    return NextResponse.json({
      ok: true,
      summary: {
        totalNotifications,
        totalKeywords,
        activeKeywords,
        recentNotifications,
        problemNotifications,
      },
      byOrganization: orgStats.map(o => ({
        id: o.id,
        name: o.name,
        notifications: o._count.pncpNotification,
        keywords: o._count.pncpKeyword,
      })),
      byUf: byUf.map(u => ({
        uf: u.uf || "Sem UF",
        count: u._count.id
      })),
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

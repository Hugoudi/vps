/**
 * GET /api/auth/welcome-data
 *
 * Retorna os dados montados automaticamente durante o signup para exibir
 * na tela de boas-vindas (/boas-vindas). Requer usuário autenticado.
 */

import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;

  const orgId = user.organizationId!;

  const [org, keywords, bids, company] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        name: true,
        razaoSocial: true,
        cnpj: true,
        onboardingOrgao: true,
        onboardingUf: true,
        plan: true,
      },
    }),
    prisma.pncpKeyword.findMany({
      where: { organizationId: orgId, isActive: true },
      select: { keyword: true, uf: true },
      take: 10,
    }),
    prisma.bid.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        title: true,
        orgao: true,
        createdAt: true,
        valorHomologado: true,
      },
    }),
    prisma.company.findFirst({
      where: { organizationId: orgId },
      select: { name: true, cnpj: true, uf: true, email: true },
    }),
  ]);

  return NextResponse.json({ org, keywords, bids, company });
}

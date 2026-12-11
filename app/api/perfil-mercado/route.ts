/**
 * GET /api/perfil-mercado
 *
 * Retorna o nicho e UF do usuário logado para auto-carregar o Panorama.
 * Usa PncpKeyword (keywords monitoradas) e onboardingUf (UF do onboarding).
 */

import { NextResponse } from "next/server";
import { checkAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const [user, err] = await checkAuth();
  if (err) return err;

  const orgId = user.organizationId;
  if (!orgId) {
    return NextResponse.json({ nicho: null, uf: null });
  }

  const [keywords, org] = await Promise.all([
    prisma.pncpKeyword.findMany({
      where: { organizationId: orgId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: { keyword: true },
      take: 5,
    }),
    prisma.organization.findUnique({
      where: { id: orgId },
      select: { onboardingUf: true },
    }),
  ]);

  const nicho = keywords.length > 0 ? keywords[0].keyword : null;
  const todasKeywords = keywords.map((k) => k.keyword);
  const uf = org?.onboardingUf ?? null;

  return NextResponse.json({ nicho, todasKeywords, uf });
}

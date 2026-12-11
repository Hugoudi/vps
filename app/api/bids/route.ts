import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { getBidsList } from "@/lib/bids-data";

export const runtime = "nodejs";

export async function POST() {
  try {
    const [user, permErr] = await requirePermission("canCreateBids");
    if (permErr) return permErr;

    // Checar limite de licitações do plano
    if (user.organizationId) {
      const org = await prisma.organization.findUnique({ where: { id: user.organizationId }, select: { maxBids: true } });
      if (org) {
        const count = await prisma.bid.count({ where: { organizationId: user.organizationId } });
        if (count >= org.maxBids) {
          return NextResponse.json({ error: `Limite de ${org.maxBids} licitações atingido. Faça upgrade do plano.` }, { status: 403 });
        }
      }
    }

    const licitacao = await prisma.licitacoes.create({
      data: {
        orgao: "Órgão não informado",
      },
    });

    const bid = await prisma.bid.create({
      data: {
        licitacaoId: licitacao.id,
        orgao: "Órgão não informado",
        title: "Nova Licitação",
        organizationId: user.organizationId ?? undefined,
      },
    });

    await createAuditLog({
      userId: user.id,
      organizationId: user.organizationId ?? undefined,
      action: "BID_CREATED",
      entityType: "Bid",
      entityId: bid.id,
      description: `Licitação criada manualmente`,
    });

    return NextResponse.json({ id: licitacao.id }, { status: 201 });
  } catch (error) {
    console.error("Erro ao criar licitação manual:", error);
    return NextResponse.json({ error: "Falha ao criar licitação" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const t0 = Date.now();
  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "200")));
  const result = await getBidsList({ page, limit });
  const elapsed = Date.now() - t0;
  // Loga se lento (> 500ms) para diagnóstico
  if (elapsed > 500) {
    console.warn(`[perf] GET /api/bids ${elapsed}ms (page=${page} limit=${limit} total=${result.total})`);
  }
  return NextResponse.json(result, {
    headers: { "X-Response-Time-ms": String(elapsed) },
  });
}

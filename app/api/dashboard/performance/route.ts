import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;

  const orgId = user.organizationId;
  if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

  const proposals = await prisma.proposal.findMany({
    where: { bid: { organizationId: orgId } },
    select: {
      id: true,
      status: true,
      createdAt: true,
      bid: {
        select: {
          orgao: true,
          createdAt: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const ganhas    = proposals.filter((p) => p.status === "NAO_VENCIDA");
  const perdidas  = proposals.filter((p) => p.status === "VENCIDA");
  const andamento = proposals.filter((p) => p.status === "ENVIADA" || p.status === "EM_PREPARACAO");
  const total     = proposals.length;
  const decididas = ganhas.length + perdidas.length;
  const taxaVitoria = decididas > 0 ? Math.round((ganhas.length / decididas) * 100) : null;

  // Top órgãos por vitórias
  const orgaoMap = new Map<string, { ganhas: number; total: number }>();
  for (const p of proposals) {
    const nome = p.bid.orgao;
    const entry = orgaoMap.get(nome) ?? { ganhas: 0, total: 0 };
    entry.total++;
    if (p.status === "NAO_VENCIDA") entry.ganhas++;
    orgaoMap.set(nome, entry);
  }
  const topOrgaos = [...orgaoMap.entries()]
    .map(([orgao, d]) => ({
      orgao,
      ganhas: d.ganhas,
      total: d.total,
      taxa: d.total > 0 ? Math.round((d.ganhas / d.total) * 100) : 0,
    }))
    .sort((a, b) => b.ganhas - a.ganhas || b.taxa - a.taxa)
    .slice(0, 10);

  // Evolução mensal (últimos 12 meses)
  const now = new Date();
  const meses: { mes: string; ganhas: number; perdidas: number; total: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const label = d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
    const do_ = new Date(d.getFullYear(), d.getMonth(), 1);
    const ate = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
    const doMes = proposals.filter((p) => p.createdAt >= do_ && p.createdAt <= ate);
    meses.push({
      mes: label,
      ganhas: doMes.filter((p) => p.status === "NAO_VENCIDA").length,
      perdidas: doMes.filter((p) => p.status === "VENCIDA").length,
      total: doMes.length,
    });
  }

  return NextResponse.json({
    total,
    ganhas: ganhas.length,
    perdidas: perdidas.length,
    andamento: andamento.length,
    taxaVitoria,
    topOrgaos,
    evolucaoMensal: meses,
  });
}

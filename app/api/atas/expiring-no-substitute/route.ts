/**
 * GET /api/atas/expiring-no-substitute
 *
 * Retorna ATAs que vencem nos próximos `days` dias (padrão: 60) e para as
 * quais NÃO existe nenhuma PncpNotification recente (últimos 90 dias) do
 * mesmo órgão na mesma organização.
 *
 * Risco real: o fornecedor pode perder o contrato sem aviso porque o órgão
 * já publicou novo pregão e o cliente não percebeu.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewAtas");
  if (err) return err;

  const orgId = user.organizationId ?? null;
  const days = Math.min(180, parseInt(req.nextUrl.searchParams.get("days") ?? "60", 10));

  const now = new Date();
  const cutoff = new Date(now.getTime() + days * 86_400_000);
  const lookbackDate = new Date(now.getTime() - 90 * 86_400_000);

  // ATAs ativas expirando dentro do prazo
  const atasExpirando = await prisma.ata.findMany({
    where: {
      status: "ATIVA",
      dataFim: { gte: now, lte: cutoff },
      ...(orgId
        ? {
            proposal: {
              bid: {
                OR: [
                  { organizationId: orgId },
                  { organizationId: null, licitacoes: { importJob: { organizationId: orgId } } },
                ],
              },
            },
          }
        : {}),
    },
    include: {
      proposal: {
        include: {
          bid: { select: { orgao: true, organizationId: true } },
        },
      },
      ataItem: {
        take: 3,
        include: {
          bidItem: { select: { description: true } },
        },
      },
    },
    orderBy: { dataFim: "asc" },
  });

  if (!atasExpirando.length) {
    return NextResponse.json({ atas: [] });
  }

  // Órgãos únicos presentes nas ATAs
  const orgaos = [
    ...new Set(
      atasExpirando
        .map((a) => a.proposal?.bid?.orgao?.toLowerCase().trim())
        .filter((x): x is string => Boolean(x))
    ),
  ];

  // PncpNotifications recentes para estes órgãos
  const recentNotifications = orgaos.length
    ? await prisma.pncpNotification.findMany({
        where: {
          ...(orgId ? { organizationId: orgId } : {}),
          createdAt: { gte: lookbackDate },
          orgaoNome: { in: orgaos.map((o: any) => o.toUpperCase()), mode: "insensitive" },
        },
        select: { orgaoNome: true },
      })
    : [];

  const orgaoComNotif = new Set(
    recentNotifications.map((n) => n.orgaoNome.toLowerCase().trim())
  );

  // Filtrar apenas as que NÃO têm pregão recente detectado
  const semSubstituta = atasExpirando.filter((ata) => {
    const orgao = (ata.proposal?.bid?.orgao ?? "").toLowerCase().trim();
    return orgao && !orgaoComNotif.has(orgao);
  });

  const diasRestantes = (d: Date) =>
    Math.ceil((d.getTime() - now.getTime()) / 86_400_000);

  return NextResponse.json({
    atas: semSubstituta.map((ata) => ({
      id: ata.id,
      numero: ata.numero,
      dataFim: ata.dataFim,
      diasRestantes: diasRestantes(ata.dataFim),
      orgao: ata.proposal?.bid?.orgao ?? null,
      valorTotal: ata.ataItem.reduce(
        (s: number, i) => s + i.valorUnitario * i.quantidadeContratada,
        0
      ),
      topItems: ata.ataItem
        .map((i) => i.bidItem?.description)
        .filter((x): x is string => Boolean(x))
        .slice(0, 2),
    })),
  });
}



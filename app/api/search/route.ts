import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const orgId = user.organizationId ?? null;

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q");

    if (!query || query.trim().length < 2) {
      return NextResponse.json({ results: [] });
    }

    const searchConfig = { mode: "insensitive" as const };

    // 1º batch: queries independentes (bidItems, licitacoes, proposalItems, companies)
    const [bidItems, licitacoes, proposalItems, companies] = await Promise.all([
      prisma.bidItem.findMany({
        where: {
          description: { contains: query, ...searchConfig },
          ...(orgId ? { bid: { organizationId: orgId } } : {}),
        },
        select: { bidId: true },
        take: 200,
      }),
      prisma.licitacoes.findMany({
        where: {
          ...(orgId ? { importJob: { organizationId: orgId } } : {}),
          OR: [
            { orgao: { contains: query, ...searchConfig } },
            { numeroProcesso: { contains: query, ...searchConfig } },
            { numeroEdital: { contains: query, ...searchConfig } },
            { resumoCompleto: { contains: query, ...searchConfig } },
            { resumoExecutivo: { contains: query, ...searchConfig } },
          ],
        },
        select: {
          id: true,
          orgao: true,
          numeroProcesso: true,
          numeroEdital: true,
          resumoCompleto: true,
          resumoExecutivo: true,
          createdAt: true,
        },
        take: 15,
      }),
      prisma.proposalItem.findMany({
        where: {
          descricaoItem: { contains: query, ...searchConfig },
          ...(orgId ? { proposal: { bid: { organizationId: orgId } } } : {}),
        },
        select: { proposalId: true },
        take: 200,
      }),
      prisma.company.findMany({
        where: {
          ...(orgId ? { organizationId: orgId } : {}),
          OR: [
            { name: { contains: query, ...searchConfig } },
            { cnpj: { contains: query, ...searchConfig } },
            { endereco: { contains: query, ...searchConfig } },
            { cidade: { contains: query, ...searchConfig } },
          ],
        },
        take: 15,
      }),
    ]);

    const bidIdsFromItems = [...new Set(bidItems.map((item) => item.bidId))];
    const proposalIdsFromItems = [...new Set(proposalItems.map((item) => item.proposalId))];

    // 2º batch: queries que dependem dos IDs do 1º batch
    const [bids, proposals] = await Promise.all([
      prisma.bid.findMany({
        where: {
          ...(orgId ? { organizationId: orgId } : {}),
          OR: [
            { id: { in: bidIdsFromItems } },
            { orgao: { contains: query, ...searchConfig } },
            { numeroProcesso: { contains: query, ...searchConfig } },
            { numeroEdital: { contains: query, ...searchConfig } },
            { title: { contains: query, ...searchConfig } },
            { description: { contains: query, ...searchConfig } },
          ],
        },
        include: {
          company: {
            select: { name: true },
          },
        },
        take: 100,
      }),
      prisma.proposal.findMany({
        where: {
          ...(orgId ? { bid: { organizationId: orgId } } : {}),
          OR: [
            { id: { in: proposalIdsFromItems } },
            {
              bid: {
                OR: [
                  { orgao: { contains: query, ...searchConfig } },
                  { numeroProcesso: { contains: query, ...searchConfig } },
                  { numeroEdital: { contains: query, ...searchConfig } },
                  { title: { contains: query, ...searchConfig } },
                  { company: { name: { contains: query, ...searchConfig } } },
                ],
              },
            },
          ],
        },
        include: {
          bid: {
            select: {
              orgao: true,
              numeroProcesso: true,
              numeroEdital: true,
              title: true,
              company: {
                select: { name: true },
              },
            },
          },
        },
        take: 100,
      }),
    ]);

    // Formatar resultados (incluindo editais)
    const formattedResults = [
      ...bids.map((bid) => ({
        id: bid.id,
        type: "bid" as const,
        title: `${bid.orgao} - ${bid.numeroProcesso || bid.numeroEdital || "S/N"}`,
        description: bid.title || bid.description,
        orgao: bid.orgao,
        numeroProcesso: bid.numeroProcesso,
        numeroEdital: bid.numeroEdital,
        empresa: bid.company?.name,
        createdAt: bid.createdAt.toISOString(),
      })),
      ...licitacoes.map((lic) => ({
        id: lic.id,
        type: "licitacao" as const,
        title: `${lic.orgao} - ${lic.numeroProcesso || lic.numeroEdital || "S/N"}`,
        description: lic.resumoCompleto || lic.resumoExecutivo,
        orgao: lic.orgao,
        numeroProcesso: lic.numeroProcesso,
        numeroEdital: lic.numeroEdital,
        createdAt: lic.createdAt.toISOString(),
      })),
      ...proposals.map((prop) => ({
        id: prop.id,
        type: "proposal" as const,
        title: `Proposta para ${prop.bid?.title || "Edital"}`,
        description: `Status: ${prop.status}`,
        empresa: prop.bid?.company?.name,
        orgao: prop.bid?.orgao,
        numeroProcesso: prop.bid?.numeroProcesso,
        numeroEdital: prop.bid?.numeroEdital,
        status: prop.status,
        createdAt: prop.createdAt.toISOString(),
      })),
      ...companies.map((company) => ({
        id: company.id,
        type: "company" as const,
        title: company.name,
        description: `CNPJ: ${company.cnpj || "N/A"} | ${company.endereco ? `${company.endereco}, ${company.numero || ""} - ${company.cidade || ""}` : "Sem endereço"}`,
        empresa: company.name,
        createdAt: company.createdAt.toISOString(),
      })),
    ];

    // Ordenar por relevância e data
    const sorted = formattedResults.sort((a, b) => {
      // Priorizar exatos
      const aExact = a.title?.toLowerCase().includes(query.toLowerCase()) ? 0 : 1;
      const bExact = b.title?.toLowerCase().includes(query.toLowerCase()) ? 0 : 1;

      if (aExact !== bExact) return aExact - bExact;

      // Depois por data (mais recente primeiro)
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

    return NextResponse.json({ results: sorted.slice(0, 50) });
  } catch (error) {
    console.error("Erro ao buscar:", error);
    return NextResponse.json({ results: [] }, { status: 500 });
  }
}

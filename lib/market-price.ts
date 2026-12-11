/**
 * market-price.ts
 *
 * Captura silenciosa de preços reais de mercado em compras públicas.
 * Cada proposta salva ou ATA registrada alimenta esta base proprietária.
 * Nenhum dado aparece na UI — é o moat estratégico de longo prazo.
 */

import { prisma } from "@/lib/db";

// ─── Tipos internos ────────────────────────────────────────────────────────────

interface MarketPriceEntry {
  source: "proposal" | "ata";
  descricao: string;
  valorUnitario: number;
  quantidade?: number | null;
  unidade?: string | null;
  orgao?: string | null;
  ano?: number | null;
  uf?: string | null;
  cnpj?: string | null;
  organizationId?: string | null;
  refId?: string | null;
}

// ─── Gravação em lote ──────────────────────────────────────────────────────────

async function bulkRecord(entries: MarketPriceEntry[]) {
  const valid = entries.filter(
    (e) => e.valorUnitario > 0 && e.descricao.trim().length > 0
  );
  if (!valid.length) return;

  await prisma.marketPrice.createMany({ data: valid });
}

// ─── Captura via ATA ───────────────────────────────────────────────────────────
//
// Chamado logo após prisma.ata.create() — os dados já estão em memória,
// então passamos os objetos diretamente para evitar um query extra.

interface AtaCaptureInput {
  ataId: string;
  organizationId?: string | null;
  orgao: string;
  ano?: number | null;
  items: Array<{
    valorUnitario: number;
    quantidadeContratada: number;
    descricao: string;
    unidade?: string | null;
  }>;
}

export async function captureFromAta(input: AtaCaptureInput): Promise<void> {
  try {
    // Busca a empresa associada para pegar CNPJ
    const bid = await prisma.bid.findUnique({
      where: { id: input.ataId }, // FIXME: ataId aqui é confuso, deveria ser bidId
      include: { company: { select: { cnpj: true, uf: true } } },
    });

    const entries: MarketPriceEntry[] = input.items
      .filter((item) => item.valorUnitario > 0 && item.descricao.trim())
      .map((item) => ({
        source: "ata" as const,
        descricao: item.descricao.trim(),
        valorUnitario: item.valorUnitario,
        quantidade: item.quantidadeContratada,
        unidade: item.unidade ?? null,
        orgao: input.orgao,
        ano: input.ano ?? null,
        uf: input.orgao?.substring(0, 2).toUpperCase() ?? null, // extrai UF do órgão se possível
        cnpj: bid?.company?.cnpj ?? null,
        organizationId: input.organizationId ?? null,
        refId: input.ataId,
      }));

    await bulkRecord(entries);
  } catch (err) {
    // Nunca deixar a captura quebrar o fluxo principal
    console.error("[market-price] captureFromAta error:", err);
  }
}

// ─── Captura via Proposta ──────────────────────────────────────────────────────
//
// Chamado após PUT /api/proposals/[id]/items — faz uma query para buscar
// o contexto (orgao, ano) junto com os itens atualizados.

export async function captureFromProposal(proposalId: string): Promise<void> {
  try {
    const proposal = await prisma.proposal.findUnique({
      where: { id: proposalId },
      include: {
        bid: {
          select: {
            orgao: true,
            ano: true,
            organizationId: true,
            company: { select: { cnpj: true, uf: true } },
          },
        },
        proposalItem: {
          select: {
            id: true,
            descricaoItem: true,
            valorUnitario: true,
            quantidadeItem: true,
            bidItem: { select: { description: true, unit: true } },
          },
        },
      },
    });

    if (!proposal) return;

    const entries: MarketPriceEntry[] = proposal.proposalItem
      .filter((item) => {
        const valor = item.valorUnitario;
        const desc = item.descricaoItem || item.bidItem?.description;
        return valor != null && valor > 0 && desc;
      })
      .map((item) => ({
        source: "proposal" as const,
        descricao: (item.descricaoItem || item.bidItem?.description || "").trim(),
        valorUnitario: item.valorUnitario!,
        quantidade: item.quantidadeItem ?? null,
        unidade: item.bidItem?.unit ?? null,
        orgao: proposal.bid.orgao,
        ano: proposal.bid.ano ?? null,
        uf: proposal.bid.company?.uf ?? null,
        cnpj: proposal.bid.company?.cnpj ?? null,
        organizationId: proposal.bid.organizationId ?? null,
        refId: proposalId,
      }));

    await bulkRecord(entries);
  } catch (err) {
    console.error("[market-price] captureFromProposal error:", err);
  }
}

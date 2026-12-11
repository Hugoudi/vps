import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getBidById } from "@/lib/bids-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const parseNumeric = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  const raw = String(value).trim();
  if (!raw) return null;

  const sanitized = raw
    .replace(/R\$/gi, "")
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(/,/g, ".");

  const parsed = Number.parseFloat(sanitized);
  return Number.isFinite(parsed) ? parsed : null;
};

const parseQuantity = (value: unknown): number => {
  const parsed = parseNumeric(value);
  if (parsed === null || parsed <= 0) return 1;
  return parsed;
};

const normalizeText = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, " ").trim();
};

const mapExtractedItemsToBidItems = (licitacao: any): Array<{
  description: string;
  quantity: number;
  unit: string | null;
  referencePrice: number | null;
}> => {
  const itensExtraidos = Array.isArray(licitacao?.itensExtraidos) ? licitacao.itensExtraidos : [];
  const dadosEstruturados = licitacao?.dadosEstruturados && typeof licitacao.dadosEstruturados === "object"
    ? licitacao.dadosEstruturados
    : {};
  const parsedItems = Array.isArray((dadosEstruturados as any)?.items) ? (dadosEstruturados as any).items : [];

  const sourceItems = parsedItems.length > 0 ? parsedItems : itensExtraidos;
  const dedup = new Map<string, { description: string; quantity: number; unit: string | null; referencePrice: number | null }>();

  for (const item of sourceItems) {
    const description = normalizeText(item?.descricaoTecnica || item?.description || item?.descricao);
    if (!description) continue;

    const quantity = parseQuantity(item?.quantidade ?? item?.quantity);
    const unitRaw = normalizeText(item?.unidade || item?.unit).toUpperCase();
    const unit = unitRaw || null;
    const referencePrice = parseNumeric(item?.valorUnitarioEstimado ?? item?.valorUnitario ?? item?.referencePrice);

    const key = `${description.toLowerCase()}|${quantity}|${unit || ""}|${referencePrice ?? ""}`;
    if (!dedup.has(key)) {
      dedup.set(key, { description, quantity, unit, referencePrice });
    }
  }

  return Array.from(dedup.values());
};

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  const { id } = await params;

  let licitacao = await getBidById(id);
  
  if (!licitacao) {
    return NextResponse.json({ error: "Não encontrado" }, { status: 404 });
  }

  // Se não há bid associado, criar um automaticamente
  if (!licitacao.bid) {
    try {
      const dadosEstruturados = licitacao.dadosEstruturados as any;
      const cabecalho = licitacao.cabecalho as any;
      
      let openDate: Date | undefined;
      if (dadosEstruturados?.dataPublicacao) {
        openDate = new Date(dadosEstruturados.dataPublicacao);
      } else if (dadosEstruturados?.analise?.resumoExecutivo?.dataHoraSessao) {
        openDate = new Date(dadosEstruturados.analise.resumoExecutivo.dataHoraSessao);
      } else if (cabecalho?.dataPublicacao) {
        openDate = new Date(cabecalho.dataPublicacao);
      }
      
      const numeroProcesso = cabecalho?.numeroProcesso || licitacao.numeroProcesso;
      
      const newBid = await prisma.bid.create({
        data: {
          licitacaoId: id,
          orgao: cabecalho?.orgao || licitacao.orgao || "Órgão",
          numeroProcesso: numeroProcesso === "** Não informado" ? undefined : numeroProcesso,
          numeroEdital: cabecalho?.numeroEdital || licitacao.numeroEdital || undefined,
          ano: cabecalho?.ano || licitacao.ano || undefined,
          title: dadosEstruturados?.objeto || cabecalho?.objeto || `Proposta - ${licitacao.numeroEdital || 'S/N'}`,
          description: licitacao.bloco2_objeto || undefined,
          openDate: openDate && !isNaN(openDate.getTime()) ? openDate : undefined,
          organizationId: user.organizationId ?? undefined,
        }
      });

      const bidItems = mapExtractedItemsToBidItems(licitacao);
      if (bidItems.length > 0) {
        await prisma.bidItem.createMany({
          data: bidItems.map((item) => ({
            bidId: newBid.id,
            description: item.description,
            quantity: item.quantity,
            unit: item.unit,
            referencePrice: item.referencePrice,
          })),
        });
      }
      
      // Recarregar a licitação com o novo bid
      licitacao = {
        ...(await prisma.licitacoes.findUnique({
          where: { id },
          include: {
            importJob: { include: { company: true } },
            bid: { include: { bidItem: true, proposal: true, company: true } }
          },
        }))!,
        salaDisputaUrl: licitacao.salaDisputaUrl,
      };
    } catch (bidError) {
      console.error('Erro ao criar Bid automaticamente:', bidError);
    }
  }

  // Se já existe bid mas sem itens, tenta popular a partir dos itens importados da licitação
  if (licitacao && licitacao.bid && (!licitacao.bid.bidItem || licitacao.bid.bidItem.length === 0)) {
    try {
      const bidItems = mapExtractedItemsToBidItems(licitacao);
      if (bidItems.length > 0) {
        await prisma.bidItem.createMany({
          data: bidItems.map((item) => ({
            bidId: licitacao!.bid!.id,
            description: item.description,
            quantity: item.quantity,
            unit: item.unit,
            referencePrice: item.referencePrice,
          })),
        });

        licitacao = {
          ...(await prisma.licitacoes.findUnique({
            where: { id },
            include: {
              importJob: { include: { company: true } },
              bid: { include: { bidItem: true, proposal: true, company: true } }
            },
          }))!,
          salaDisputaUrl: licitacao.salaDisputaUrl,
        };
      }
    } catch (itemsError) {
      console.error('Erro ao criar BidItems:', itemsError);
    }
  }
  
  // Remapeia para o formato legado esperado pelo frontend
  const bidLegacy = licitacao?.bid
    ? (() => {
        const { bidItem, proposal, ...bidRest } = licitacao.bid;
        return { ...bidRest, items: bidItem, proposals: proposal };
      })()
    : licitacao?.bid ?? null;

  return NextResponse.json({ licitacao: licitacao ? { ...licitacao, bid: bidLegacy } : licitacao });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [, permErr] = await requirePermission("canDeleteBids");
    if (permErr) return permErr;
    const { id } = await params;
    
    await prisma.licitacoes.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao deletar licitação:", error);
    return NextResponse.json({ error: "Falha ao deletar" }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [, permErr] = await requirePermission("canEditBids");
    if (permErr) return permErr;
    const { id } = await params;
    const body = await req.json();
    const {
      numeroEdital,
      numeroProcesso,
      dataPublicacao,
      dataSessaoPublica,
      orgao,
      descricao,
      modalidade,
      companyName,
      checklistHabilitacao,
    } = body;

    const parseDateToISO = (value?: string | null) => {
      if (!value || typeof value !== "string") return null;
      const t = value.trim();
      const iso = Date.parse(t);
      if (!Number.isNaN(iso) && /\d{4}-\d{2}-\d{2}T/.test(t)) return new Date(iso).toISOString();
      const m = t.match(/(\d{2})\/(\d{2})\/(\d{4}).*?(\d{1,2})h?(\d{2})?/i);
      if (m) {
        const [_, dd, mm, yyyy, hh, min] = m;
        const H = String(Math.min(parseInt(hh, 10) || 12, 23)).padStart(2, "0");
        const M = String(parseInt(min || "00", 10)).padStart(2, "0");
        return new Date(`${yyyy}-${mm}-${dd}T${H}:${M}:00`).toISOString();
      }
      const dmy = t.match(/(\d{2})\/(\d{2})\/(\d{4})/);
      if (dmy) {
        const [_, dd, mm, yyyy] = dmy;
        return new Date(`${yyyy}-${mm}-${dd}T12:00:00`).toISOString();
      }
      return null;
    };

    // Buscar a licitação, seu bid e importação vinculados
    const licitacao = await prisma.licitacoes.findUnique({
      where: { id },
      include: { bid: true, importJob: true }
    });

    if (!licitacao) {
      return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
    }

    if (!licitacao.bid) {
      return NextResponse.json({ error: "Bid não encontrado" }, { status: 404 });
    }

    const bidUpdate: any = {};
    if (numeroEdital !== undefined) bidUpdate.numeroEdital = numeroEdital || null;
    if (numeroProcesso !== undefined) bidUpdate.numeroProcesso = numeroProcesso || null;
    if (orgao !== undefined) bidUpdate.orgao = orgao || null;
    if (descricao !== undefined) bidUpdate.description = descricao || null;
    if (dataPublicacao !== undefined) {
      const parsed = parseDateToISO(dataPublicacao);
      bidUpdate.openDate = parsed ? new Date(parsed) : null;
    }
    if (dataSessaoPublica !== undefined) {
      const parsed = parseDateToISO(dataSessaoPublica);
      bidUpdate.closeDate = parsed ? new Date(parsed) : null;
    }

    const licitacaoUpdate: any = {};
    if (numeroEdital !== undefined) licitacaoUpdate.numeroEdital = numeroEdital || null;
    if (numeroProcesso !== undefined) licitacaoUpdate.numeroProcesso = numeroProcesso || null;
    if (orgao !== undefined) licitacaoUpdate.orgao = orgao || null;
    if (descricao !== undefined) licitacaoUpdate.bloco2_objeto = descricao || null;
    if (checklistHabilitacao !== undefined) licitacaoUpdate.checklistHabilitacao = checklistHabilitacao;

    const cabecalhoAtual =
      licitacao.cabecalho && typeof licitacao.cabecalho === "object"
        ? (licitacao.cabecalho as any)
        : {};
    const cabecalhoUpdate: any = { ...cabecalhoAtual };
    let hasCabecalhoUpdates = false;

    if (modalidade !== undefined) {
      cabecalhoUpdate.modalidade = modalidade || null;
      hasCabecalhoUpdates = true;
    }
    if (orgao !== undefined) {
      cabecalhoUpdate.orgao = orgao || null;
      hasCabecalhoUpdates = true;
    }
    if (numeroProcesso !== undefined) {
      cabecalhoUpdate.numeroProcesso = numeroProcesso || null;
      hasCabecalhoUpdates = true;
    }
    if (numeroEdital !== undefined) {
      cabecalhoUpdate.numeroEdital = numeroEdital || null;
      hasCabecalhoUpdates = true;
    }
    if (dataPublicacao !== undefined) {
      cabecalhoUpdate.dataPublicacao = dataPublicacao || null;
      hasCabecalhoUpdates = true;
    }
    if (dataSessaoPublica !== undefined) {
      cabecalhoUpdate.dataHorarioSessao = dataSessaoPublica || null;
      hasCabecalhoUpdates = true;
    }
    if (hasCabecalhoUpdates) {
      licitacaoUpdate.cabecalho = cabecalhoUpdate;
    }

    const importJobUpdate: any = {};
    if (numeroEdital !== undefined) importJobUpdate.numeroEdital = numeroEdital || null;
    if (numeroProcesso !== undefined) importJobUpdate.numeroProcesso = numeroProcesso || null;
    if (orgao !== undefined) importJobUpdate.orgao = orgao || null;

    if (companyName !== undefined) {
      const trimmed = typeof companyName === "string" ? companyName.trim() : "";
      if (!trimmed) {
        bidUpdate.companyId = null;
        importJobUpdate.companyId = null;
      } else {
        const existingCompany = await prisma.company.findFirst({
          where: { name: trimmed },
          select: { id: true },
        });

        if (existingCompany) {
          bidUpdate.companyId = existingCompany.id;
          importJobUpdate.companyId = existingCompany.id;
        } else {
          const createdCompany = await prisma.company.create({
            data: { name: trimmed },
            select: { id: true },
          });
          bidUpdate.companyId = createdCompany.id;
          importJobUpdate.companyId = createdCompany.id;
        }
      }
    }

    await prisma.$transaction(async (tx) => {
      if (Object.keys(bidUpdate).length > 0) {
        await tx.bid.update({
          where: { id: licitacao.bid!.id },
          data: bidUpdate,
        });
      }

      if (Object.keys(licitacaoUpdate).length > 0) {
        await tx.licitacoes.update({
          where: { id },
          data: licitacaoUpdate,
        });
      }

      if (licitacao.importJob && Object.keys(importJobUpdate).length > 0) {
        await tx.importJob.update({
          where: { id: licitacao.importJob.id },
          data: importJobUpdate,
        });
      }
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("Erro ao atualizar bid:", error);
    // Erros comuns do Prisma
    if (error?.message?.includes("Unknown argument") || error?.message?.includes("Unknown field")) {
      return NextResponse.json(
        { error: "Campo não existe no banco de dados. Execute a migration do Prisma." },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Falha ao atualizar" }, { status: 500 });
  }
}

/**
 * POST /api/portal-alertas/importar
 *
 * Converte um PortalAlerta em Bid + Licitacoes + BidItems
 * com todos os dados já preenchidos.
 *
 * Body: { id: string }  // ID do PortalAlerta
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canCreateBids");
  if (err) return err;
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({})) as { id?: string };
  if (!body.id) {
    return NextResponse.json({ error: "id é obrigatório" }, { status: 400 });
  }

  // Verificar limite do plano
  const org = await prisma.organization.findUnique({ where: { id: user.organizationId } });
  if (org) {
    const count = await prisma.bid.count({ where: { organizationId: user.organizationId } });
    if (count >= org.maxBids) {
      return NextResponse.json(
        { error: `Limite de ${org.maxBids} licitações atingido. Faça upgrade do plano.` },
        { status: 403 }
      );
    }
  }

  const alerta = await prisma.portalAlerta.findFirst({
    where: { id: body.id, organizationId: user.organizationId },
    include: { portalScraperConfig: { select: { nome: true, plataforma: true } } },
  });
  if (!alerta) {
    return NextResponse.json({ error: "Alerta não encontrado" }, { status: 404 });
  }

  // Normalizar itens/lotes do alerta
  let itensArray: { descricao: string; quantidade?: number; valorUnitario?: number }[] = [];
  const alertaAny = alerta as any;
  if (alertaAny.itens) {
    if (Array.isArray(alertaAny.itens)) {
      itensArray = alertaAny.itens as typeof itensArray;
    } else if (typeof alertaAny.itens === "string") {
      try { itensArray = JSON.parse(alertaAny.itens); } catch { /* ignore */ }
    }
  }

  // Extrair número do processo do externalId (ex: "13303" → "13.303")
  const externalId = alerta.portalExternalId ?? "";

  // Criar Licitacoes (registro base de dados extraídos)
  const licitacao = await prisma.licitacoes.create({
    data: {
      orgao: alerta.orgaoNome,
      numeroProcesso: externalId,
      bloco2_objeto: alerta.objeto,
      itensExtraidos: itensArray.length > 0 ? itensArray : undefined,
      cabecalho: {
        fonte: alerta.portalScraperConfig?.plataforma ?? "PORTAL",
        nomePortal: alerta.portalScraperConfig?.nome ?? "",
        urlPortal: alerta.urlPortal,
        urlEdital: alerta.urlEdital,
        dataPublicacao: alerta.dataPublicacao,
        dataEncerramento: alerta.dataEncerramentoProposta,
        valorEstimado: alerta.valorEstimado,
        modalidade: alerta.modalidade,
        keyword: alerta.keyword,
      },
    },
  });

  // Criar Bid ligado à Licitacoes
  const bid = await prisma.bid.create({
    data: {
      licitacaoId: licitacao.id,
      organizationId: user.organizationId,
      orgao: alerta.orgaoNome,
      numeroProcesso: externalId || undefined,
      title: alerta.objeto.slice(0, 200),
      openDate: alerta.dataPublicacao ? new Date(alerta.dataPublicacao) : undefined,
      closeDate: alerta.dataEncerramentoProposta ? new Date(alerta.dataEncerramentoProposta) : undefined,
    },
  });

  // Criar BidItems para cada lote
  if (itensArray.length > 0) {
    await prisma.bidItem.createMany({
      data: itensArray.map((item) => ({
        bidId: bid.id,
        description: item.descricao,
        quantity: item.quantidade ?? 1,
        unit: "UN",
        referencePrice: item.valorUnitario ?? null,
      })),
    });
  }

  // Marcar alerta como importado
  await prisma.portalAlerta.update({
    where: { id: body.id },
    data: { isRead: true, isImported: true },
  });

  await createAuditLog({
    userId: user.id,
    organizationId: user.organizationId,
    action: "BID_CREATED",
    entityType: "Bid",
    entityId: bid.id,
    description: `Licitação importada do portal ${alerta.portalScraperConfig?.plataforma ?? ""}: ${alerta.objeto.slice(0, 80)}`,
  });

  return NextResponse.json({ ok: true, bidId: bid.id, licitacaoId: licitacao.id, itensImportados: itensArray.length });
}

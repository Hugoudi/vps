/**
 * POST /api/bids/[id]/relink-edital
 *
 * Repara a ligação entre um Bid e o edital importado.
 *
 * Problema: o confirm do ImportJob cria uma Licitacoes nova via upsert
 * { where: { importJobId } }, mas o Bid já apontava para uma Licitacoes
 * vazia (sem importJobId). Os dados ficam em dois registros separados.
 *
 * Solução: copia todos os campos de conteúdo da Licitacoes do ImportJob
 * para a Licitacoes do Bid, seta importJobId, atualiza ImportJob.licitacaoId,
 * e deleta a Licitacoes duplicada/órfã.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CONTENT_FIELDS = [
  "cabecalho", "parecerCompleto", "resumoExecutivo", "pontosCriticos",
  "estruturaProposta", "documentosHabilitacao", "cronograma", "analiseJuridica",
  "estrategiaRecomendada", "bloco1_identificacao", "bloco2_objeto",
  "bloco3_habilitacao_juridica", "bloco4_qualificacao_economica",
  "bloco5_qualificacao_tecnica", "bloco6_sancoes", "bloco7_pagamento",
  "bloco8_alertas", "resumoCompleto", "itensExtraidos", "dadosEstruturados",
  "orgao", "numeroEdital", "numeroProcesso", "ano",
] as const;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const [user, err] = await requirePermission("canCreateBids");
  if (err) return err;

  const { id: licitacaoId } = await params;

  // 1. Carrega a Licitacoes atual do Bid
  const licitacao = await prisma.licitacoes.findUnique({
    where: { id: licitacaoId },
    include: { importJob: true },
  });

  if (!licitacao) {
    return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
  }

  // Se já tem importJobId e tem conteúdo — tudo certo
  const jaTemConteudo = CONTENT_FIELDS.some((f) => {
    const v = (licitacao as any)[f];
    return v !== null && v !== undefined && v !== "";
  });

  if (licitacao.importJobId && jaTemConteudo) {
    return NextResponse.json({ ok: true, msg: "Licitação já está corretamente vinculada e tem conteúdo." });
  }

  // 2. Procura ImportJob órfão para esta org — cuja Licitacoes tem conteúdo mas sem Bid
  const body = await req.json().catch(() => ({})) as { importJobId?: string };
  const jobIdHint = body.importJobId ?? null;

  let sourceJobId: string | null = null;
  let sourceLicitacaoId: string | null = null;

  if (jobIdHint) {
    // Caller especificou qual ImportJob usar
    const job = await prisma.importJob.findUnique({
      where: { id: jobIdHint },
      include: { Licitacoes: true },
    });
    if (job?.Licitacoes) {
      sourceJobId = job.id;
      sourceLicitacaoId = job.Licitacoes.id;
    }
  } else {
    // Auto-descobrir: ImportJob da org sem Bid vinculado ao Licitacoes dele
    const candidatos = await prisma.importJob.findMany({
      where: {
        organizationId: user.organizationId,
        Licitacoes: {
          bid: null, // sem Bid vinculado
        },
      },
      include: {
        Licitacoes: true,
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    // Prefere o que tem mais conteúdo
    const comConteudo = candidatos.filter((j) => {
      const l = j.Licitacoes;
      if (!l) return false;
      return CONTENT_FIELDS.some((f) => {
        const v = (l as any)[f];
        return v !== null && v !== undefined && v !== "";
      });
    });

    if (comConteudo.length > 0) {
      sourceJobId = comConteudo[0].id;
      sourceLicitacaoId = comConteudo[0].Licitacoes!.id;
    }
  }

  if (!sourceJobId || !sourceLicitacaoId) {
    return NextResponse.json({
      error: "Não foi encontrado nenhum edital importado sem ligação para esta organização. Importe o edital primeiro em /imports.",
      candidatos: await prisma.importJob.count({ where: { organizationId: user.organizationId } }),
    }, { status: 404 });
  }

  // 3. Carrega a Licitacoes fonte (com os dados do edital)
  const fonte = await prisma.licitacoes.findUnique({
    where: { id: sourceLicitacaoId },
  });

  if (!fonte) {
    return NextResponse.json({ error: "Licitação fonte não encontrada" }, { status: 404 });
  }

  // 4. Merge: copia campos de conteúdo da fonte → destino
  const updateData: Record<string, unknown> = { importJobId: sourceJobId };
  for (const field of CONTENT_FIELDS) {
    const val = (fonte as any)[field];
    if (val !== null && val !== undefined && val !== "") {
      updateData[field] = val;
    }
  }

  await prisma.$transaction([
    // Atualiza a Licitacoes destino com o conteúdo e a ligação
    prisma.licitacoes.update({
      where: { id: licitacaoId },
      data: updateData,
    }),
    // Aponta o ImportJob para a Licitacoes correta
    prisma.importJob.update({
      where: { id: sourceJobId },
      data: { licitacaoId },
    }),
  ]);

  // 5. Remove a Licitacoes duplicada (órfã) se diferente do destino
  if (sourceLicitacaoId !== licitacaoId) {
    // Garante que não há Bid apontando para ela
    const bidOnFonte = await prisma.bid.findFirst({ where: { licitacaoId: sourceLicitacaoId } });
    if (!bidOnFonte) {
      await prisma.licitacoes.delete({ where: { id: sourceLicitacaoId } }).catch(() => null);
    }
  }

  return NextResponse.json({
    ok:               true,
    licitacaoId,
    importJobId:      sourceJobId,
    camposCopados:    Object.keys(updateData).filter((k) => k !== "importJobId"),
    msg:              "Edital re-vinculado com sucesso. Recarregue a página para ver os dados.",
  });
}

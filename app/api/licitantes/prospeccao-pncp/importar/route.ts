/**
 * POST /api/licitantes/prospeccao-pncp/importar
 *
 * Importa uma homologação/contrato do PNCP para o sistema como um Bid.
 * Body: { compraKey?: string; numeroControlePNCP?: string }
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";

export const runtime = "nodejs";

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";
const PNCP_INTERNO  = "https://pncp.gov.br/api/pncp/v1";

async function pncpGet(url: string) {
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return null;
    return r.json().catch(() => null);
  } catch {
    return null;
  }
}

function parseCompraKey(key: string): { cnpj: string; seq: string; ano: string; tipo: number } | null {
  const m = key.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], tipo: parseInt(m[2], 10), seq: String(parseInt(m[3], 10)), ano: m[4] };
}

export async function POST(req: NextRequest) {
  try {
    const [user, permErr] = await requirePermission("canCreateBids");
    if (permErr) return permErr;

    const body = await req.json().catch(() => ({}));
    const compraKey = body.compraKey ?? "";
    const numeroControlePNCP = body.numeroControlePNCP ?? "";

    if (!compraKey && !numeroControlePNCP) {
      return NextResponse.json({ error: "compraKey ou numeroControlePNCP obrigatório" }, { status: 400 });
    }

    const key = compraKey || numeroControlePNCP;
    const parsed = parseCompraKey(key);
    if (!parsed) {
      return NextResponse.json({ error: "Chave inválida. Formato: CNPJ-1-SEQ/ANO" }, { status: 400 });
    }

    // Evita duplicata
    if (user.organizationId) {
      const existente = await prisma.bid.findFirst({
        where: { organizationId: user.organizationId, pncpCompraKey: key },
      });
      if (existente) {
        return NextResponse.json({
          id: existente.licitacaoId,
          bidId: existente.id,
          message: "Já importado",
          alreadyExists: true,
        });
      }
    }

    // ── Busca dados do PNCP ──────────────────────────────────────────────────
    const { cnpj, seq, ano, tipo } = parsed;
    let cnpjCompra = cnpj, seqCompra = seq, anoCompra = ano;
    let contratoRaw: any = null;

    if (tipo === 2) {
      contratoRaw = await pncpGet(`${PNCP_INTERNO}/orgaos/${cnpj}/contratos/${ano}/${seq}`);
      if (contratoRaw?.numeroControlePncpCompra) {
        const p = parseCompraKey(contratoRaw.numeroControlePncpCompra);
        if (p) { cnpjCompra = p.cnpj; seqCompra = p.seq; anoCompra = p.ano; }
      }
    }

    const baseCompra  = `${PNCP_CONSULTA}/orgaos/${cnpjCompra}/compras/${anoCompra}/${seqCompra}`;
    const baseInterno = `${PNCP_INTERNO}/orgaos/${cnpjCompra}/compras/${anoCompra}/${seqCompra}`;

    const compra = await pncpGet(baseCompra);
    const itensRaw = compra ? await pncpGet(`${baseInterno}/itens`) : null;
    const itens: any[] = Array.isArray(itensRaw) ? itensRaw : (itensRaw?.data ?? itensRaw?.content ?? []);

    // Resultados por item
    const resultadosMap = new Map<number, any[]>();
    if (itens.length > 0) {
      await Promise.all(
        itens.map(async (it) => {
          const res = await pncpGet(`${baseInterno}/itens/${it.numeroItem}/resultados`);
          const lista: any[] = Array.isArray(res) ? res : (res?.data ?? res?.content ?? []);
          resultadosMap.set(it.numeroItem, lista);
        })
      );
    }

    // ── Montar dados para importação ─────────────────────────────────────────
    const orgaoNome = compra?.orgaoEntidade?.razaoSocial ?? contratoRaw?.orgaoEntidade?.razaoSocial ?? "Órgão não informado";
    const objeto    = compra?.objeto ?? contratoRaw?.objetoContrato ?? "";
    const processo  = compra?.numeroProcesso ?? contratoRaw?.processo ?? null;
    const modalidade = compra?.modalidadeCompra?.nome ?? compra?.modalidadeCompraNome ?? null;
    const valorEstimado = compra?.valorEstimado ?? contratoRaw?.valorGlobal ?? null;
    const dataAbertura  = compra?.dataAberturaProposta ? new Date(compra.dataAberturaProposta) : null;
    const dataEncerramento = compra?.dataEncerramentoProposta ? new Date(compra.dataEncerramentoProposta) : null;
    const srp = compra?.srp ?? false;

    const itensHomolog = itens.map((it) => {
      const resultados = resultadosMap.get(it.numeroItem) ?? [];
      const vencedor = resultados.find((r) => r.situacaoCompraItemResultadoNome === "Aceito e Habilitado") ?? resultados[0] ?? null;
      return {
        numeroItem:    it.numeroItem,
        descricao:     it.descricao ?? "",
        quantidade:    it.quantidade ?? 0,
        unidade:       it.unidadeMedida ?? "UN",
        valorUnitario: it.valorUnitarioEstimado ?? null,
        valorTotal:    it.valorTotal ?? null,
        vencedor: vencedor ? {
          cnpj:          vencedor.niFornecedor ?? null,
          nome:          vencedor.nomeRazaoSocialFornecedor ?? null,
          valorUnitario: vencedor.valorUnitarioHomologado ?? null,
          valorTotal:    vencedor.valorTotalHomologado ?? null,
          situacao:      vencedor.situacaoCompraItemResultadoNome ?? null,
        } : null,
      };
    });

    const valorHomologado = itensHomolog.reduce((sum, it) => sum + (it.vencedor?.valorTotal ?? 0), 0) || valorEstimado || 0;

    // ── Cria Licitacoes + Bid ───────────────────────────────────────────────
    const licitacao = await prisma.licitacoes.create({
      data: {
        orgao:           orgaoNome,
        numeroProcesso:  processo,
        numeroEdital:    compra?.numeroCompra ?? null,
        ano:             compra?.anoCompra ? parseInt(String(compra.anoCompra), 10) : (anoCompra ? parseInt(anoCompra, 10) : null),
        cabecalho:       compra ?? contratoRaw ?? {},
        itensExtraidos:  itensHomolog,
      },
    });

    const bid = await prisma.bid.create({
      data: {
        licitacaoId:     licitacao.id,
        orgao:           orgaoNome,
        numeroProcesso:  processo,
        numeroEdital:    compra?.numeroCompra ?? null,
        ano:             compra?.anoCompra ? parseInt(String(compra.anoCompra), 10) : (anoCompra ? parseInt(anoCompra, 10) : null),
        title:           `${modalidade ?? "Licitação"} - ${orgaoNome}`.slice(0, 120),
        description:     objeto,
        openDate:        dataAbertura,
        closeDate:       dataEncerramento,
        organizationId:  user.organizationId ?? null,
        // bidStatus usa default do Prisma (null inicialmente)
        pncpCompraKey:   key,
        pncpControle:    numeroControlePNCP || null,
        valorHomologado: valorHomologado > 0 ? valorHomologado : null,
        dataHomologacao: dataEncerramento,
        srp,
        itensHomologJson: itensHomolog,
        pncpSyncedAt:    new Date(),
        bidItem: {
          create: itensHomolog.map((it) => ({
            description: it.descricao,
            quantity:    it.quantidade ?? 1,
            unit:        it.unidade ?? "UN",
            referencePrice: it.valorUnitario ?? it.vencedor?.valorUnitario ?? null,
          })),
        },
      },
    });

    await createAuditLog({
      userId: user.id,
      organizationId: user.organizationId ?? undefined,
      action: "BID_IMPORTED_PNCP",
      entityType: "Bid",
      entityId: bid.id,
      description: `Importado do PNCP: ${key}`,
    });

    return NextResponse.json({
      id: licitacao.id,
      bidId: bid.id,
      message: "Importado com sucesso",
      alreadyExists: false,
    }, { status: 201 });

  } catch (error) {
    console.error("[importar-pncp] erro:", error);
    return NextResponse.json({ error: "Falha ao importar do PNCP" }, { status: 500 });
  }
}

/**
 * POST /api/homologacoes/importar
 *
 * Importa uma homologação do PNCP como Bid(HOMOLOGADO) + BidItems + Proposal(HOMOLOGADA)
 * na organização do usuário autenticado.
 *
 * Body: { compraKey: "CNPJ-1-SEQ/ANO" }
 * Retorna: { bidId, licitacaoId, proposalId, created: true|false (false = já existia) }
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";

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

function parseCompraKey(key: string): { cnpj: string; seq: string; ano: string } | null {
  const m = key.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: String(parseInt(m[2], 10)), ano: m[3] };
}

function fmtCnpj(cnpj: string) {
  return cnpj.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}

/** Extrai um nome curto e amigável da empresa (2-3 primeiras palavras, sem sufixos jurídicos) */
function nomeCurtoEmpresa(nomeCompleto: string | null): string | null {
  if (!nomeCompleto) return null;
  const semSufixos = nomeCompleto
    .replace(/\s*(LTDA|Ltda|ltda|LTDA\.|S\/A|S\.A\.|S\.A|ME|EPP|SA|EI|EIRELI|SS)\b\.?/gi, "")
    .replace(/\s*-\s*$/g, "")
    .trim();
  const palavras = semSufixos.split(/\s+/).filter((w) => w.length > 1);
  if (palavras.length === 0) return nomeCompleto;
  if (palavras.length <= 3) return palavras.join(" ");
  return palavras.slice(0, 3).join(" ");
}

export async function POST(req: NextRequest) {
  const [session, err] = await requirePermission("canViewBids");
  if (err) return err;

  const body = await req.json().catch(() => ({}));
  const compraKey: string = body.compraKey ?? "";

  if (!compraKey) {
    return NextResponse.json({ error: "compraKey obrigatório" }, { status: 400 });
  }

  const parsed = parseCompraKey(compraKey);
  if (!parsed) {
    return NextResponse.json({ error: "compraKey inválido. Formato: CNPJ-1-SEQ/ANO" }, { status: 400 });
  }

  const orgId = session.organizationId;
  if (!orgId) return NextResponse.json({ error: "Organização não encontrada" }, { status: 403 });

  // ── Verificar se já foi importado ──────────────────────────────────────────
  const existente = await prisma.bid.findFirst({
    where: { organizationId: orgId, pncpCompraKey: compraKey },
    select: { id: true, proposal: { select: { id: true } } },
  });
  if (existente) {
    return NextResponse.json({
      bidId:      existente.id,
      proposalId: existente.proposal[0]?.id ?? null,
      created:    false,
      message:    "Esta homologação já foi importada",
    });
  }

  // ── Buscar dados do PNCP ───────────────────────────────────────────────────
  const { cnpj, seq, ano } = parsed;
  const compra = await pncpGet(`${PNCP_CONSULTA}/orgaos/${cnpj}/compras/${ano}/${seq}`);
  if (!compra) {
    return NextResponse.json({ error: "Compra não encontrada no PNCP" }, { status: 404 });
  }

  // Itens com vencedores
  const itensRaw = await pncpGet(`${PNCP_INTERNO}/orgaos/${cnpj}/compras/${ano}/${seq}/itens`);
  const itens: any[] = Array.isArray(itensRaw) ? itensRaw : [];

  // Buscar vencedores de todos os itens
  const itensComVencedor = await Promise.all(
    itens.map(async (it) => {
      const res = await pncpGet(`${PNCP_INTERNO}/orgaos/${cnpj}/compras/${ano}/${seq}/itens/${it.numeroItem}/resultados`);
      const lista: any[] = Array.isArray(res) ? res : [];
      const vencedor = lista.find((r) => r.situacaoCompraItemResultadoNome === "Aceito e Habilitado") ?? lista[0] ?? null;
      return { ...it, vencedor };
    })
  );

  // CNPJ do vencedor (nossa empresa) — do primeiro item com resultado
  const cnpjVencedor = itensComVencedor.find((it) => it.vencedor?.niFornecedor)?.vencedor?.niFornecedor ?? null;
  const nomeVencedor = itensComVencedor.find((it) => it.vencedor?.nomeRazaoSocialFornecedor)?.vencedor?.nomeRazaoSocialFornecedor ?? null;
  const valorHomologado: number = compra.valorTotalHomologado ?? compra.valorTotalEstimado ?? 0;
  const dataHomologacao = compra.dataAberturaProposta ? new Date(compra.dataAberturaProposta) : new Date();

  // Detectar se é contratação direta/dispensa (não licitação competitiva)
  const modalidadeNome = (compra.modalidadeNome ?? "").toLowerCase();
  const isDispensa =
    modalidadeNome.includes("dispensa") ||
    modalidadeNome.includes("contratação direta") ||
    modalidadeNome.includes("contratacao direta") ||
    modalidadeNome.includes("inexigibilidade");
  const bidStatus = isDispensa ? "DISPENSA" : "HOMOLOGADO";

  // Datas de vigência (do primeiro contrato já publicado, se existir)
  // default: 12 meses a partir de hoje
  const dataInicio = new Date();
  const dataFim    = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

  // ── Criar no banco em transação ────────────────────────────────────────────
  const result = await prisma.$transaction(async (tx: any) => {
    // 1. Licitacoes (documento base obrigatório para Bid)
    const licitacao = await tx.licitacoes.create({
      data: {
        cabecalho: {
          fonte:          "PNCP",
          compraKey,
          numeroControle: compra.numeroControlePNCP,
          modalidade:     compra.modalidadeNome,
          srp:            compra.srp ?? false,
        },
        numeroEdital:   compra.numeroCompra ?? compra.processo ?? null,
        numeroProcesso: compra.processo ?? null,
        orgao:          compra.orgaoEntidade?.razaoSocial ?? compra.unidadeOrgao?.nomeUnidade ?? null,
        ano:            parseInt(ano),
      },
    });

    // 1.5 Company — busca existente pelo CNPJ ou cria automaticamente
    let companyId: string | undefined = undefined;
    if (cnpjVencedor) {
      const company = await tx.company.upsert({
        where: { cnpj_organizationId: { cnpj: cnpjVencedor, organizationId: orgId } },
        update: {}, // mantém dados manuais do usuário intactos
        create: {
          name: nomeVencedor || "Empresa sem nome",
          cnpj: cnpjVencedor,
          organizationId: orgId,
          isActive: true,
        },
      });
      companyId = company.id;

      // Atualiza o nome da organização para o nome curto da empresa (experiência do usuário)
      const org = await tx.organization.findUnique({ where: { id: orgId }, select: { name: true } });
      if (org && (org.name.startsWith("Empresa ") || org.name === "Minha Organização" || !org.name.trim())) {
        await tx.organization.update({
          where: { id: orgId },
          data: { name: nomeCurtoEmpresa(nomeVencedor) || company.name },
        });
      }
    }

    // 2. Bid
    const bid = await tx.bid.create({
      data: {
        organizationId:  orgId,
        licitacaoId:     licitacao.id,
        companyId:       companyId ?? null,
        orgao:           compra.orgaoEntidade?.razaoSocial ?? compra.unidadeOrgao?.municipioNome ?? "Órgão PNCP",
        numeroProcesso:  compra.processo ?? null,
        numeroEdital:    compra.numeroCompra ?? null,
        ano:             parseInt(ano),
        title:           compra.objetoCompra?.substring(0, 200) ?? "Contrato PNCP",
        description:     compra.objetoCompra ?? null,
        openDate:        compra.dataAberturaProposta ? new Date(compra.dataAberturaProposta) : null,
        closeDate:       compra.dataEncerramentoProposta ? new Date(compra.dataEncerramentoProposta) : null,
        // Campos PNCP
        bidStatus:       bidStatus,
        pncpCompraKey:   compraKey,
        pncpControle:    compra.numeroControlePNCP ?? null,
        cnpjVencedor:    cnpjVencedor,
        valorHomologado: valorHomologado,
        dataHomologacao: dataHomologacao,
        srp:             compra.srp ?? false,
        itensHomologJson: itensComVencedor,
        pncpSyncedAt:    new Date(),
      },
    });

    // 3. BidItems (itens da licitação)
    const bidItems = await Promise.all(
      itensComVencedor.map((it) =>
        tx.bidItem.create({
          data: {
            bidId:          bid.id,
            description:    it.descricao ?? `Item ${it.numeroItem}`,
            quantity:       it.vencedor?.quantidadeHomologada ?? it.quantidade ?? 1,
            unit:           it.unidadeMedida ?? null,
            referencePrice: it.vencedor?.valorUnitarioHomologado ?? it.valorUnitarioEstimado ?? null,
          },
        })
      )
    );

    // 4. Proposal (proposta vencedora)
    const proposal = await tx.proposal.create({
      data: {
        bidId:  bid.id,
        status: "HOMOLOGADA",
      },
    });

    return { bid, licitacao, proposal, bidItems };
  });

  return NextResponse.json({
    bidId:       result.bid.id,
    licitacaoId: result.licitacao.id,
    proposalId:  result.proposal.id,
    totalItens:  result.bidItems.length,
    created:     true,
    orgao:       compra.orgaoEntidade?.razaoSocial ?? null,
    objeto:      compra.objetoCompra?.substring(0, 100) ?? null,
    valorHomologado,
    cnpjVencedor:  cnpjVencedor ? fmtCnpj(cnpjVencedor) : null,
    nomeVencedor,
    urlBid:      `/bids/${result.bid.id}`,
    bidStatus,
    isDispensa,
  });
}

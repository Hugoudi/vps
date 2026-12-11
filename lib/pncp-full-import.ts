/**
 * lib/pncp-full-import.ts
 *
 * Importa a movimentação COMPLETA de uma compra no PNCP:
 *   1. Homologação → Bid + BidItems + Proposal(HOMOLOGADA)
 *   2. ATA/Contrato publicado → Ata + AtaItems  (se existir)
 *   3. Empenhos → Commitment  (se existirem)
 *
 * Reutiliza a mesma lógica do cron pncp-sync, mas sem enviar emails.
 */

import { prisma } from "./db";

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";
const PNCP_INTERNO  = "https://pncp.gov.br/api/pncp/v1";

async function pncpGet(url: string): Promise<any> {
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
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

export interface FullImportResult {
  compraKey: string;
  status: "importado" | "existente" | "erro";
  bidId?: string;
  proposalId?: string;
  ataId?: string;
  commitmentsCriados: number;
  error?: string;
}

function delay(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

/**
 * Importa uma movimentação completa do PNCP para a organização.
 */
export async function importarMovimentacaoFull(
  compraKey: string,
  orgId: string,
  companyId: string,
  userId?: string,
  cnpjLimpo?: string,
  contratoControlePNCP?: string,
): Promise<FullImportResult> {
  const base: FullImportResult = {
    compraKey,
    status: "erro",
    commitmentsCriados: 0,
  };

  if (!compraKey) {
    base.error = "compraKey vazio";
    return base;
  }

  const parsed = parseCompraKey(compraKey);
  if (!parsed) {
    base.error = "compraKey inválido";
    return base;
  }

  const { cnpj, seq, ano } = parsed;
  const fornecedorCnpj = cnpjLimpo ?? "";

  // ── 1. Verificar duplicata ────────────────────────────────────────────────
  const existente = await prisma.bid.findFirst({
    where: { organizationId: orgId, pncpCompraKey: compraKey },
    include: { proposal: { include: { ata: { include: { commitment: { select: { numero: true } } } } } }, bidItem: true },
  });

  if (existente) {
    // Sincronizar ATA/empenhos pendentes para o existente
    const syncResult = await sincronizarAtaEEmpenhos(existente, cnpj, seq, ano, orgId, fornecedorCnpj);
    return {
      compraKey,
      status: "existente",
      bidId: existente.id,
      proposalId: existente.proposal[0]?.id,
      ataId: syncResult.ataId,
      commitmentsCriados: syncResult.commitmentsCriados,
    };
  }

  // ── 2. Buscar dados da compra ─────────────────────────────────────────────
  const compra = await pncpGet(`${PNCP_CONSULTA}/orgaos/${cnpj}/compras/${ano}/${seq}`);
  if (!compra) {
    base.error = "Compra não encontrada no PNCP";
    return base;
  }

  // Itens com vencedores — filtra apenas itens homologados (ignora desertos, cancelados, etc)
  // Pagina até 10 páginas de 50 itens para garantir que todos sejam buscados
  const itensBase = `${PNCP_INTERNO}/orgaos/${cnpj}/compras/${ano}/${seq}/itens`;
  const itens: any[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const pageRaw = await pncpGet(`${itensBase}?pagina=${pagina}&tamanhoPagina=50`);
    const pageItems: any[] = Array.isArray(pageRaw) ? pageRaw : (pageRaw?.data ?? []);
    if (pageItems.length === 0) break;
    itens.push(...pageItems.filter(
      (it) => it.situacaoCompraItemNome === "Homologado" || it.temResultado === true
    ));
    if (pageItems.length < 50) break;
  }

  const itensComVencedor = await Promise.all(
    itens.map(async (it) => {
      const res = await pncpGet(`${PNCP_INTERNO}/orgaos/${cnpj}/compras/${ano}/${seq}/itens/${it.numeroItem}/resultados`);
      const lista: any[] = Array.isArray(res) ? res : [];
      const vencedor = lista.find((r) => {
        if (!fornecedorCnpj) return r.situacaoCompraItemResultadoNome === "Aceito e Habilitado";
        return r.niFornecedor?.replace(/\D/g, "") === fornecedorCnpj;
      }) ?? lista[0] ?? null;

      // Calcula valor unitário homologado a partir do total e quantidade
      const valorUnitarioHomologado = vencedor?.valorTotalHomologado != null && vencedor?.quantidadeHomologada > 0
        ? vencedor.valorTotalHomologado / vencedor.quantidadeHomologada
        : null;

      return {
        ...it,
        vencedor: vencedor ? {
          ...vencedor,
          valorUnitarioHomologado,
        } : null,
      };
    })
  );

  // Soma o valor real homologado dos itens com vencedor (mais preciso que compra.valorTotalHomologado)
  const valorHomologado: number = itensComVencedor.reduce(
    (s, it) => s + (it.vencedor?.valorTotalHomologado ?? 0), 0
  ) || (compra.valorTotalHomologado ?? compra.valorTotalEstimado ?? 0);

  // Data de homologação: usa a data do resultado do primeiro item vencedor, ou data de assinatura do contrato
  const dataHomologacao = itensComVencedor.find((it) => it.vencedor?.dataResultado)
    ? new Date(itensComVencedor.find((it) => it.vencedor?.dataResultado)!.vencedor.dataResultado)
    : new Date();

  // Nome do fornecedor vencedor (extraído do resultado do primeiro item com vencedor)
  const nomeFornecedorVencedor = itensComVencedor.find((it) => it.vencedor?.nomeRazaoSocialFornecedor)?.vencedor?.nomeRazaoSocialFornecedor ?? null;

  // Desconto médio ponderado pelos itens com vencedor
  const itensComDesconto = itensComVencedor.filter((it) => it.vencedor?.percentualDesconto != null && it.vencedor?.valorTotalHomologado > 0);
  const valorTotalHomologadoItens = itensComDesconto.reduce((s, it) => s + it.vencedor.valorTotalHomologado, 0);
  const descontoMedio = valorTotalHomologadoItens > 0
    ? itensComDesconto.reduce((s, it) => s + (it.vencedor.percentualDesconto * it.vencedor.valorTotalHomologado), 0) / valorTotalHomologadoItens
    : null;

  const modalidadeNome = (compra.modalidadeNome ?? "").toLowerCase();
  const isDispensa =
    modalidadeNome.includes("dispensa") ||
    modalidadeNome.includes("contratação direta") ||
    modalidadeNome.includes("contratacao direta") ||
    modalidadeNome.includes("inexigibilidade");
  const bidStatus = isDispensa ? "DISPENSA" : "HOMOLOGADO";

  // ── 3. Criar no banco em transação ─────────────────────────────────────
  const created = await prisma.$transaction(async (tx: any) => {
    const licitacao = await tx.licitacoes.create({
      data: {
        cabecalho: {
          fonte: "PNCP_FULL_IMPORT",
          compraKey,
          numeroControle: compra.numeroControlePNCP,
          modalidade: compra.modalidadeNome,
          srp: compra.srp ?? false,
          nomeFornecedorVencedor,
          descontoMedio,
          totalItensHomologados: itensComVencedor.filter((it) => it.vencedor).length,
        },
        numeroEdital: compra.numeroCompra ?? compra.processo ?? null,
        numeroProcesso: compra.processo ?? null,
        orgao: compra.orgaoEntidade?.razaoSocial ?? compra.unidadeOrgao?.nomeUnidade ?? null,
        ano: parseInt(ano),
      },
    });

    const bid = await tx.bid.create({
      data: {
        organizationId: orgId,
        licitacaoId: licitacao.id,
        companyId: companyId ?? null,
        orgao: compra.orgaoEntidade?.razaoSocial ?? compra.unidadeOrgao?.municipioNome ?? "Órgão PNCP",
        numeroProcesso: compra.processo ?? null,
        numeroEdital: compra.numeroCompra ?? null,
        ano: parseInt(ano),
        title: compra.objetoCompra?.substring(0, 200) ?? "Contrato PNCP",
        description: compra.objetoCompra ?? null,
        openDate: compra.dataAberturaProposta ? new Date(compra.dataAberturaProposta) : null,
        closeDate: compra.dataEncerramentoProposta ? new Date(compra.dataEncerramentoProposta) : null,
        bidStatus,
        pncpCompraKey: compraKey,
        pncpControle: contratoControlePNCP ?? compra.numeroControlePNCP ?? null,
        cnpjVencedor: fornecedorCnpj || null,
        nomeVencedor: nomeFornecedorVencedor,
        valorHomologado,
        dataHomologacao,
        descontoMedio,
        srp: compra.srp ?? false,
        itensHomologJson: itensComVencedor,
        pncpSyncedAt: new Date(),
      },
    });

    await Promise.all(
      itensComVencedor.map((it) =>
        tx.bidItem.create({
          data: {
            bidId: bid.id,
            description: it.descricao ?? `Item ${it.numeroItem}`,
            quantity: it.vencedor?.quantidadeHomologada ?? it.quantidade ?? 1,
            unit: it.unidadeMedida ?? null,
            referencePrice: it.vencedor?.valorUnitarioHomologado ?? it.valorUnitarioEstimado ?? null,
          },
        })
      )
    );

    const proposal = await tx.proposal.create({
      data: { bidId: bid.id, status: "HOMOLOGADA" },
    });

    return { bid, proposal, licitacao };
  });

  await delay(200);

  // ── 4. Sincronizar ATA + empenhos para o Bid recém-criado ────────────────
  const syncResult = await sincronizarAtaEEmpenhos(
    { ...created.bid, proposals: [created.proposal], items: [] },
    cnpj, seq, ano, orgId, fornecedorCnpj
  );

  return {
    compraKey,
    status: "importado",
    bidId: created.bid.id,
    proposalId: created.proposal.id,
    ataId: syncResult.ataId,
    commitmentsCriados: syncResult.commitmentsCriados,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Sincroniza ATA + Empenhos para um Bid já existente (ou recém-criado)
// ────────────────────────────────────────────────────────────────────────────

interface SyncAtaResult {
  ataId?: string;
  commitmentsCriados: number;
}

async function sincronizarAtaEEmpenhos(
  bid: { id: string; proposal: any[]; bidItem: any[]; pncpCompraKey: string | null; pncpControle: string | null; valorHomologado: number | null },
  cnpj: string,
  seq: string,
  ano: string,
  orgId: string,
  cnpjLimpo: string,
): Promise<SyncAtaResult> {
  const result: SyncAtaResult = { commitmentsCriados: 0 };

  if (!bid.pncpCompraKey) return result;

  const proposal = bid.proposal[0];
  if (!proposal) return result;

  // ── Buscar contrato específico deste fornecedor nesta compra ────────────
  // O endpoint /compras/{ano}/{seq}/contratos não existe mais na API.
  // Alternativa: buscar pelo numeroControlePNCP do contrato (que temos no Bid)
  // ou buscar pelo endpoint global /contratos filtrando por numeroControlePncpCompra.
  let contratos: any[] = [];

  // Tentativa 1: se o Bid tem pncpControle, busca o contrato direto
  const pncpControle = (bid as any).pncpControle ?? null;
  if (pncpControle) {
    const m = pncpControle.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
    if (m) {
      const detail = await pncpGet(`${PNCP_INTERNO}/orgaos/${m[1]}/contratos/${m[4]}/${parseInt(m[3], 10)}`);
      if (detail && !detail.error) contratos = [detail];
    }
  }

  // Tentativa 2: busca global por data (fallback) — filtra por numeroControlePncpCompra
  if (contratos.length === 0) {
    // Busca contratos no período da compra (ano ± 1)
    const anoNum = parseInt(ano, 10);
    const dataIni = `${anoNum - 1}0101`;
    const dataFim = `${anoNum + 1}1231`;
    const url = `${PNCP_CONSULTA}/contratos?dataInicial=${dataIni}&dataFinal=${dataFim}&pagina=1&tamanhoPagina=50`;
    const raw = await pncpGet(url);
    const allContratos: any[] = Array.isArray(raw) ? raw : (raw?.data ?? []);
    contratos = allContratos.filter(
      (c: any) => c.numeroControlePncpCompra === bid.pncpCompraKey &&
                  c.niFornecedor?.replace(/\D/g, "") === cnpjLimpo
    );
  }

  if (contratos.length === 0) return result;

  // Separar ATAs e empenhos
  const atasEncontradas = contratos.filter(
    (c: any) =>
      c.niFornecedor?.replace(/\D/g, "") === cnpjLimpo &&
      c.tipoContrato?.id !== 7
  );
  const empenhosEncontrados = contratos.filter(
    (c: any) =>
      c.niFornecedor?.replace(/\D/g, "") === cnpjLimpo &&
      c.tipoContrato?.id === 7
  );

  // ── Criar ATA se não existir ─────────────────────────────────────────────
  const ataExistente = await prisma.ata.findFirst({
    where: { proposalId: proposal.id },
    select: { id: true, commitment: { select: { numero: true } } },
  });

  if (!ataExistente && atasEncontradas.length > 0) {
    const contrato = atasEncontradas[0]; // pega a primeira
    const dataInicio = contrato.dataVigenciaInicio ? new Date(contrato.dataVigenciaInicio) : new Date();
    const dataFim = contrato.dataVigenciaFim
      ? new Date(contrato.dataVigenciaFim)
      : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    const novaAta = await prisma.ata.create({
      data: {
        proposalId: proposal.id,
        status: "ATIVA",
        numero: contrato.numeroContratoEmpenho ?? contrato.numeroControlePNCP,
        dataInicio,
        dataFim,
        secretaria: contrato.orgaoEntidade?.razaoSocial ?? null,
        observacao: contrato.objetoContrato ?? null,
        pncpCompraKey: bid.pncpCompraKey,
        pncpControle: contrato.numeroControlePNCP ?? null,
        pncpSyncedAt: new Date(),
      },
    });

    // AtaItems a partir dos BidItems (buscar do banco)
    const bidItems = await prisma.bidItem.findMany({ where: { bidId: bid.id } });
    const itensJson = (bid as any).itensHomologJson as any[] | undefined;

    await Promise.all(
      bidItems.map((item) => {
        const itemJson = itensJson?.find((i) => i.descricao === item.description);
        return prisma.ataItem.create({
          data: {
            ataId: novaAta.id,
            bidItemId: item.id,
            quantidadeContratada: item.quantity,
            valorUnitario: item.referencePrice ?? 0,
            marca: null,
          },
        });
      })
    );

    await prisma.bid.update({
      where: { id: bid.id },
      data: { bidStatus: "ATA_PUBLICADA", pncpSyncedAt: new Date() },
    });

    result.ataId = novaAta.id;

    // Usar a nova ATA para empenhos
    const numerosExistentes = new Set<string>();
    for (const emp of empenhosEncontrados) {
      const numEmp = emp.numeroContratoEmpenho ?? emp.numeroControlePNCP;
      if (numerosExistentes.has(numEmp)) continue;
      await prisma.commitment.create({
        data: {
          ataId: novaAta.id,
          numero: numEmp,
          data: emp.dataVigenciaInicio ? new Date(emp.dataVigenciaInicio) : new Date(),
          obs: emp.objetoContrato ?? null,
          status: "pendente",
        },
      });
      numerosExistentes.add(numEmp);
      result.commitmentsCriados++;
    }
  } else if (ataExistente) {
    // ATA já existe — apenas sincronizar empenhos novos
    result.ataId = ataExistente.id;
    const numerosExistentes = new Set(ataExistente.commitment.map((c) => c.numero));
    for (const emp of empenhosEncontrados) {
      const numEmp = emp.numeroContratoEmpenho ?? emp.numeroControlePNCP;
      if (numerosExistentes.has(numEmp)) continue;
      await prisma.commitment.create({
        data: {
          ataId: ataExistente.id,
          numero: numEmp,
          data: emp.dataVigenciaInicio ? new Date(emp.dataVigenciaInicio) : new Date(),
          obs: emp.objetoContrato ?? null,
          status: "pendente",
        },
      });
      numerosExistentes.add(numEmp);
      result.commitmentsCriados++;
    }
  }

  return result;
}

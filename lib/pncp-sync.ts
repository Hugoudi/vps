/**
 * Sync do ciclo PNCP por CNPJ de fornecedor.
 *
 * Extraído de app/api/cron/pncp-sync/route.ts para ser compartilhado entre
 * o cron da Vercel (300s de limite) e o script local scripts/pncp-sync-local.ts
 * (sem timeout, retry natural quando o PNCP está instável).
 *
 * 1. Homologações novas → Bid(HOMOLOGADO) + BidItems + Proposal(HOMOLOGADA) + email
 * 2. ATA/Contrato publicado → atualiza Bid(ATA_PUBLICADA) + cria Ata + AtaItems + email
 * 3. Empenhos novos → vincula à Ata existente + cria Commitment + email
 */

import { prisma } from "@/lib/db";
import {
  sendHomologacaoEmail,
  sendAtaPublicadaEmail,
  sendEmpenhoRecebidoEmail,
} from "@/lib/email";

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

function toYYYYMMDD(d: Date) {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function parseCompraKey(key: string) {
  const m = key.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: m[2], ano: m[3] };
}

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Passo 1: Homologações novas ───────────────────────────────────────────────
export async function syncHomologacoes(orgId: string, cnpj: string, userEmail: string, userName: string) {
  const hoje   = new Date();
  const inicio = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000); // últimos 7 dias
  const url    = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&pagina=1&tamanhoPagina=50`;

  const data = await pncpGet(url);
  if (!data?.data) return { criados: 0 };

  // Filtrar contratos onde a empresa é a fornecedora (niFornecedor = nosso CNPJ)
  const cnpjLimpo = cnpj.replace(/\D/g, "");
  const nossos = (data.data as any[]).filter(
    (c: any) => c.niFornecedor?.replace(/\D/g, "") === cnpjLimpo
  );

  let criados = 0;
  for (const c of nossos) {
    const compraKey = c.numeroControlePncpCompra;
    if (!compraKey) continue;

    // Já importado?
    const existe = await prisma.bid.findFirst({
      where: { organizationId: orgId, pncpCompraKey: compraKey },
      select: { id: true },
    });
    if (existe) continue;

    // Buscar detalhes da compra
    const parsed = parseCompraKey(compraKey);
    if (!parsed) continue;
    const compra = await pncpGet(`${PNCP_CONSULTA}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}`);
    if (!compra) continue;

    // Buscar itens e vencedores
    const itensRaw = await pncpGet(`${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens`);
    const itens: any[] = Array.isArray(itensRaw) ? itensRaw : [];
    const itensComVencedor = await Promise.all(
      itens.map(async (it) => {
        const res = await pncpGet(`${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens/${it.numeroItem}/resultados`);
        const lista: any[] = Array.isArray(res) ? res : [];
        const vencedor = lista.find((r) => r.niFornecedor?.replace(/\D/g, "") === cnpjLimpo) ?? lista[0] ?? null;
        return { ...it, vencedor };
      })
    );

    const valorHomologado: number = compra.valorTotalHomologado ?? compra.valorTotalEstimado ?? c.valorGlobal ?? 0;

    await prisma.$transaction(async (tx: any) => {
      const licitacao = await tx.licitacoes.create({
        data: {
          cabecalho:      { fonte: "PNCP_SYNC", compraKey, auto: true },
          numeroEdital:   compra.numeroCompra ?? compra.processo ?? null,
          numeroProcesso: compra.processo ?? null,
          orgao:          compra.orgaoEntidade?.razaoSocial ?? null,
          ano:            parseInt(parsed.ano),
        },
      });

      const bid = await tx.bid.create({
        data: {
          organizationId:  orgId,
          licitacaoId:     licitacao.id,
          orgao:           compra.orgaoEntidade?.razaoSocial ?? c.unidadeOrgao?.municipioNome ?? "Órgão PNCP",
          numeroProcesso:  compra.processo ?? null,
          numeroEdital:    compra.numeroCompra ?? null,
          ano:             parseInt(parsed.ano),
          title:           compra.objetoCompra?.substring(0, 200) ?? "Contrato PNCP",
          description:     compra.objetoCompra ?? null,
          bidStatus:       "HOMOLOGADO",
          pncpCompraKey:   compraKey,
          pncpControle:    compra.numeroControlePNCP ?? null,
          cnpjVencedor:    cnpjLimpo,
          valorHomologado,
          dataHomologacao: new Date(),
          srp:             compra.srp ?? false,
          itensHomologJson: itensComVencedor,
          pncpSyncedAt:    new Date(),
        },
      });

      await Promise.all(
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

      await tx.proposal.create({ data: { bidId: bid.id, status: "HOMOLOGADA" } });
      criados++;

      // Email
      await sendHomologacaoEmail({
        to:              userEmail,
        nomeUsuario:     userName,
        orgao:           compra.orgaoEntidade?.razaoSocial ?? "Órgão",
        objeto:          compra.objetoCompra?.substring(0, 100) ?? "",
        processo:        compra.processo ?? compra.numeroCompra ?? compraKey,
        valorHomologado,
        bidId:           bid.id,
      }).catch(() => null);
    });

    await delay(300);
  }

  return { criados };
}

// ── Passo 2: Detectar ATA/Contrato publicado ──────────────────────────────────
export async function syncAtas(orgId: string, cnpj: string, userEmail: string, userName: string) {
  const cnpjLimpo = cnpj.replace(/\D/g, "");

  // Buscar Bids HOMOLOGADOS sem ATA ainda
  const bids = await prisma.bid.findMany({
    where: { organizationId: orgId, bidStatus: "HOMOLOGADO", pncpCompraKey: { not: null } },
    include: { proposal: { include: { ata: { select: { id: true } } } }, bidItem: true },
  });

  let criadas = 0;
  for (const bid of bids) {
    if (!bid.pncpCompraKey) continue;
    const proposal = bid.proposal[0];
    if (!proposal) continue;
    if (proposal.ata.length > 0) continue; // ATA já existe

    // Buscar contratos publicados vinculados a este pregão
    const parsed = parseCompraKey(bid.pncpCompraKey);
    if (!parsed) continue;

    const hoje   = new Date();
    const inicio = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000); // 90 dias
    const url    = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&pagina=1&tamanhoPagina=20&cnpjOrgao=${parsed.cnpj}`;

    const data = await pncpGet(url);
    const contratos: any[] = data?.data ?? [];

    // Achar contrato/ATA vinculado à compra e ao nosso CNPJ
    const contrato = contratos.find(
      (c) =>
        c.numeroControlePncpCompra === bid.pncpCompraKey &&
        c.niFornecedor?.replace(/\D/g, "") === cnpjLimpo &&
        c.tipoContrato?.id !== 7 // não é empenho
    );

    if (!contrato) { await delay(200); continue; }

    const dataInicio = contrato.dataVigenciaInicio ? new Date(contrato.dataVigenciaInicio) : new Date();
    const dataFim    = contrato.dataVigenciaFim
      ? new Date(contrato.dataVigenciaFim)
      : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    const ata = await prisma.$transaction(async (tx: any) => {
      const novaAta = await tx.ata.create({
        data: {
          proposalId:     proposal.id,
          status:         "ATIVA",
          numero:         contrato.numeroContratoEmpenho ?? contrato.numeroControlePNCP,
          dataInicio,
          dataFim,
          secretaria:     contrato.orgaoEntidade?.razaoSocial ?? null,
          observacao:     contrato.objetoContrato ?? null,
          pncpCompraKey:  bid.pncpCompraKey,
          pncpControle:   contrato.numeroControlePNCP ?? null,
          pncpSyncedAt:   new Date(),
        },
      });

      // AtaItems a partir dos BidItems
      await Promise.all(
        bid.bidItem.map((item: any) => {
          const itemJson = (bid.itensHomologJson as any[])?.find((i) => i.descricao === item.description);
          return tx.ataItem.create({
            data: {
              ataId:                novaAta.id,
              bidItemId:            item.id,
              quantidadeContratada: item.quantity,
              valorUnitario:        item.referencePrice ?? 0,
              marca:                itemJson?.vencedor?.nome ?? null,
            },
          });
        })
      );

      await tx.bid.update({
        where: { id: bid.id },
        data: { bidStatus: "ATA_PUBLICADA", pncpSyncedAt: new Date() },
      });

      criadas++;
      return novaAta;
    });

    await sendAtaPublicadaEmail({
      to:              userEmail,
      nomeUsuario:     userName,
      orgao:           contrato.orgaoEntidade?.razaoSocial ?? "Órgão",
      numeroAta:       contrato.numeroContratoEmpenho ?? contrato.numeroControlePNCP,
      dataFim:         dataFim.toLocaleDateString("pt-BR"),
      valorHomologado: bid.valorHomologado ?? 0,
      bidId:           bid.id,
    }).catch(() => null);

    await delay(300);
  }

  return { criadas };
}

// ── Passo 3: Detectar empenhos novos ─────────────────────────────────────────
export async function syncEmpenhos(orgId: string, cnpj: string, userEmail: string, userName: string) {
  const cnpjLimpo = cnpj.replace(/\D/g, "");

  // ATAs ativas com pncpCompraKey
  const atas = await prisma.ata.findMany({
    where: {
      status: "ATIVA",
      pncpCompraKey: { not: null },
      proposal: { bid: { organizationId: orgId } },
    },
    include: {
      commitment: { select: { numero: true } },
      proposal:   { include: { bid: { select: { orgao: true } } } },
    },
  });

  let criados = 0;
  for (const ata of atas) {
    if (!ata.pncpCompraKey) continue;

    const parsed = parseCompraKey(ata.pncpCompraKey);
    if (!parsed) continue;

    const hoje   = new Date();
    const inicio = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const url    = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&pagina=1&tamanhoPagina=50&cnpjOrgao=${parsed.cnpj}`;

    const data = await pncpGet(url);
    const empenhos: any[] = ((data?.data ?? []) as any[]).filter(
      (c: any) =>
        c.tipoContrato?.id === 7 &&
        c.numeroControlePncpCompra === ata.pncpCompraKey &&
        c.niFornecedor?.replace(/\D/g, "") === cnpjLimpo
    );

    const numerosExistentes = new Set(ata.commitment.map((c) => c.numero));

    for (const emp of empenhos) {
      const numEmp = emp.numeroContratoEmpenho ?? emp.numeroControlePNCP;
      if (numerosExistentes.has(numEmp)) continue;

      await prisma.commitment.create({
        data: {
          ataId:  ata.id,
          numero: numEmp,
          data:   emp.dataVigenciaInicio ? new Date(emp.dataVigenciaInicio) : new Date(),
          obs:    emp.objetoContrato ?? null,
          status: "pendente",
        },
      });

      await sendEmpenhoRecebidoEmail({
        to:            userEmail,
        nomeUsuario:   userName,
        orgao:         emp.unidadeOrgao?.municipioNome ?? ata.proposal.bid.orgao ?? "Órgão",
        numeroEmpenho: numEmp,
        valor:         emp.valorGlobal ?? 0,
        objeto:        emp.objetoContrato ?? "",
        ataId:         ata.id,
      }).catch(() => null);

      criados++;
      await delay(200);
    }
  }

  return { criados };
}

// ── Loop por organização (compartilhado rota × script local) ──────────────────
export interface SyncOrgResult {
  orgId: string;
  empresa?: string | null;
  cnpj?: string;
  homologacoesCriadas?: number;
  atasCriadas?: number;
  empenhosCriados?: number;
  error?: string;
}

export async function syncAllOrgs(): Promise<SyncOrgResult[]> {
  const orgs = await prisma.organization.findMany({
    where: {
      status:  { in: ["ACTIVE", "TRIAL"] },
      company: { some: { cnpj: { not: null }, isActive: true } },
    },
    select: {
      id:     true,
      status: true,
      company: {
        where:  { cnpj: { not: null }, isActive: true },
        select: { cnpj: true, name: true },
      },
      user: {
        where:   { emailVerifiedAt: { not: null } },
        select:  { email: true, name: true },
        take:    1,
        orderBy: { createdAt: "asc" },
      },
    },
  });

  const log: SyncOrgResult[] = [];

  for (const org of orgs) {
    const user = org.user[0];
    if (!user) continue;

    for (const company of org.company) {
      if (!company.cnpj) continue;
      const cnpjLimpo = company.cnpj.replace(/\D/g, "");
      if (cnpjLimpo.length !== 14) continue;

      try {
        const [r1, r2, r3] = await Promise.all([
          syncHomologacoes(org.id, cnpjLimpo, user.email, user.name ?? "Usuário"),
          syncAtas(org.id, cnpjLimpo, user.email, user.name ?? "Usuário"),
          syncEmpenhos(org.id, cnpjLimpo, user.email, user.name ?? "Usuário"),
        ]);

        log.push({
          orgId:               org.id,
          empresa:             company.name,
          cnpj:                cnpjLimpo,
          homologacoesCriadas: r1.criados,
          atasCriadas:         r2.criadas,
          empenhosCriados:     r3.criados,
        });
      } catch (err) {
        log.push({ orgId: org.id, cnpj: cnpjLimpo, error: String(err) });
      }
    }
  }

  return log;
}

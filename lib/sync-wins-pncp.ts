/**
 * lib/sync-wins-pncp.ts
 *
 * Materializa automaticamente as "vitórias" do CNPJ da organização que
 * aparecem no PncpContratoCache — o mesmo dado que o contract-alerts usa
 * pro email, mas agora também cai dentro do app, cada tipo no seu lugar:
 *
 *   categoriaObjeto = "ATA"          → cadeia Bid→Proposal→Ata (syncAtasFromPncpCache)
 *   tipoContratoNome ~ "empenho"     → Commitment, se o empenho casar com uma
 *                                      Ata já sincronizada (mesma compra PNCP);
 *                                      sem Ata pai → Contrato (compra avulsa)
 *   demais (Contrato/Outros)         → Contrato
 *
 * Idempotente por pncpControle (numeroControlePNCP) — pode rodar a cada
 * cron sem duplicar. Chamado por contract-alerts e pelo welcome auto-setup.
 */

import { prisma } from "@/lib/db";
import { syncAtasFromPncpCache } from "@/lib/welcome-sync-atas";

export interface WinsSyncResult {
  atasCriadas: number;
  atasAtualizadas: number;
  contratosCriados: number;
  empenhosCriados: number;
  erros: string[];
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export async function syncWinsForOrg(orgId: string, cnpj: string): Promise<WinsSyncResult> {
  const result: WinsSyncResult = {
    atasCriadas: 0,
    atasAtualizadas: 0,
    contratosCriados: 0,
    empenhosCriados: 0,
    erros: [],
  };

  const cnpjLimpo = (cnpj ?? "").replace(/\D/g, "");
  if (cnpjLimpo.length < 14) {
    result.erros.push("CNPJ inválido");
    return result;
  }

  // ── 1. ATAs — cadeia completa (lógica existente, idempotente) ────────────
  try {
    const ataSync = await syncAtasFromPncpCache(orgId, cnpjLimpo);
    result.atasCriadas = ataSync.atasCriadas;
    result.atasAtualizadas = ataSync.atasAtualizadas;
    result.erros.push(...ataSync.erros);
  } catch (e: any) {
    result.erros.push(`atas: ${e?.message ?? "erro"}`);
  }

  // ── 2. Contratos + Empenhos ───────────────────────────────────────────────
  // Isolado em try/catch: se a coluna pncpControle ainda não existir no banco
  // (deploy antes do db push), falha aqui sem derrubar o sync de ATAs nem o
  // envio de alertas no chamador.
  try {
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: cnpjLimpo,
      OR: [{ categoriaObjeto: null }, { categoriaObjeto: { not: "ATA" } }],
    },
    select: {
      numeroControlePNCP: true,
      numeroControlePncpCompra: true,
      tipoContratoNome: true,
      objeto: true,
      valorGlobal: true,
      nomeOrgao: true,
      dataPublicacao: true,
      dataVigenciaInicio: true,
      dataVigenciaFim: true,
      numeroContratoEmpenho: true,
      urlContrato: true,
    },
    orderBy: { dataPublicacao: "desc" },
    take: 300,
  });

  if (rows.length === 0) return result;

  // Dedup em lote — um query por tipo em vez de um por registro
  const controles = rows.map((r) => r.numeroControlePNCP);
  const [existingContratos, existingCommitments] = await Promise.all([
    prisma.contrato.findMany({
      where: { organizationId: orgId, pncpControle: { in: controles } },
      select: { pncpControle: true },
    }),
    prisma.commitment.findMany({
      where: { pncpControle: { in: controles }, ata: { proposal: { bid: { organizationId: orgId } } } },
      select: { pncpControle: true },
    }),
  ]);
  const seen = new Set([
    ...existingContratos.map((c) => c.pncpControle),
    ...existingCommitments.map((c) => c.pncpControle),
  ]);

  // Atas da org indexadas por compra PNCP — pai natural de empenhos de SRP
  const orgAtas = await prisma.ata.findMany({
    where: {
      pncpCompraKey: { not: null },
      proposal: { bid: { organizationId: orgId } },
    },
    select: { id: true, pncpCompraKey: true },
  });
  const ataByCompra = new Map(orgAtas.map((a) => [a.pncpCompraKey!, a.id]));

  for (const r of rows) {
    const controle = r.numeroControlePNCP;
    if (!controle || seen.has(controle)) continue;

    const isEmpenho = /empenho/i.test(r.tipoContratoNome ?? "");
    const dataInicio = r.dataVigenciaInicio ?? r.dataPublicacao ?? new Date();
    const dataFim = r.dataVigenciaFim ?? new Date(Date.now() + YEAR_MS);

    try {
      const ataPai = isEmpenho && r.numeroControlePncpCompra
        ? ataByCompra.get(r.numeroControlePncpCompra)
        : undefined;

      if (ataPai) {
        // Empenho de SRP — cai em /empenhos sob a Ata correspondente
        await prisma.commitment.create({
          data: {
            ataId: ataPai,
            numero: r.numeroContratoEmpenho ?? null,
            data: r.dataPublicacao ?? new Date(),
            obs: `${r.objeto ?? "Empenho"} — importado automaticamente do PNCP`,
            status: "pendente",
            pncpControle: controle,
          },
        });
        result.empenhosCriados++;
      } else {
        // Contrato formal ou empenho avulso (sem ATA) — cai em /contratos
        await prisma.contrato.create({
          data: {
            organizationId: orgId,
            numero: r.numeroContratoEmpenho ?? null,
            objeto: (r.objeto ?? "Objeto não informado").slice(0, 1000),
            orgao: r.nomeOrgao ?? "Órgão não informado",
            valorInicial: r.valorGlobal ?? 0,
            dataInicio,
            dataFim,
            status: dataFim < new Date() ? "VENCIDO" : "VIGENTE",
            pncpControle: controle,
            observacao: `Importado do PNCP (${r.tipoContratoNome ?? "registro"})${r.urlContrato ? ` — ${r.urlContrato}` : ""}`,
          },
        });
        result.contratosCriados++;
      }
      seen.add(controle);
    } catch (e: any) {
      result.erros.push(`${controle}: ${e?.message ?? "erro"}`);
    }
  }
  } catch (e: any) {
    result.erros.push(`contratos/empenhos: ${e?.message ?? "erro"}`);
  }

  return result;
}

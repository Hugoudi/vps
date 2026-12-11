/**
 * GET /api/cron/contract-alerts
 *
 * Verifica novos contratos e empenhos no PncpContratoCache para cada organização
 * que ainda não foram alertados. Envia email consolidado e marca como alertado.
 *
 * Roda diariamente após o pncp-contratos-cache (que popula o cache).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";
import { sendContractAlertEmail, type ContractAlertItem } from "@/lib/email";
import { syncWinsForOrg } from "@/lib/sync-wins-pncp";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  try {
    // Busca organizações ativas com CNPJ
    const orgs = await prisma.organization.findMany({
      where: {
        cnpj: { not: null },
        status: { in: ["TRIAL", "ACTIVE"] },
      },
      select: {
        id: true,
        cnpj: true,
        razaoSocial: true,
        name: true,
        user: { where: { isActive: true }, select: { id: true, name: true, email: true } },
      },
      take: 500,
    });

    let totalAlerts = 0;
    let emailsSent = 0;
    let errors = 0;
    let winsMaterializados = 0;

    for (const org of orgs) {
      const cnpj = org.cnpj!.replace(/\D/g, "");
      if (cnpj.length < 14) continue;

      // Usuários ativos para receber email
      const users = org.user;
      if (users.length === 0) continue;

      try {
        // Materializa no app antes do email — o alerta chega com o
        // registro já disponível em /atas, /empenhos ou /contratos.
        const wins = await syncWinsForOrg(org.id, cnpj);
        winsMaterializados += wins.atasCriadas + wins.contratosCriados + wins.empenhosCriados;

        // Busca contratos do CNPJ no cache dos últimos 7 dias
        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const contratos = await prisma.pncpContratoCache.findMany({
          where: {
            cnpjFornecedor: cnpj,
            dataPublicacao: { gte: since },
          },
          select: {
            id: true,
            numeroControlePNCP: true,
            objeto: true,
            valorGlobal: true,
            nomeOrgao: true,
            ufOrgao: true,
            dataPublicacao: true,
            urlContrato: true,
            numeroContratoEmpenho: true,
            tipoContratoNome: true,
            categoriaObjeto: true,
            totalItensCompra: true,
          },
          orderBy: { dataPublicacao: "desc" },
          take: 50,
        });

        if (contratos.length === 0) continue;

        // Busca alertas já enviados para esta org
        const alreadyAlerted = await prisma.contractAlert.findMany({
          where: { organizationId: org.id },
          select: { numeroControlePNCP: true, tipo: true },
        });
        const alertedSet = new Set(alreadyAlerted.map(a => `${a.numeroControlePNCP}:${a.tipo}`));

        // Filtra apenas contratos novos não alertados
        const newContratos = contratos.filter(c => {
          const tipo = c.categoriaObjeto === "ATA" ? "ATA" : "CONTRATO";
          return !alertedSet.has(`${c.numeroControlePNCP}:${tipo}`);
        });

        if (newContratos.length === 0) continue;

        // Monta itens para email
        const emailItems: ContractAlertItem[] = newContratos.map(c => ({
          tipo: c.categoriaObjeto === "ATA" ? "HOMOLOGACAO" : "CONTRATO",
          orgao: c.nomeOrgao ?? "Órgão",
          objeto: c.objeto ?? "Objeto não disponível",
          valor: c.valorGlobal ?? null,
          numeroContrato: c.numeroContratoEmpenho ?? null,
          dataPublicacao: c.dataPublicacao,
          url: c.urlContrato ?? null,
          uf: c.ufOrgao ?? null,
          totalItens: c.totalItensCompra ?? null,
        }));

        // Envia email para cada usuário ativo
        for (const user of users) {
          try {
            await sendContractAlertEmail(
              user.email,
              user.name?.split(" ")[0] ?? "Usuário",
              emailItems,
            );
            emailsSent++;
          } catch (emailErr) {
            // Log mas não interrompe
            errors++;
          }
        }

        // Marca como alertado no banco
        const now = new Date();
        await prisma.contractAlert.createMany({
          data: newContratos.map(c => ({
            organizationId: org.id,
            contratoCacheId: c.id,
            numeroControlePNCP: c.numeroControlePNCP,
            tipo: c.categoriaObjeto === "ATA" ? "ATA" : "CONTRATO",
            emailSent: true,
            emailSentAt: now,
          })),
          skipDuplicates: true,
        });

        totalAlerts += newContratos.length;
      } catch (err) {
        errors++;
      }
    }

    return NextResponse.json({
      ok: true,
      orgsScanned: orgs.length,
      totalAlerts,
      emailsSent,
      winsMaterializados,
      errors,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
  }
}

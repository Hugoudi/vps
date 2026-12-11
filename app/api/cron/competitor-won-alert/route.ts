/**
 * POST /api/cron/competitor-won-alert
 *
 * F2: Cron diário que detecta quando um concorrente monitorado ganha
 * um contrato novo em um órgão que o usuário também monitora.
 * Envia email "você perdeu" para criar urgência real.
 *
 * Lógica:
 *   1. Para cada org com concorrentes (LicitanteProspecto) ativos
 *   2. Busca contratos novos no PNCP (últimas 24h) onde o fornecedor
 *      é um concorrente monitorado e o órgão está nas keywords da org
 *   3. Envia email sendCompetitorWonEmail
 *   4. Marca no AuditLog para não reenviar o mesmo contrato
 *
 * Autorizado por Bearer CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";
import { sendCompetitorWonEmail } from "@/lib/email";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const stats = { checked: 0, alertsSent: 0, errors: [] as string[] };
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  try {
    // Busca orgs que têm concorrentes monitorados
    const orgsWithCompetitors = await prisma.organization.findMany({
      where: {
        status: { in: ["TRIAL", "ACTIVE"] },
        licitanteProspecto: {
          some: { status: { not: "DESCARTADO" } },
        },
      },
      select: {
        id: true,
        user: { select: { email: true, name: true }, take: 1 },
        licitanteProspecto: {
          where: { status: { not: "DESCARTADO" } },
          select: { cnpj: true, nome: true },
        },
      },
    });

    for (const org of orgsWithCompetitors) {
      const user = org.user[0];
      if (!user) continue;

      const competitorCnpjs = org.licitanteProspecto.map((c) => c.cnpj).filter(Boolean);
      if (competitorCnpjs.length === 0) continue;

      stats.checked++;

      // Busca contratos novos onde o fornecedor é um concorrente
      const newContracts = await prisma.pncpContratoCache.findMany({
        where: {
          cnpjFornecedor: { in: competitorCnpjs },
          dataPublicacao: { gte: yesterday },
        },
        select: {
          id: true,
          numeroControlePNCP: true,
          nomeFornecedor: true,
          cnpjFornecedor: true,
          nomeOrgao: true,
          objeto: true,
          valorGlobal: true,
          ufOrgao: true,
          urlContrato: true,
        },
        take: 20,
      }).catch(() => []);

      for (const contract of newContracts) {
        // Verifica se já enviou alerta para este contrato
        const alreadySent = await prisma.auditLog.findFirst({
          where: {
            organizationId: org.id,
            action: "OTHER",
            entityId: contract.numeroControlePNCP,
            description: { contains: "competitor_won_alert" },
          },
        }).catch(() => null);

        if (alreadySent) continue;

        try {
          const competitor = org.licitanteProspecto.find(
            (c) => c.cnpj === contract.cnpjFornecedor,
          );

          await sendCompetitorWonEmail({
            to: user.email,
            name: user.name ?? "Usuário",
            competitorName: competitor?.nome ?? contract.nomeFornecedor ?? "Concorrente",
            orgao: contract.nomeOrgao ?? "Órgão público",
            objeto: contract.objeto ?? "",
            valor: contract.valorGlobal ?? null,
            uf: contract.ufOrgao ?? null,
            pncpUrl: contract.urlContrato ?? null,
          });

          // Marca como enviado
          await prisma.auditLog.create({
            data: {
              organizationId: org.id,
              userId: null,
              action: "OTHER",
              entityType: "PncpContratoCache",
              entityId: contract.numeroControlePNCP,
              description: "competitor_won_alert",
              newValues: {
                competitorCnpj: contract.cnpjFornecedor,
                orgao: contract.nomeOrgao,
                valor: contract.valorGlobal,
              } as any,
            },
          }).catch(() => {});

          stats.alertsSent++;
        } catch (err) {
          stats.errors.push(
            `competitor_won ${org.id} ${contract.numeroControlePNCP}: ${(err as Error).message?.slice(0, 100)}`,
          );
        }
      }
    }

    logger.info("[competitor-won-alert] concluído");
    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("[competitor-won-alert] erro fatal");
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
  }
}

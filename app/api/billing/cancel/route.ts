/**
 * POST /api/billing/cancel
 *
 * Cancela a assinatura recorrente no Mercado Pago (se houver).
 * O plano permanece ativo até o fim do período já pago.
 * Para pagamentos únicos (sem subscription), apenas marca como cancelado.
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { mpPreApproval } from "@/lib/mercado-pago";
import { logger } from "@/lib/logger";
import { invalidateOrgSessionCache } from "@/lib/org-cache";

export async function POST(req: NextRequest) {
  const [user, authErr] = await requirePermission("canAccessConfig");
  if (authErr) return authErr;

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId! },
  });
  if (!org) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });
  }

  try {
    if (org.mpSubscriptionId) {
      try {
        await mpPreApproval.cancel({ id: org.mpSubscriptionId });
      } catch (err: any) {
        logger.warn({ err: err?.message, subscriptionId: org.mpSubscriptionId }, "[billing/cancel] Failed to cancel in MP, proceeding with local cancel");
      }
    }

    // Honra o período já pago: a recorrência é cancelada no MP agora, mas o
    // acesso só cai quando currentPeriodEnd vencer (o trial-expire corta orgs
    // ACTIVE sem mpSubscriptionId nessa data). Antes o status virava CANCELLED
    // na hora enquanto a resposta prometia "ativo até o fim do período" — um
    // cliente anual perdia meses pagos num clique.
    const now = new Date();
    const temPeriodoPago = org.currentPeriodEnd != null && org.currentPeriodEnd > now;

    await prisma.organization.update({
      where: { id: org.id },
      data: {
        ...(temPeriodoPago ? {} : { status: "CANCELLED" as const }),
        mpSubscriptionId: null,
      },
    });
    await invalidateOrgSessionCache(org.id);

    await prisma.auditLog.create({
      data: {
        action: "SUBSCRIPTION_CANCELED",
        entityType: "Organization",
        entityId: org.id,
        organizationId: org.id,
        description: `Assinatura cancelada pelo usuário${org.mpSubscriptionId ? `: ${org.mpSubscriptionId}` : " (pagamento único)"}`
          + (temPeriodoPago ? ` — acesso mantido até ${org.currentPeriodEnd!.toISOString().slice(0, 10)}` : ""),
      },
    });

    logger.info({ orgId: org.id, subscriptionId: org.mpSubscriptionId, temPeriodoPago }, "[billing/cancel] Subscription cancelled");

    return NextResponse.json({
      ok: true,
      accessUntil: temPeriodoPago ? org.currentPeriodEnd : null,
      message: temPeriodoPago
        ? `Assinatura cancelada. Seu acesso continua até ${org.currentPeriodEnd!.toLocaleDateString("pt-BR")}.`
        : "Assinatura cancelada. Não haverá novas cobranças.",
    });
  } catch (err: any) {
    logger.error({ err: err?.message, orgId: org.id }, "[billing/cancel] Error");
    return NextResponse.json(
      { error: `Erro ao cancelar assinatura: ${err?.message ?? "tente novamente."}` },
      { status: 502 }
    );
  }
}

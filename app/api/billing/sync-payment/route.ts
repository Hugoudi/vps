/**
 * POST /api/billing/sync-payment
 *
 * Watchdog do retorno do checkout: o usuário cai em /config/plan?payment=
 * success|pending — se o webhook não refletiu ainda, esta rota consulta o
 * MP na hora e ativa a org da sessão. Idempotente: se já está ACTIVE,
 * retorna sem mexer.
 */
import { NextResponse } from "next/server";
import { requireOrgAuth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { reconcileMpPayments } from "@/lib/mp-reconcile";

export const runtime = "nodejs";

export async function POST() {
  let orgId: string;
  try {
    const user = await requireOrgAuth();
    orgId = user.organizationId;
  } catch {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { status: true },
  });
  if (!org) return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });

  // Caminho feliz: webhook já refletiu
  if (org.status === "ACTIVE") {
    return NextResponse.json({ ok: true, status: "ACTIVE", source: "webhook" });
  }

  // Webhook não refletiu → reconcilia só essa org na API do MP
  const r = await reconcileMpPayments({ days: 7, orgId });
  const activated = r.reconciled.includes(orgId);

  return NextResponse.json({
    ok: r.ok,
    status: activated ? "ACTIVE" : org.status,
    source: activated ? "reconcile" : "none",
    ...(r.error ? { error: r.error } : {}),
  });
}

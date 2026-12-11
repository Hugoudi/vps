import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

/**
 * GET /api/auth/check-org-status
 * Verifica se a organização do usuário está ativa (trial não expirado, não suspensa)
 * Usado pelo middleware para redirecionamento automático
 */
export async function GET() {
  const user = await getCurrentUser();
  
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  // Superadmin bypassa qualquer restrição de plano/trial
  if (user.isSuperAdmin) {
    return NextResponse.json({ ok: true, superAdmin: true });
  }

  if (!user.organization) {
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  const org = user.organization;
  const now = new Date();

  // Verifica status da organização
  if (org.status === "SUSPENDED") {
    return NextResponse.json({ error: "Organização suspensa" }, { status: 403 });
  }

  if (org.status === "CANCELLED") {
    return NextResponse.json({ error: "Assinatura cancelada" }, { status: 403 });
  }

  if (org.status === "TRIAL" && org.trialEndsAt && org.trialEndsAt < now) {
    return NextResponse.json({ error: "Trial expirado" }, { status: 403 });
  }

  // Org ACTIVE com período vencido: sem isso, um pagamento único dava acesso
  // eterno. Assinaturas renovam currentPeriodEnd a cada cobrança via webhook —
  // a tolerância de 3 dias cobre atraso do webhook entre cobrar e refletir.
  if (org.status === "ACTIVE" && org.currentPeriodEnd) {
    const graceEnd = new Date(org.currentPeriodEnd.getTime() + 3 * 24 * 60 * 60 * 1000);
    if (graceEnd < now) {
      return NextResponse.json({ error: "Período pago vencido" }, { status: 403 });
    }
  }

  return NextResponse.json({ ok: true, plan: org.plan, status: org.status });
}

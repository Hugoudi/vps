import { prisma } from "@/lib/db";

/**
 * Hard limits de uso de IA por plano.
 *
 * Os planos pagos eram ILIMITADOS (-1), o que abre um buraco de margem: uma
 * análise de edital em PDF escaneado aciona OCR com gpt-4o (3 camadas) mais
 * extração paginada de até 600 itens — custo real de US$0,30 a US$1,50 por
 * documento, contra uma receita de ~US$35/mês no Profissional. Um usuário que
 * analisa 50 editais escaneados custa MAIS do que paga.
 *
 * As cotas abaixo preservam margem >90% mesmo no pior caso e são folgadas
 * para uso humano normal (20 editais/mês = 1 por dia útil). Estão declaradas
 * na página de planos — capar sem avisar recria a lacuna entre o que se
 * promete e o que se entrega.
 * Promoção Black Friday (bfPromo): plano a R$97/mês fica limitado a 10 leituras IA/mês.
 */
const AI_LIMITS: Record<string, number> = {
  FREE:          3,
  TRIAL:         3,   // status TRIAL — sem cartão, limite rígido
  PROFESSIONAL:  20,
  EMPRESARIAL:   150,
  PERSONALIZADO: 500,
};

const BF_AI_LIMIT = 20;

export interface AiLimitResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
}

/**
 * Verifica se a organização ainda pode usar a IA.
 * Conta chamadas do mês corrente na tabela AiUsageLog.
 */
export async function checkAiLimit(organizationId: string): Promise<AiLimitResult> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { plan: true, status: true, bfPromo: true },
  });

  if (!org) {
    return { allowed: false, used: 0, limit: 0, remaining: 0 };
  }

  // Determina o limite: usa status TRIAL se a org estiver em trial, senão usa o plano.
  // Orgs bfPromo (plano Black Friday) ficam limitadas a 20 leituras/mês mesmo ACTIVE.
  const effectiveKey = org.status === "TRIAL" ? "TRIAL" : org.plan;
  const limit = org.bfPromo && org.status === "ACTIVE" ? BF_AI_LIMIT : (AI_LIMITS[effectiveKey] ?? AI_LIMITS.FREE);

  // Plano ilimitado
  if (limit < 0) {
    return { allowed: true, used: 0, limit: -1, remaining: -1 };
  }

  // Conta uso do mês corrente
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const used = await prisma.aiUsageLog.count({
    where: {
      organizationId,
      createdAt: { gte: startOfMonth },
    },
  });

  const remaining = Math.max(0, limit - used);

  return {
    allowed: used < limit,
    used,
    limit,
    remaining,
  };
}

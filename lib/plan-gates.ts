/**
 * Plan Gates — controle de acesso por plano
 *
 * Hierarquia de planos (ordem crescente de acesso):
 *   FREE < PROFESSIONAL < EMPRESARIAL < PERSONALIZADO
 *
 * Uso em API routes:
 *   import { canUseIA } from "@/lib/plan-gates";
 *   if (!canUseIA(org.plan)) return NextResponse.json({ error: "Plano insuficiente" }, { status: 403 });
 */

export type OrgPlan =
  | "FREE"
  | "PROFESSIONAL"
  | "EMPRESARIAL"
  | "PERSONALIZADO"
  | "PRO"; // legado: tratado como PROFESSIONAL

/** Retorna um score numérico do plano para comparações simples */
function planLevel(plan: OrgPlan): number {
  switch (plan) {
    case "FREE":          return 0;
    case "PROFESSIONAL":
    case "PRO":           return 2; // legado
    case "EMPRESARIAL":   return 3;
    case "PERSONALIZADO": return 4;
    default:              return 0;
  }
}

function atLeast(plan: OrgPlan, required: OrgPlan): boolean {
  return planLevel(plan) >= planLevel(required);
}

// ─── Limites por plano ────────────────────────────────────────────────────────

/** Máximo de usuários permitidos */
export function maxUsers(plan: OrgPlan): number {
  if (atLeast(plan, "PERSONALIZADO")) return 999999;
  if (atLeast(plan, "EMPRESARIAL"))   return 10;
  if (atLeast(plan, "PROFESSIONAL"))  return 3;  // 3 usuários no Profissional
  return 1; // FREE/TRIAL
}

/** Máximo de licitações salvas (0 = ilimitado) */
export function maxBidsForPlan(plan: OrgPlan): number {
  if (atLeast(plan, "PROFESSIONAL")) return 0;    // ilimitado
  return 10; // FREE
}

/** Máximo de keywords de monitor */
export function maxKeywords(plan: OrgPlan): number {
  if (atLeast(plan, "PROFESSIONAL")) return 0; // ilimitado
  return 3; // FREE: 3 keywords para experimentar o monitor
}

/** Máximo de empresas/CNPJs */
export function maxCompanies(plan: OrgPlan): number {
  if (atLeast(plan, "PERSONALIZADO")) return 999999;
  if (atLeast(plan, "EMPRESARIAL"))   return 3;
  if (atLeast(plan, "PROFESSIONAL"))  return 1;
  return 1;
}

// ─── Feature gates ────────────────────────────────────────────────────────────

/** IA para análise de editais (GPT-4) */
export function canUseIA(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** Geração de propostas em PDF com logomarca */
export function canUseProposals(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** Catálogo de preços de mercado */
export function canUseCatalog(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** Certidões de habilitação */
export function canUseCertidoes(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** Declarações automáticas */
export function canUseDeclaracoes(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** Parecer jurídico com IA */
export function canUsePareceres(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** Impugnação com IA */
export function canUseImpugnacao(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** Alertas por Telegram */
export function canUseTelegram(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

/** ATAs de Registro de Preço */
export function canUseAtas(plan: OrgPlan): boolean {
  return atLeast(plan, "EMPRESARIAL");
}

/** Empenhos */
export function canUseEmpenhos(plan: OrgPlan): boolean {
  return atLeast(plan, "EMPRESARIAL");
}

/** Contratos */
export function canUseContratos(plan: OrgPlan): boolean {
  return atLeast(plan, "EMPRESARIAL");
}

/** Módulo Financeiro / BI */
export function canUseFinanceiro(plan: OrgPlan): boolean {
  return atLeast(plan, "EMPRESARIAL");
}

/** Relatórios personalizados */
export function canUseReports(plan: OrgPlan): boolean {
  return atLeast(plan, "EMPRESARIAL");
}

/** Monitor de chat do pregão */
export function canUseBidMonitor(plan: OrgPlan): boolean {
  return atLeast(plan, "EMPRESARIAL");
}

/** API pública */
export function canUsePublicApi(plan: OrgPlan): boolean {
  return atLeast(plan, "PERSONALIZADO");
}

/** White-label / logo própria */
export function canUseWhiteLabel(plan: OrgPlan): boolean {
  return atLeast(plan, "PERSONALIZADO");
}

/** Multi-empresa (gerenciar múltiplos CNPJs de clientes) */
export function canUseMultiEmpresa(plan: OrgPlan): boolean {
  return atLeast(plan, "PERSONALIZADO");
}

/** Prompt personalizado */
export function canUseCustomPrompts(plan: OrgPlan): boolean {
  return atLeast(plan, "PERSONALIZADO");
}

// ─── Helper genérico ─────────────────────────────────────────────────────────

/** Retorna o nome legível do plano */
export function planLabel(plan: OrgPlan): string {
  switch (plan) {
    case "PROFESSIONAL":
    case "PRO":           return "Profissional"; // legado
    case "EMPRESARIAL":   return "Empresarial";
    case "PERSONALIZADO": return "Personalizado";
    default:              return "Gratuito";
  }
}

/** Retorna se o plano é pago (qualquer plano acima do FREE) */
export function isPaidPlan(plan: OrgPlan): boolean {
  return atLeast(plan, "PROFESSIONAL");
}

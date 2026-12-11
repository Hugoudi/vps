/**
 * Kill-switch de e-mail de marketing/prospecção.
 *
 * Desligado por padrão — reativar com EMAIL_MARKETING_ENABLED=true no env.
 *
 * Afeta: cold outreach (D1 + cadência D4–D21), landing recovery,
 * win-back, trial-winback e upsell.
 *
 * NÃO afeta: transacionais (verify/reset/OTP/invite/welcome), alertas de
 * produto (digests PNCP/Diário Oficial, contratos, certidões, homologação,
 * ata, empenho, bid monitor, competitor-won), trial D1–D7/weekly nem a
 * recuperação de checkout (ver isLifecycleEmailEnabled).
 */
export function isMarketingEmailEnabled(): boolean {
  return process.env.EMAIL_MARKETING_ENABLED === "true";
}

/**
 * Kill-switch separado para e-mail de CICLO DE VIDA de quem já tem conta:
 * recuperação de checkout abandonado.
 *
 * Por que não pode compartilhar a flag de marketing: quem abandonou o
 * checkout é a maior intenção de compra do funil inteiro — já criou conta,
 * já escolheu plano, já clicou em pagar. Deixar essa recuperação atrás do
 * kill-switch de prospecção fria significa que desligar cold outreach (o
 * padrão!) também desliga a cobrança de quem estava com o cartão na mão.
 *
 * LIGADO por padrão: só desliga com EMAIL_LIFECYCLE_ENABLED=false explícito.
 */
export function isLifecycleEmailEnabled(): boolean {
  return process.env.EMAIL_LIFECYCLE_ENABLED !== "false";
}

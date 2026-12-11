/**
 * lib/prospect-sender.ts
 *
 * Remetente único para toda a cadência de prospecção (D1 + follow-ups).
 * Centraliza From/Reply-To para que D1 (enviar-emails) e D4–D21
 * (outreach-followup) saiam do mesmo remetente — e para que as respostas
 * dos prospects caiam numa caixa real, não em noreply@.
 */

export function prospectFrom(): string {
  const nome  = process.env.EMAIL_REMETENTE_NOME  ?? "Equipe LiciteAgora";
  const email = process.env.EMAIL_REMETENTE_EMAIL ?? "onboarding@liciteagora.com.br";
  return `${nome} <${email}>`;
}

export function prospectReplyTo(): string | undefined {
  return process.env.EMAIL_REPLY_TO ?? process.env.EMAIL_REMETENTE_EMAIL ?? undefined;
}

/**
 * Remetente dos emails de CICLO DE VIDA (winback de trial, checkout pendente,
 * checkout abandonado). São pessoas que já criaram conta — não é prospecção.
 *
 * Por que não pode ser o prospectFrom(): assim que EMAIL_REMETENTE_EMAIL
 * apontar para o subdomínio frio (go.liciteagora.com.br), estes três emails
 * passariam a sair de um domínio com reputação de cold outreach. São
 * justamente os emails de MAIOR intenção de compra do funil — cair em spam
 * aqui é perder a venda já conquistada. Eles saem do domínio principal, que
 * carrega a reputação construída por email transacional (verificação, reset,
 * digest de cliente pagante).
 *
 * Reply-To é caixa real, não noreply@: quem recebe cobrança responde, e a
 * resposta precisa chegar em alguém.
 */
export function lifecycleFrom(): string {
  const nome  = process.env.EMAIL_LIFECYCLE_NOME  ?? "Equipe LiciteAgora";
  const email =
    process.env.EMAIL_LIFECYCLE_EMAIL ??
    process.env.EMAIL_FROM ??
    "contato@liciteagora.com.br";
  return `${nome} <${email.replace(/[\r\n]+/g, "").trim()}>`;
}

export function lifecycleReplyTo(): string | undefined {
  return process.env.EMAIL_REPLY_TO ?? process.env.EMAIL_LIFECYCLE_EMAIL ?? undefined;
}

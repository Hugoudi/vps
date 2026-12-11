import { Resend } from 'resend'
import { prisma } from '@/lib/db'
import type { UltimaHomologacao } from '@/lib/pncp'
import { FAMILIAS_PRIORITARIAS, estiloDaFamilia, type Familia } from '@/lib/modalidades'
import { prospectFrom, prospectReplyTo, lifecycleFrom, lifecycleReplyTo } from '@/lib/prospect-sender'
import { createMagicSession, magicLinkOrFallback } from '@/lib/magic-link'
import { getPortalInfo, getPortalFallbackLabel } from '@/lib/platforms'
import { ofertaToken } from '@/lib/oferta-token'

const resend = new Resend(process.env.RESEND_API_KEY ?? 're_placeholder')
// Sanitiza: um \r\n literal no env vira CRLF real no header From (malformado).
const FROM = (process.env.EMAIL_FROM ?? 'noreply@liciteagora.com.br').replace(/[\r\n]+/g, '').trim()
// Sanitiza \r\n/espaços (env corrompido já quebrou link) e nunca cai em
// localhost: email real tem que apontar pro domínio cadastrado.
const APP_URL = (
  process.env.NEXT_PUBLIC_APP_URL ??
  process.env.APP_URL ??
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://www.liciteagora.com.br')
).replace(/[\r\n]+/g, '').trim().replace(/\/$/, '')
const APP_NAME = 'LiciteAgora'

// Preço do CTA bate com o que o checkout cobra: org BF paga R$97, não R$197.
// Mostrar R$197 pra quem tem direito a R$97 é perder a venda mais fácil do funil.
async function precoAssinatura(to: string): Promise<string> {
  try {
    const u = await prisma.user.findFirst({
      where: { email: { equals: to, mode: 'insensitive' } },
      select: { organization: { select: { bfPromo: true } } },
    })
    return u?.organization?.bfPromo ? 'R$ 97/mês' : 'R$ 197/mês'
  } catch {
    return 'R$ 197/mês'
  }
}

function extractResendErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') return 'erro desconhecido'
  const e = error as Record<string, unknown>
  const parts = [e.message, e.name, e.code]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
  return parts.length ? parts.join(' | ') : 'erro desconhecido'
}

async function sendViaBrevo(payload: { from: string; to: string; subject: string; html: string; replyTo?: string }) {
  const brevoKey = process.env.BREVO_API_KEY;
  if (!brevoKey) throw new Error('BREVO_API_KEY não configurado');
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': brevoKey,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      // payload.from pode vir "Nome <email>" — Brevo exige email puro em sender.email
      sender: { email: payload.from.match(/<([^<>]+)>/)?.[1] ?? payload.from, name: payload.from.match(/^([^<]+)</)?.[1]?.trim() || APP_NAME },
      to: [{ email: payload.to }],
      subject: payload.subject,
      htmlContent: payload.html,
      ...(payload.replyTo ? { replyTo: { email: payload.replyTo } } : {}),
    }),
  });
  if (!r.ok) {
    const err = await r.text().catch(() => 'erro desconhecido');
    throw new Error(`Brevo rejected email: ${err}`);
  }
  return r.json();
}

type EmailProvider = 'resend' | 'brevo';

interface LiveEmailSettings { provider: 'resend' | 'brevo' | 'auto'; resendDailyLimit: number; brevoDailyLimit: number }
let _emailSettingsCache: { v: LiveEmailSettings; at: number } | null = null;

// Provider e limite diário lidos de AppSettings (vivos, editáveis pelo painel
// ops sem restart). Cache de 60s pra não bater no banco a cada email.
async function getLiveEmailSettings(): Promise<LiveEmailSettings> {
  if (_emailSettingsCache && Date.now() - _emailSettingsCache.at < 60_000) return _emailSettingsCache.v;
  const v: LiveEmailSettings = {
    provider: 'auto',
    resendDailyLimit: Number(process.env.RESEND_DAILY_LIMIT) || 90,
    brevoDailyLimit: Number(process.env.BREVO_DAILY_LIMIT) || 280,
  };
  try {
    const rows = await prisma.appSettings.findMany({
      where: { organizationId: null, key: { in: ['EMAIL_PROVIDER', 'EMAIL_RESEND_DAILY_LIMIT', 'EMAIL_BREVO_DAILY_LIMIT'] } },
    });
    for (const r of rows) {
      if (r.key === 'EMAIL_PROVIDER' && ['resend', 'brevo', 'auto'].includes(r.value)) {
        v.provider = r.value as LiveEmailSettings['provider'];
      }
      if (r.key === 'EMAIL_RESEND_DAILY_LIMIT' && Number(r.value) > 0) v.resendDailyLimit = Number(r.value);
      if (r.key === 'EMAIL_BREVO_DAILY_LIMIT' && Number(r.value) > 0) v.brevoDailyLimit = Number(r.value);
    }
  } catch { /* mantém defaults */ }
  _emailSettingsCache = { v, at: Date.now() };
  return v;
}

// Cotas zeram à meia-noite UTC — conta envios "sent" de hoje por provider
async function sentToday(provider: EmailProvider): Promise<number> {
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  return prisma.emailSendLog.count({
    where: { provider, status: 'sent', sentAt: { gte: dayStart } },
  }).catch(() => 0);
}

function logEmailSend(provider: EmailProvider, info: { to: string; subject?: string | null; kind?: string }, status: 'sent' | 'failed', messageId?: string, errorMessage?: string) {
  prisma.emailSendLog.create({
    data: {
      provider,
      recipient: info.to,
      subject: info.subject ?? null,
      kind: info.kind ?? null,
      status,
      messageId: messageId ?? null,
      errorMessage: errorMessage?.slice(0, 500) ?? null,
    },
  }).catch(() => {});
}

async function sendViaResend(payload: Parameters<typeof resend.emails.send>[0]) {
  const result = await resend.emails.send(payload);
  if (result?.error) throw new Error(`Resend: ${extractResendErrorMessage(result.error)}`);
  return result;
}

export async function sendEmailOrThrow(payload: Parameters<typeof resend.emails.send>[0], kind?: string) {
  // Adiciona List-Unsubscribe header automaticamente (Gmail one-click)
  const to = Array.isArray(payload.to) ? payload.to[0] : payload.to;
  if (to && typeof to === 'string') {
    const unsubUrl = `${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}`;
    payload.headers = {
      ...payload.headers,
      "List-Unsubscribe": `<${unsubUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    };
  }

  const settings = await getLiveEmailSettings();
  const order: EmailProvider[] = settings.provider === 'brevo' ? ['brevo', 'resend'] : ['resend', 'brevo'];
  const logInfo = { to: typeof to === 'string' ? to : String(to ?? ''), subject: payload.subject, kind };

  const errors: string[] = [];
  for (const p of order) {
    // Em modo auto, cota diária desvia pro próximo provider antes de gastar
    if (settings.provider === 'auto') {
      const limit = p === 'resend' ? settings.resendDailyLimit : settings.brevoDailyLimit;
      const sent = await sentToday(p);
      if (sent >= limit) {
        errors.push(`${p === 'resend' ? 'Resend' : 'Brevo'}: cota diária ${sent}/${limit}`);
        continue;
      }
    }
    try {
      if (p === 'resend') {
        const result = await sendViaResend(payload);
        logEmailSend('resend', logInfo, 'sent', result?.data?.id ?? undefined);
        return result;
      }
      const toFallback = Array.isArray(payload.to) ? payload.to[0] : payload.to;
      if (!toFallback || !payload.from || !payload.subject) throw new Error('Payload incompleto');
      const result = await sendViaBrevo({
        from: payload.from,
        to: toFallback,
        subject: payload.subject,
        html: payload.html ?? payload.text ?? '',
        replyTo: typeof payload.replyTo === 'string' ? payload.replyTo : undefined,
      });
      logEmailSend('brevo', logInfo, 'sent', (result as { messageId?: string })?.messageId);
      return result;
    } catch (e) {
      errors.push(`${p === 'resend' ? 'Resend' : 'Brevo'}=${extractResendErrorMessage(e)}`);
      logEmailSend(p, logInfo, 'failed', undefined, e instanceof Error ? e.message : String(e));
    }
  }
  throw new Error(`Email falhou: ${errors.join(' | ')}`);
}

// ─── Templates ───────────────────────────────────────────────────────────────

function baseTemplate(title: string, body: string, to?: string): string {
  const unsubLink = to
    ? `${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}`
    : `${APP_URL}/api/email/unsubscribe`
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><style>
body{font-family:sans-serif;background:#f4f4f5;margin:0;padding:24px;}
.card{background:#fff;border-radius:8px;max-width:480px;margin:auto;padding:32px;box-shadow:0 1px 4px rgba(0,0,0,0.08);}
h1{color:#0f172a;font-size:20px;margin-top:0;}
p{color:#475569;line-height:1.6;}
.btn{display:inline-block;background:#2563eb;color:#fff!important;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;margin:8px 0;}
.footer{color:#94a3b8;font-size:12px;margin-top:24px;}
.footer a{color:#94a3b8;text-decoration:underline;}
</style></head>
<body><div class="card"><h1>${title}</h1>${body}<p class="footer">${APP_NAME} — Este email foi enviado automaticamente. Não responda.<br><a href="${unsubLink}">Descadastrar</a> · <a href="${APP_URL}/privacidade">Privacidade</a></p></div></body>
</html>`
}

// ─── Honeypot anti-scanner ────────────────────────────────────────────────────
// Link invisível: humano nunca vê/clica; gateway de segurança resolve todos os
// links do email e cai aqui. O hit em /api/email/hp rotula retroativamente os
// eventos daquele endereço como scanner (corrige métricas de engajamento).
export function honeypotLink(email: string): string {
  return `${APP_URL}/api/email/hp?e=${Buffer.from(email, "utf-8").toString("base64url")}`;
}
export function honeypotHtml(url: string): string {
  return `<a href="${url}" style="display:none;mso-hide:all;font-size:0;line-height:0;max-height:0;overflow:hidden;" aria-hidden="true" tabindex="-1">.</a>`;
}

// ─── Helpers de permissão de envio ────────────────────────────────────────────

/**
 * Verifica se uma organização pode receber emails.
 * Organizações SUSPENDED ou CANCELLED não recebem emails (exceto emails
 * transacionais como verificação de email e reset de senha).
 */
export function canOrgReceiveEmail(orgStatus: string | null | undefined): boolean {
  if (!orgStatus) return false
  return orgStatus === "TRIAL" || orgStatus === "ACTIVE"
}

// ─── Alerta operacional: usuário travado em magic link morto ─────────────────
// Quando um usuário real clica num link expirado/consumido, o suporte precisa
// saber na hora pra resgatar manualmente — cada link morto é uma ativação
// perdida em silêncio. Vai pelo remetente transacional (é email interno, não
// prospecção). Dedup é feito pelo chamador (FunnelEvent magic:expired).
export async function sendSupportMagicExpiredAlert(userEmail: string, origem: string) {
  const to =
    process.env.EMAIL_SUPORTE ??
    process.env.EMAIL_REMETENTE_EMAIL ??
    process.env.EMAIL_FROM;
  if (!to) return;
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `⚠️ Magic link morto — ${userEmail}`,
    html: `<p>O usuário <strong>${userEmail}</strong> clicou num magic link que não validou (${origem}).</p>
<p>Provável causa: token rotacionado por email mais recente ou já consumido.</p>
<p><strong>Ação sugerida:</strong> responder o email dele com um link novo de acesso ou contato direto — é usuário quente tentando entrar agora.</p>
<p style="color:#94a3b8;font-size:12px">${new Date().toISOString()}</p>`,
  });
}

// ─── Email senders ────────────────────────────────────────────────────────────

export async function sendVerificationEmail(to: string, name: string, token: string) {
  const link = `${APP_URL}/verify-email?token=${token}`
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Confirme seu email`,
    html: baseTemplate('Confirme seu endereço de email', `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Clique no botão abaixo para confirmar seu email e ativar sua conta:</p>
      <a class="btn" href="${link}">Confirmar email</a>
      <p>Ou copie o link: <br><code>${link}</code></p>
      <p>O link expira em <strong>24 horas</strong>.</p>
    `),
  })
}

export async function sendPasswordResetEmail(to: string, name: string, token: string) {
  const link = `${APP_URL}/reset-password?token=${token}`
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Redefinição de senha`,
    html: baseTemplate('Redefinir senha', `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Recebemos uma solicitação para redefinir a senha da sua conta.</p>
      <a class="btn" href="${link}">Redefinir senha</a>
      <p>Ou copie o link: <br><code>${link}</code></p>
      <p>O link expira em <strong>1 hora</strong>. Se não foi você, ignore este email.</p>
    `),
  })
}

export async function sendInviteEmail(
  to: string,
  token: string,
  orgName: string,
  inviterName: string,
) {
  const link = `${APP_URL}/invite/accept?token=${token}`
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Convite para ${orgName}`,
    html: baseTemplate(`Você foi convidado para ${orgName}`, `
      <p><strong>${inviterName}</strong> convidou você para colaborar em <strong>${orgName}</strong> no ${APP_NAME}.</p>
      <a class="btn" href="${link}">Aceitar convite</a>
      <p>Ou copie o link: <br><code>${link}</code></p>
      <p>O link expira em <strong>72 horas</strong>.</p>
    `),
  })
}

export async function sendBackupOtpEmail(to: string, name: string, code: string) {
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Código de confirmação de backup`,
    html: baseTemplate('Confirmação de exportação de backup', `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Você solicitou a exportação do backup da sua organização.</p>
      <p>Use o código abaixo para confirmar a operação:</p>
      <div style="text-align:center;margin:24px 0;">
        <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#0f172a;background:#f1f5f9;padding:12px 24px;border-radius:8px;">${code}</span>
      </div>
      <p>O código expira em <strong>15 minutos</strong>.</p>
      <p style="color:#ef4444;font-size:13px;">⚠️ Se não foi você quem solicitou esta exportação, entre em contato com o suporte imediatamente.</p>
    `),
  })
}

/**
 * "Seu novo link de acesso" — resposta ao /api/auth/magic/resend.
 * É a recuperação self-service do usuário sem senha: o email dele é a
 * credencial, então reemitir o link resolve qualquer link morto.
 */
export async function sendMagicAccessEmail(opts: { to: string; name: string; link: string }) {
  const { to, name, link } = opts;
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Seu link de acesso`,
    html: baseTemplate("Seu link de acesso", `
      <p>Olá${name ? `, <strong>${name}</strong>` : ""}!</p>
      <p>Você pediu um novo link para entrar no ${APP_NAME}. Clique abaixo — não precisa de senha:</p>
      <a class="btn" href="${link}">Entrar agora →</a>
      <p style="font-size:13px;color:#64748b;">O link é de uso único e vale por 7 dias. Se não foi você, ignore este email.</p>
    `, to),
  });
}

export async function sendWelcomeEmail(to: string, name: string, orgName: string) {
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Bem-vindo(a)!`,
    html: baseTemplate(`Bem-vindo(a), ${name}!`, `
      <p>Sua organização <strong>${orgName}</strong> foi criada com sucesso.</p>
      <p>Você tem <strong>7 dias para experimentar</strong> todos os recursos.</p>
      <a class="btn" href="${await magicLinkOrFallback(to, '/welcome', `${APP_URL}/login?redirect=%2Fwelcome`)}">Acessar o sistema</a>
    `),
  })
}

export async function sendSignupSetPasswordEmail(to: string, name: string, orgName: string, token: string) {
  const link = `${APP_URL}/reset-password?token=${token}`
  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Sua conta foi criada — defina sua senha`,
    html: baseTemplate(`Bem-vindo(a) ao ${APP_NAME}, ${name}!`, `
      <p>Sua conta e o período de <strong>7 dias para experimentar</strong> da organização <strong>${orgName}</strong> foram ativados com sucesso!</p>
      <p>Para acessar o sistema, clique abaixo e defina sua senha:</p>
      <a class="btn" href="${link}">Definir minha senha</a>
      <p style="font-size:13px;color:#64748b;">Ou copie o link: <br><code>${link}</code></p>
      <p style="font-size:13px;color:#64748b;">O link expira em <strong>72 horas</strong>. Se você não se cadastrou, ignore este email.</p>
    `),
  })
}

export async function sendCertidaoAlertEmail(
  to: string,
  name: string,
  certidao: { tipo: string; orgaoEmissor: string; dataVencimento: Date; daysRemaining: number },
) {
  const venc = certidao.dataVencimento.toLocaleDateString('pt-BR')
  const urgency = certidao.daysRemaining <= 3
    ? '🔴 <strong>URGENTE</strong>'
    : certidao.daysRemaining <= 7
    ? '🟠 Atenção'
    : '🟡 Aviso'

  const subject =
    certidao.daysRemaining <= 0
      ? `[${APP_NAME}] Certidão VENCIDA: ${certidao.tipo}`
      : `[${APP_NAME}] Certidão vence em ${certidao.daysRemaining} dia(s): ${certidao.tipo}`

  const bodyText =
    certidao.daysRemaining <= 0
      ? `<p>A certidão abaixo está <strong>VENCIDA</strong>. Providencie a renovação imediatamente.</p>`
      : `<p>${urgency} — a certidão abaixo vence em <strong>${certidao.daysRemaining} dia(s)</strong> (${venc}).</p>`

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject,
    html: baseTemplate('Alerta de Certidão', `
      <p>Olá, <strong>${name}</strong>!</p>
      ${bodyText}
      <table style="width:100%;border-collapse:collapse;margin:16px 0;">
        <tr><td style="color:#64748b;padding:4px 0;width:140px">Tipo</td><td><strong>${certidao.tipo}</strong></td></tr>
        <tr><td style="color:#64748b;padding:4px 0">Órgão emissor</td><td>${certidao.orgaoEmissor}</td></tr>
        <tr><td style="color:#64748b;padding:4px 0">Vencimento</td><td>${venc}</td></tr>
      </table>
      <a class="btn" href="${await magicLinkOrFallback(to, '/certidoes', `${APP_URL}/certidoes`)}">Ver Carteira de Certidões</a>
    `, to),
  })
}

// ─── Alerta de keyword em monitoramento de sessão ────────────────────────────

export async function sendBidMonitorKeywordAlert(
  to: string,
  name: string,
  data: {
    label: string;
    url: string;
    keywords: string[];
    messages: Array<{ sender: string; text: string; timestamp: string; lote?: string }>;
  },
) {
  const kwList = data.keywords.map((k) => `<strong>${k}</strong>`).join(", ");
  const msgRows = data.messages
    .map(
      (m) =>
        `<tr>
          <td style="color:#64748b;padding:4px 8px;white-space:nowrap">${m.timestamp}</td>
          <td style="color:#64748b;padding:4px 8px;white-space:nowrap">${m.sender}${m.lote ? ` <span style="color:#94a3b8">[${m.lote}]</span>` : ""}</td>
          <td style="padding:4px 8px">${m.text}</td>
        </tr>`,
    )
    .join("");

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] 🔔 Alerta no pregão: ${data.label}`,
    html: baseTemplate("Alerta de Monitoramento de Sessão", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Uma ou mais palavras-chave foram detectadas no chat do pregão <strong>${data.label}</strong>:</p>
      <p style="background:#fef9c3;padding:8px 12px;border-radius:4px;border-left:3px solid #ca8a04">
        Palavras detectadas: ${kwList}
      </p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9">
            <th style="text-align:left;padding:6px 8px">Horário</th>
            <th style="text-align:left;padding:6px 8px">Remetente</th>
            <th style="text-align:left;padding:6px 8px">Mensagem</th>
          </tr>
        </thead>
        <tbody>${msgRows}</tbody>
      </table>
      <a class="btn" href="${await magicLinkOrFallback(to, '/monitor', `${APP_URL}/monitor`)}">Ver Monitoramento</a>
      <p style="margin-top:12px"><a href="${data.url}" style="color:#2563eb">Acessar sessão original →</a></p>
    `, to),
  })
}

// ─── Alerta Scanner PNCP ──────────────────────────────────────────────────────

export async function sendPncpMatchAlert(
  to: string,
  name: string,
  data: {
    keyword:        string;
    objeto:         string;
    orgao:          string;
    uf:             string;
    valor:          number | null;
    dataPublicacao: Date;
    pncpUrl:        string;
    alertsUrl:      string;
  },
) {
  const valorStr = data.valor
    ? data.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "Não informado";

  const dataStr = data.dataPublicacao.toLocaleDateString("pt-BR");

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] 🔍 Nova licitação PNCP: "${data.keyword}"`,
    html: baseTemplate("Nova licitação encontrada no PNCP", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>O Scanner PNCP encontrou uma nova licitação correspondente à sua palavra-chave:</p>
      <div style="background:#eff6ff;border-left:3px solid #2563eb;padding:12px 16px;border-radius:4px;margin:16px 0;">
        <p style="margin:0 0 4px;color:#1e40af;font-weight:600">🔑 Keyword: ${data.keyword}</p>
        <p style="margin:0 0 8px;font-size:15px;color:#1e3a8a;font-weight:500">${data.objeto}</p>
        <table style="width:100%;font-size:13px;color:#475569">
          <tr>
            <td style="padding:2px 0;width:110px"><strong>Órgão:</strong></td>
            <td>${data.orgao}${data.uf ? ` — ${data.uf}` : ""}</td>
          </tr>
          <tr>
            <td style="padding:2px 0"><strong>Publicado em:</strong></td>
            <td>${dataStr}</td>
          </tr>
          <tr>
            <td style="padding:2px 0"><strong>Valor estimado:</strong></td>
            <td>${valorStr}</td>
          </tr>
        </table>
      </div>
      <a class="btn" href="${data.alertsUrl}">Ver todos os alertas</a>
      <p style="margin-top:12px"><a href="${data.alertsUrl}" style="color:#2563eb">Ver detalhes no LiciteAgora →</a></p>
      <p style="color:#94a3b8;font-size:12px;margin-top:16px">
        Para gerenciar suas palavras-chave, acesse <a href="${data.alertsUrl}" style="color:#94a3b8">Scanner PNCP</a> no Controle.
      </p>
    `, to),
  })
}

// ─── Digest PNCP (um email por execução do cron, com todas as licitações) ─────

export interface PncpDigestItem {
  keyword:        string
  objeto:         string
  orgao:          string
  uf:             string | null
  valor:          number | null
  dataPublicacao: Date
  pncpUrl:        string
  score:          number
  tags:           string[]
  familia?:       Familia
  modalidadeNome?: string | null
  linkSistemaOrigem?: string | null
}

export async function sendPncpDigestAlert(
  to: string,
  name: string,
  items: PncpDigestItem[],
  opts?: { trialDaysLeft?: number },
) {
  // Ordena: familias prioritarias (dispensa/inexig/credenciamento) primeiro, depois por score
  const sorted = [...items].sort((a, b) => {
    const pa = a.familia && FAMILIAS_PRIORITARIAS.has(a.familia) ? 1 : 0
    const pb = b.familia && FAMILIAS_PRIORITARIAS.has(b.familia) ? 1 : 0
    if (pa !== pb) return pb - pa
    return b.score - a.score
  })
  const count  = sorted.length
  const dateStr = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })
  // Este é o email de PRODUTO que dispara todo dia — é ele que constrói o
  // hábito de retorno. Sem magic link, o usuário passwordless clica no
  // celular e bate no /login: o email mais frequente devolvia exatamente ao
  // muro que o magic link veio derrubar.
  // Destino: /pncp (lista filtrada do usuário), não /alerts (buscador global).
  const alertsUrl = await magicLinkOrFallback(to, '/pncp', `${APP_URL}/pncp`)
  // Faixa de trial em TODO digest: o email que o usuário mais abre é o
  // lugar certo pra lembrar que o teste acaba — magic link direto pro
  // checkout (clicou, tá logado na página de planos).
  const trialBanner = opts?.trialDaysLeft != null && opts.trialDaysLeft >= 0
    ? `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:12px 16px;margin:0 0 16px;text-align:center;">
        <p style="color:#9a3412;font-size:13px;margin:0;">⏳ Seu teste grátis termina em <strong>${opts.trialDaysLeft} ${opts.trialDaysLeft === 1 ? "dia" : "dias"}</strong> — <a href="${await magicLinkOrFallback(to, '/config/plan', `${APP_URL}/config/plan`)}" style="color:#9a3412;font-weight:700;">garanta por ${await precoAssinatura(to)} →</a></p>
      </div>`
    : ""

  // Resumo por familia
  const porFamilia = new Map<Familia, number>()
  for (const item of sorted) {
    if (item.familia) {
      porFamilia.set(item.familia, (porFamilia.get(item.familia) ?? 0) + 1)
    }
  }
  const resumoHtml = [...porFamilia.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([fam, qtd]) => {
      const e = estiloDaFamilia(fam)
      return `<span style="display:inline-block;background:${e.bg};color:${e.fg};font-size:11px;font-weight:700;padding:3px 10px;border-radius:10px;margin:0 4px 4px 0;">${e.rotulo}: ${qtd}</span>`
    }).join('')

  const cards = sorted.map((item) => {
    const objeto   = item.objeto.length > 120 ? item.objeto.slice(0, 120) + "…" : item.objeto
    const valorStr = item.valor
      ? item.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
      : "Não informado"
    const dataStr  = item.dataPublicacao.toLocaleDateString("pt-BR")
    const ufPart   = item.uf ? ` — ${item.uf}` : ""

    // Badge colorido por familia
    const famBadge = item.familia ? (() => {
      const e = estiloDaFamilia(item.familia)
      return `<span style="display:inline-block;background:${e.bg};color:${e.fg};font-size:10px;font-weight:700;padding:2px 8px;border-radius:10px;margin-right:6px;border:1px solid ${e.border};">${e.rotulo}</span>`
    })() : ""

    const tagsHtml = item.tags.length
      ? `<div style="margin-top:6px">${item.tags.map((t) =>
          `<span style="display:inline-block;background:#fef3c7;color:#92400e;font-size:10px;font-weight:700;padding:2px 7px;border-radius:8px;margin-right:4px;">${t}</span>`
        ).join("")}</div>`
      : ""
    const scoreW = Math.min(100, Math.max(0, item.score))

    return `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin:12px 0;${item.familia && FAMILIAS_PRIORITARIAS.has(item.familia) ? 'border-left:4px solid #22c55e;' : ''}">
      <div style="margin-bottom:8px;">${famBadge}<span style="display:inline-block;background:#eff6ff;color:#1d4ed8;font-size:11px;font-weight:700;padding:2px 10px;border-radius:12px;text-transform:uppercase;letter-spacing:0.05em;">🔑 ${item.keyword}</span></div>
      <p style="font-size:14px;font-weight:600;color:#0f172a;margin:0 0 10px;line-height:1.5;">${objeto}</p>
      <table style="width:100%;font-size:12px;color:#64748b;border-collapse:collapse;">
        <tr><td style="padding:2px 0;width:90px;color:#94a3b8;font-size:11px;">Órgão</td><td>${item.orgao}${ufPart}</td></tr>
        <tr><td style="padding:2px 0;color:#94a3b8;font-size:11px;">Publicado</td><td>${dataStr}</td></tr>
        <tr><td style="padding:2px 0;color:#94a3b8;font-size:11px;">Valor est.</td><td>${valorStr}</td></tr>
      </table>
      ${tagsHtml}
      <div style="height:4px;background:#e2e8f0;border-radius:2px;margin:10px 0 8px;">
        <div style="height:4px;background:linear-gradient(90deg,#22c55e,#16a34a);border-radius:2px;width:${scoreW}%;"></div>
      </div>
      <a href="${alertsUrl}" style="display:inline-block;background:#2563eb;color:#fff;padding:6px 14px;border-radius:5px;text-decoration:none;font-size:12px;font-weight:600;">Ver no LiciteAgora →</a>
      ${item.linkSistemaOrigem ? (() => {
        const portal = getPortalInfo(item.linkSistemaOrigem)?.label ?? getPortalFallbackLabel(item.linkSistemaOrigem)
        return `<a href="${item.linkSistemaOrigem}" target="_blank" rel="noopener" style="display:inline-block;background:#fff;color:#b45309;padding:6px 14px;border-radius:5px;text-decoration:none;font-size:12px;font-weight:700;margin-left:6px;border:1.5px solid #f59e0b;">⚡ Sala: ${portal} →</a>`
      })() : ""}
    </div>`
  }).join("")

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f1f5f9;margin:0;padding:24px 0;">
<div style="max-width:600px;margin:auto;padding:0 16px;">
  <div style="background:linear-gradient(135deg,#1e40af,#2563eb);border-radius:12px 12px 0 0;padding:28px 32px;text-align:center;">
    <div style="display:inline-block;background:#fff;color:#1e40af;font-size:28px;font-weight:800;border-radius:50%;width:56px;height:56px;line-height:56px;text-align:center;margin-bottom:12px;">${count}</div>
    <h1 style="color:#fff;font-size:22px;margin:0 0 6px;font-weight:700;">${count} nova${count > 1 ? "s" : ""} licitaç${count > 1 ? "ões" : "ão"} encontrada${count > 1 ? "s" : ""}</h1>
    <p style="color:#bfdbfe;font-size:14px;margin:0;">Scanner PNCP — ${dateStr}</p>
  </div>
  <div style="background:#fff;padding:24px 32px;">
    ${trialBanner}
    <div style="background:#0b1220;border-radius:10px;padding:22px 18px;margin:0 0 16px;border:1px solid #1e293b;">
      <p style="color:#34d399;font-size:10px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;margin:0 0 6px;text-align:center;">Checklist inteligente para licitações</p>
      <p style="color:#fff;font-size:19px;font-weight:800;margin:0 0 4px;text-align:center;line-height:1.3;">Do edital à entrega:<br><span style="color:#fb923c;">nada fica para trás.</span></p>
      <p style="color:#94a3b8;font-size:12px;margin:0 0 14px;text-align:center;">IA, dados de mercado, documentos e alertas num único lugar</p>
      <table style="width:100%;border-collapse:separate;border-spacing:0 6px;font-size:12px;">
        ${[
          ["📡","Radar diário de oportunidades","PNCP, DOU, BLL e ComprasNet num só lugar","MONITORAMENTO","#34d399"],
          ["🤖","IA que lê o edital","Resumo, exigências, prazos e pontos de atenção","ANÁLISE INTELIGENTE","#34d399"],
          ["💰","Preço praticado","Atas e empenhos pra formar seu preço","DADOS DE MERCADO","#fbbf24"],
          ["⚔️","Mapa de concorrentes","Quem disputa, onde atua e como performa","ESTRATÉGIA","#34d399"],
          ["🏛️","PCA antecipado","Demandas antes da publicação do edital","ANTECIPAÇÃO","#34d399"],
          ["📝","Elaboração de propostas","Organize informações e ganhe velocidade no envio","PROPOSTA","#34d399"],
          ["📦","Atas e empenhos até a entrega","Acompanhe o processo depois da vitória","PÓS-VENDA","#fbbf24"],
          ["📄","Certidões sob controle","Validades, alertas e documentos em dia","DOCUMENTAÇÃO","#34d399"],
          ["✍️","Declarações e impugnações","Documentos certos no fluxo correto","SUPORTE","#fbbf24"],
          ["📈","Painel de desempenho","Indicadores pra melhorar seus resultados","GESTÃO","#34d399"],
        ].map(([ic,t,d,tag,cor]) => `
        <tr><td style="background:#111c33;border:1px solid #1e293b;border-radius:8px;padding:9px 12px;">
          <table style="width:100%;border-collapse:collapse;"><tr>
            <td style="width:22px;vertical-align:top;font-size:14px;">${ic}</td>
            <td><span style="color:#fff;font-weight:700;font-size:12.5px;">${t}</span><br>
            <span style="color:#94a3b8;font-size:11.5px;">${d}</span><br>
            <span style="color:${cor};font-size:9px;font-weight:800;letter-spacing:0.08em;">${tag}</span></td>
          </tr></table>
        </td></tr>`).join("")}
      </table>
      <table style="width:100%;margin-top:8px;"><tr>
        <td style="background:linear-gradient(135deg,#1e3a8a,#0e7490);border-radius:8px;padding:14px;text-align:center;">
          <span style="color:#a5f3fc;font-size:10px;font-weight:800;letter-spacing:0.1em;">TUDO EM UMA ASSINATURA</span><br>
          <span style="color:#fff;font-size:14px;font-weight:700;">Mais oportunidades. Mais organização. Mais controle.</span><br>
          <a href="${await magicLinkOrFallback(to, '/config/plan', `${APP_URL}/config/plan`)}" style="display:inline-block;background:#f97316;color:#fff;padding:10px 26px;border-radius:6px;text-decoration:none;font-size:14px;font-weight:800;margin-top:8px;">ASSINE AGORA — ${await precoAssinatura(to)} →</a>
        </td>
      </tr></table>
    </div>
    <p style="color:#475569;font-size:14px;margin:0 0 4px;">Olá, <strong>${name}</strong>!</p>
    <p style="color:#475569;font-size:14px;margin:0 0 16px;">O Scanner PNCP monitorou suas palavras-chave e encontrou as seguintes licitações:</p>
    ${resumoHtml ? `<div style="margin-bottom:16px;">${resumoHtml}</div>` : ""}
    ${cards}
  </div>
  <div style="background:#f8fafc;border-radius:0 0 12px 12px;padding:20px 32px;text-align:center;border-top:1px solid #e2e8f0;">
    <p style="color:#64748b;font-size:13px;margin:0 0 8px;">Gerencie suas palavras-chave e veja todos os alertas:</p>
    <a href="${alertsUrl}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:13px;font-weight:600;">Acessar Scanner PNCP →</a>
    <p style="color:#94a3b8;font-size:11px;margin-top:16px;">${APP_NAME} — Este email foi enviado automaticamente. Não responda.<br><a href="${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}" style="color:#94a3b8;text-decoration:underline;">Descadastrar</a> · <a href="${APP_URL}/privacidade" style="color:#94a3b8;text-decoration:underline;">Privacidade</a></p>
  </div>
</div>
</body>
</html>`

  // Subject com o MAIOR valor real do lote — "R$ em jogo" abre mais
  // email que "N licitações encontradas" (resumo neutro não gera retorno).
  const maxValor = Math.max(0, ...sorted.map((i) => i.valor ?? 0));
  const valorTxt = maxValor > 0
    ? maxValor >= 1_000_000
      ? `R$ ${(maxValor / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`
      : `R$ ${Math.round(maxValor / 1000)} mil`
    : "";
  const subject = count === 1
    ? `[${APP_NAME}] 1 nova licitação${valorTxt ? ` — ${valorTxt}` : ""}: "${sorted[0].keyword}"`
    : `[${APP_NAME}] ${count} novas licitações${valorTxt ? ` · até ${valorTxt} em disputa` : " no seu radar"}`;

  await sendEmailOrThrow({ from: FROM, to, subject, html })
}

// ─── Alerta de capacidade do sistema (superadmin) ─────────────────────────────

export async function sendCapacityAlert(
  to: string,
  data: {
    level: "warn" | "critical";
    totalMonitors: number;
    warnThreshold: number;
    criticalThreshold: number;
    capacityPct: number;
  },
) {
  const isWarn     = data.level === "warn";
  const icon       = isWarn ? "🟡" : "🔴";
  const levelLabel = isWarn ? "Atenção" : "CRÍTICO";
  const color      = isWarn ? "#ca8a04" : "#dc2626";
  const bgColor    = isWarn ? "#fefce8" : "#fef2f2";

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] ${icon} Capacidade ${levelLabel}: ${data.totalMonitors} monitores ativos`,
    html: baseTemplate(`${icon} Alerta de Capacidade do Sistema`, `
      <p>O sistema de monitoramento de pregões atingiu <strong>${data.capacityPct}% da capacidade</strong>.</p>
      <div style="background:${bgColor};border:1px solid ${color};border-radius:6px;padding:16px;margin:16px 0;">
        <p style="margin:0;color:${color};font-weight:600">${icon} Nível: ${levelLabel}</p>
        <p style="margin:8px 0 0">Monitores ativos: <strong>${data.totalMonitors}</strong></p>
        <p style="margin:4px 0 0">Threshold de aviso: <strong>${data.warnThreshold}</strong></p>
        <p style="margin:4px 0 0">Threshold crítico: <strong>${data.criticalThreshold}</strong></p>
      </div>
      <p><strong>Ação recomendada:</strong></p>
      <ul style="color:#475569">
        <li>Aumentar o número de workers (maxConcurrency)</li>
        <li>Aumentar o intervalo de polling (intervalSeconds)</li>
        <li>Provisionar infraestrutura adicional (QStash / workers dedicados)</li>
      </ul>
      <a class="btn" href="${APP_URL}/admin">Acessar Painel Admin</a>
    `),
  })
}

// ─── Alerta da extensão Chrome (keyword detectada em sessão) ──────────────────

export async function sendExtensionKeywordAlert(
  to: string,
  name: string,
  data: {
    keywords: string[];
    sessionTitle?: string;
    sessionUrl: string;
    textSnippet?: string;
  },
) {
  const kwList = data.keywords.map((k) => `<strong>${k}</strong>`).join(", ");
  const snippet = data.textSnippet
    ? `<blockquote style="color:#475569;border-left:3px solid #cbd5e1;padding:8px 12px;margin:12px 0;font-style:italic">${data.textSnippet.slice(0, 500)}</blockquote>`
    : "";

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] 🔔 Palavra-chave detectada na sessão`,
    html: baseTemplate("Alerta da Extensão de Monitoramento", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>A extensão detectou palavras-chave monitoradas durante a sessão de pregão:</p>
      <p style="background:#fef9c3;padding:8px 12px;border-radius:4px;border-left:3px solid #ca8a04">
        Palavras detectadas: ${kwList}
      </p>
      ${data.sessionTitle ? `<p><strong>Sessão:</strong> ${data.sessionTitle}</p>` : ""}
      ${snippet}
      <a class="btn" href="${data.sessionUrl}">Acessar sessão</a>
    `),
  })
}

// ─── Email de prospecção de licitantes (PVP — Permissionless Value Proposition) ──
//
// Estratégia validada (Jordan Crawford / Blueprint, Tarka, eesier Brasil):
//   - Email curto (75-125 palavras) — Lemlist: 120 words = 52% booking vs 20% em 300
//   - Entrega valor ANTES de pedir qualquer coisa (contrato real do prospect no PNCP)
//   - CTA = pergunta sim/não, não "assine agora" — Gong Labs: 68% positive vs 41% meeting CTA
//   - Subject personalizado com valor do contrato — Woodpecker: +142% reply
//   - Subject 3-5 palavras, sem clickbait
//   - Âncora de valor no BLL (R$ 600/contrato) — não em concorrentes
//   - Opt-out visível (LGPD)
//
// Cadência: este é o Email 1 (D1). Follow-ups em D4, D8, D14, D21 via OutreachSequence.

export type ProspectoContrato = {
  objeto:       string | null;
  valor:        number | null;
  nomeOrgao:    string | null;
  uf:           string | null;
  dataAssinatura: string | null;
};

export async function sendProspectoOutreach(params: {
  to:                  string;
  nomeEmpresa:         string;
  nomeFantasia?:       string | null;
  totalContratos:      number;
  valorTotal:          number;
  ufsAtuacao:          string[];
  contratos:           ProspectoContrato[];
  ultimaHomologacao?:  UltimaHomologacao;
  unsubscribeToken?:   string;
  signupLink?:         string; // link com signupToken pré-preenchido (opcional)
  totalMapeado?:       number; // total de contratos já mapeados (prova de escala)
}) {
  const {
    to, nomeEmpresa, nomeFantasia, totalContratos,
    valorTotal, ufsAtuacao, contratos, ultimaHomologacao, unsubscribeToken, signupLink,
    totalMapeado,
  } = params;

  const nomeDisplay = nomeFantasia || nomeEmpresa;
  const primeiroNome = nomeDisplay.split(" ")[0];

  const fmtBRL = (v: number) =>
    v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

  const fmtDate = (s: string | null) => {
    if (!s) return "";
    try {
      return new Date(s.includes("T") ? s : s + "T12:00:00")
        .toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
    } catch { return s; }
  };

  const ufsStr = ufsAtuacao.length > 0
    ? ufsAtuacao.slice(0, 3).join(", ")
    : "diversas regiões";

  // Pega o contrato mais recente (não 5 — email curto)
  const contratoRecente = contratos[0];
  const orgaoRecente = contratoRecente?.nomeOrgao ?? ultimaHomologacao?.nomeOrgao ?? "";
  const valorRecente = contratoRecente?.valor ?? ultimaHomologacao?.valor ?? 0;
  const dataRecente = contratoRecente?.dataAssinatura ?? ultimaHomologacao?.dataAssinatura ?? null;

  const unsubLink = `${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}`;
  const hpLink = honeypotLink(to);

  const link = signupLink ?? `${APP_URL}/signup?utm_source=outreach&utm_medium=email&utm_campaign=licitantes_pvp`;

  // Subject: personalizado com valor do contrato (3-5 palavras + valor)
  const orgaoCurto = orgaoRecente?.split(" ").slice(0, 4).join(" ");
  const subject = valorRecente > 0
    ? `${primeiroNome}, sua empresa ganhou ${fmtBRL(valorRecente)} com ${orgaoCurto ?? "órgão público"}`
    : `${primeiroNome}, encontrei ${totalContratos} contratos de ${nomeDisplay.split(" ")[0]} no PNCP`;

  // HTML — PVP puro: mostra o contrato real, pede pergunta sim/não
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f8fafc;margin:0;padding:24px 16px;}
  .wrap{max-width:520px;margin:auto;}
  .card{background:#fff;border-radius:12px;padding:32px 28px;box-shadow:0 1px 6px rgba(0,0,0,0.08);}
  p{color:#475569;line-height:1.65;font-size:15px;margin:0 0 14px;}
  .contrato{background:#fff7ed;border-left:4px solid #f07a0a;padding:14px 16px;border-radius:0 8px 8px 0;margin:18px 0;}
  .contrato .orgao{color:#c2410c;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px;}
  .contrato .valor{color:#0f172a;font-size:22px;font-weight:800;margin:0 0 4px;}
  .contrato .objeto{color:#475569;font-size:13px;margin:0;line-height:1.5;}
  .bll{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:12px 14px;margin:16px 0;}
  .bll p{margin:0;font-size:13px;color:#92400e;line-height:1.5;}
  .cta{display:inline-block;background:#f07a0a;color:#fff!important;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;margin:16px 0 8px;}
  .footer{color:#94a3b8;font-size:11px;margin-top:24px;padding-top:14px;border-top:1px solid #f1f5f9;line-height:1.7;}
  .footer a{color:#94a3b8;}
  .logo{font-size:16px;font-weight:800;color:#1c3572;margin-bottom:20px;display:block;}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <span class="logo">⚡ LiciteAgora</span>

    <p>Olá ${primeiroNome},</p>

    <p>Pesquisamos o histórico da <strong>${nomeDisplay}</strong> no PNCP — vimos que vocês faturaram <strong>${fmtBRL(valorTotal)}</strong> em ${totalContratos} contrato${totalContratos !== 1 ? "s" : ""} públicos, atuando em ${ufsStr}.</p>

    ${contratoRecente ? `
    <div class="contrato">
      <p class="orgao">${orgaoRecente ?? "Órgão público"}</p>
      <p class="valor">${fmtBRL(valorRecente)}</p>
      <p class="objeto">${contratoRecente.objeto ? contratoRecente.objeto.slice(0, 140) + (contratoRecente.objeto.length > 140 ? "…" : "") : "Contrato público"}${dataRecente ? ` · ${fmtDate(dataRecente)}` : ""}</p>
    </div>` : ""}

    <p>Encontrei algo que pode te interessar: nas últimas semanas, <strong>${orgaoRecente ? orgaoRecente.split(" ")[0] : "órgãos públicos"}</strong> e outros órgãos onde vocês já venceram publicaram novos editais do mesmo segmento.</p>

    <div class="bll">
      <p>💡 Você sabia? O BLL cobra <strong>R$ 600 por contrato ganho</strong>. O LiciteAgora custa menos que isso <strong>por mês</strong> — e te ajuda a <strong>ganhar mais contratos</strong>, não só participar dos dele.</p>
    </div>

    <p><strong>Posso te enviar a lista de editais mais alinhados ao perfil de vocês esta semana?</strong></p>

    ${link ? `<a class="cta" href="${link}">Ver meus editais no LiciteAgora →</a>` : ""}

    <p style="font-size:13px;color:#94a3b8;margin-top:14px;">
      Os dados são públicos do PNCP, só organizamos pra você.${totalMapeado ? ` Já mapeamos <strong>${totalMapeado.toLocaleString("pt-BR")} registros</strong> lá.` : ""}
    </p>

    <div class="footer">
      ${APP_NAME} · <a href="https://www.liciteagora.com.br">liciteagora.com.br</a><br>
      Você recebeu este email pois sua empresa consta em contratos públicos no PNCP.<br>
      <a href="${unsubLink}">Descadastrar</a>
    </div>
    ${honeypotHtml(hpLink)}
  </div>
</div>
</body>
</html>`;

  // Text version (plain text — melhor deliverability)
  const text = `Olá ${primeiroNome},

Pesquisamos o histórico da ${nomeDisplay} no PNCP — vimos que vocês faturaram ${fmtBRL(valorTotal)} em ${totalContratos} contratos públicos, atuando em ${ufsStr}.

${contratoRecente ? `Contrato mais recente:
${orgaoRecente ?? "Órgão público"} — ${fmtBRL(valorRecente)}
${contratoRecente.objeto ? contratoRecente.objeto.slice(0, 140) : ""}

` : ""}Encontrei novos editais do mesmo segmento onde vocês já venceram.

Você sabia? O BLL cobra R$ 600 por contrato ganho. O LiciteAgora custa menos que isso por mês — e te ajuda a ganhar mais contratos.

Posso te enviar a lista de editais mais alinhados ao perfil de vocês esta semana?

Os dados são públicos do PNCP, só organizamos pra você.${totalMapeado ? ` Já mapeamos ${totalMapeado.toLocaleString("pt-BR")} registros lá.` : ""}
${link ? `Ver no LiciteAgora: ${link}` : ""}

---
${APP_NAME} · liciteagora.com.br
Descadastrar: ${unsubLink}`.trim();

  await sendEmailOrThrow({
    // D1 é o email FRIO de maior volume e era o único da cadência de
    // prospecção saindo do remetente transacional (noreply@) — o mesmo que
    // entrega alerta de edital, reset de senha e digest dos clientes
    // pagantes. Um pico de complaint aqui queimaria a reputação do domínio
    // inteiro, e o produto é entregue por email: churn e chargeback no mesmo
    // dia. Agora usa o remetente de prospecção, que deve apontar para um
    // SUBDOMÍNIO separado via EMAIL_REMETENTE_EMAIL (ver AGENTS.md).
    from:    prospectFrom(),
    replyTo: prospectReplyTo(),
    to,
    subject,
    html,
    text,
  });
}

// ─── Follow-ups da cadência PVP (D4, D8, D14, D21) ────────────────────────────
//
// Cada follow-up entrega valor independente de resposta (permissionless).
// Validado: 42% das replies vêm de follow-ups (Instantly/Belkins).

export async function sendProspectoFollowUp(params: {
  to:              string;
  nomeEmpresa:     string;
  nomeFantasia?:   string | null;
  step:            2 | 3 | 4 | 5; // D4, D8, D14, D21
  editaisResumo?:  { orgao: string; objeto: string; valor: number | null; fechaEm: string | null }[];
  concorrenteExemplo?: { nome: string; valor: number; orgao: string } | null;
  unsubscribeToken?: string;
  signupLink?:     string;
}) {
  const {
    to, nomeEmpresa, nomeFantasia, step, editaisResumo, concorrenteExemplo, unsubscribeToken, signupLink,
  } = params;

  const nomeDisplay = nomeFantasia || nomeEmpresa;
  const primeiroNome = nomeDisplay.split(" ")[0];

  const fmtBRL = (v: number) =>
    v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

  const unsubLink = `${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}`;
  const hpLink = honeypotLink(to);

  const link = signupLink ?? `${APP_URL}/signup?utm_source=outreach&utm_medium=email&utm_campaign=licitantes_followup`;

  let subject = "";
  let htmlBody = "";
  let textBody = "";

  if (step === 2) {
    // D4 — Cumpre a promessa: entrega editais (permissionless)
    subject = `re: os editais que prometi para ${nomeDisplay.split(" ")[0]}`;
    const editaisList = (editaisResumo ?? []).slice(0, 3).map((e, i) => `
      <p style="margin:0 0 8px;font-size:14px;color:#0f172a;">
        <strong>${i + 1}.</strong> ${e.orgao} — ${e.objeto.slice(0, 80)}${e.objeto.length > 80 ? "…" : ""}<br>
        <span style="color:#16a34a;font-weight:700;">${e.valor ? fmtBRL(e.valor) : "Valor a definir"}</span>
        ${e.fechaEm ? ` · fecha ${e.fechaEm}` : ""}
      </p>`).join("");

    htmlBody = `
      <p>${primeiroNome},</p>
      <p>Como não tive resposta, montei a lista mesmo assim. Aqui estão os 3 editais mais alinhados à <strong>${nomeDisplay}</strong>:</p>
      <div style="margin:16px 0;">${editaisList || "<p style='font-size:14px;color:#64748b;'>Não há editais novos do seu segmento nesta semana — mas assim que sair um, posso te avisar.</p>"}</div>
      <p>Se quiser que eu monitore automaticamente e te avise no WhatsApp assim que sair algo novo do seu segmento, é só me dizer.</p>
    `;
    textBody = `${primeiroNome},

Como não tive resposta, montei a lista mesmo assim. Aqui estão os 3 editais mais alinhados à ${nomeDisplay}:

${(editaisResumo ?? []).slice(0, 3).map((e, i) => `${i + 1}. ${e.orgao} — ${e.objeto.slice(0, 80)}
   ${e.valor ? fmtBRL(e.valor) : ""} ${e.fechaEm ? `· fecha ${e.fechaEm}` : ""}`).join("\n\n")}

Se quiser que eu monitore automaticamente e te avise no WhatsApp, é só me dizer.`;
  } else if (step === 3) {
    // D8 — Prova social + dor (concorrente ganhando)
    subject = `re: ${concorrenteExemplo?.nome?.split(" ")[0] ?? "concorrente"} ganhou ${concorrenteExemplo ? fmtBRL(concorrenteExemplo.valor) : "contrato"} no seu segmento`;
    htmlBody = `
      <p>${primeiroNome},</p>
      <p>Só mais um exemplo: a <strong>${concorrenteExemplo?.nome ?? "empresa concorrente"}</strong> (mesmo segmento de vocês) ganhou um contrato de <strong>${concorrenteExemplo ? fmtBRL(concorrenteExemplo.valor) : "R$ X"}</strong> com ${concorrenteExemplo?.orgao ?? "órgão público"} no mês passado.</p>
      <p>Eles receberam o alerta do edital 2h após publicação, analisaram com IA em 40 segundos, e precificaram com base nos preços que o governo já pagou pelo mesmo item.</p>
      <p>Quer que eu rode a mesma análise para os próximos editais do seu segmento? Levo 5 minutos.</p>
    `;
    textBody = `${primeiroNome},

Só mais um exemplo: a ${concorrenteExemplo?.nome ?? "concorrente"} (mesmo segmento) ganhou ${concorrenteExemplo ? fmtBRL(concorrenteExemplo.valor) : "um contrato"} com ${concorrenteExemplo?.orgao ?? "órgão público"}.

Eles receberam o alerta 2h após publicação, analisaram com IA em 40s, e precificaram com dados de mercado.

Quer que eu rode a mesma análise para os próximos editais? Levo 5 minutos.`;
  } else if (step === 4) {
    // D14 — Urgência real: editais fechando
    const n = editaisResumo?.length ?? 0;
    subject = `${n} ${n === 1 ? "edital fechando" : "editais fechando"} esta semana no seu segmento`;
    htmlBody = `
      <p>${primeiroNome},</p>
      <p>Só para você não perder: <strong>${n} ${n === 1 ? "edital" : "editais"} do seu segmento ${n === 1 ? "fecha" : "fecham"} esta semana</strong> no PNCP.${editaisResumo?.[0] ? ` O de maior valor é ${fmtBRL(editaisResumo[0].valor ?? 0)}, de ${editaisResumo[0].orgao}.` : ""}</p>
      <p>Se você já está monitorando, ignora este email.</p>
      <p>Se não está, eu posso te mandar os links agora — me responde "sim" que eu te envio em 2 minutos.</p>
    `;
    textBody = `${primeiroNome},

Só para você não perder: ${n} ${n === 1 ? "edital fecha" : "editais fecham"} esta semana no PNCP.${editaisResumo?.[0] ? ` O maior é ${fmtBRL(editaisResumo[0].valor ?? 0)}, de ${editaisResumo[0].orgao}.` : ""}

Se já está monitorando, ignora.

Se não está, me responde "sim" que eu te mando os links em 2 minutos.`;
  } else {
    // D21 — Breakup
    subject = `devo parar de te avisar, ${primeiroNome}?`;
    htmlBody = `
      <p>${primeiroNome},</p>
      <p>Já te mandei alguns emails sobre editais do seu segmento e não tive resposta. Imagino que você está ocupado ou já tem isso resolvido.</p>
      <p>Vou parar de te enviar — mas se quiser que eu rode uma análise dos editais que saíram nas últimas 4 semanas no seu segmento (quantos vocês poderiam ter participado, qual o valor total), me responde que eu monto em 10 minutos.</p>
      <p>Caso contrário, sucesso nas licitações.</p>
    `;
    textBody = `${primeiroNome},

Já te mandei alguns emails sobre editais do seu segmento e não tive resposta. Imagino que está ocupado ou já tem isso resolvido.

Vou parar de te enviar — mas se quiser uma análise dos editais das últimas 4 semanas no seu segmento (quantos vocês poderiam ter participado, valor total), me responde que eu monto em 10 minutos.

Sucesso nas licitações.`;
  }

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f8fafc;margin:0;padding:24px 16px;}
  .wrap{max-width:520px;margin:auto;}
  .card{background:#fff;border-radius:12px;padding:32px 28px;box-shadow:0 1px 6px rgba(0,0,0,0.08);}
  p{color:#475569;line-height:1.65;font-size:15px;margin:0 0 14px;}
  .footer{color:#94a3b8;font-size:11px;margin-top:24px;padding-top:14px;border-top:1px solid #f1f5f9;line-height:1.7;}
  .footer a{color:#94a3b8;}
  .logo{font-size:16px;font-weight:800;color:#1c3572;margin-bottom:20px;display:block;}
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <span class="logo">⚡ LiciteAgora</span>
    ${htmlBody}
    ${link ? `<p style="margin:20px 0 4px;"><a href="${link}" style="display:inline-block;background:#f07a0a;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;">Ver meus editais no LiciteAgora →</a></p>` : ""}
    <div class="footer">
      ${APP_NAME} · <a href="https://www.liciteagora.com.br">liciteagora.com.br</a><br>
      <a href="${unsubLink}">Descadastrar</a>
    </div>
    ${honeypotHtml(hpLink)}
  </div>
</div>
</body>
</html>`;

  await sendEmailOrThrow({
    // Mesmo remetente do D1 (enviar-emails) — threading e replyTo real
    from:    prospectFrom(),
    replyTo: prospectReplyTo(),
    to,
    subject,
    html,
    text: textBody + `\n\n---\n${APP_NAME} · liciteagora.com.br\nDescadastrar: ${unsubLink}`,
  });
}

/**
 * Recuperação de abandono do /convite — lead abriu a página com token e saiu
 * sem concluir o cadastro. Um toque único, mesmo link.
 */
export async function sendSignupRecoveryEmail(
  to: string,
  nomeEmpresa: string,
  link: string,
  ctx: { orgao?: string | null; valor?: number | null } = {},
) {
  const primeiroNome = nomeEmpresa?.split(" ")[0] || "";
  const saudacao = primeiroNome ? `Oi, ${primeiroNome} —` : "Oi —";
  const fmtBRL = (v: number) =>
    v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

  const unsubLink = `${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}`;
  const hpLink = honeypotLink(to);

  const contexto = ctx.orgao
    ? `O painel da ${nomeEmpresa || "sua empresa"} — com o contrato de ${ctx.orgao}${ctx.valor ? ` (${fmtBRL(ctx.valor)})` : ""} — ficou pronto e te esperando.`
    : "O painel da sua empresa ficou pronto e te esperando.";

  const subject = "seu painel ficou pronto — falta só terminar o cadastro";

  const textBody = `${saudacao}

Você abriu o convite do LiciteAgora mas não terminou o cadastro. ${contexto}

É 30 segundos, sem senha e sem cartão:

${link}

Os dados são públicos do PNCP, só organizamos pra você.`;

  await sendEmailOrThrow({
    from:    prospectFrom(),
    replyTo: prospectReplyTo(),
    to,
    subject,
    text:    textBody + `\n\n---\n${APP_NAME} · liciteagora.com.br\nDescadastrar: ${unsubLink}`,
    html: `<!DOCTYPE html><html lang="pt-BR"><body style="font-family:-apple-system,sans-serif;max-width:560px;margin:auto;padding:24px 16px;color:#334155;font-size:15px;line-height:1.65;">
${textBody.split("\n\n").map(p => `<p style="margin:0 0 14px;white-space:pre-line;">${p}</p>`).join("\n")}
<p style="margin:20px 0 4px;"><a href="${link}" style="display:inline-block;background:#f07a0a;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;">Terminar meu cadastro</a></p>
<p style="color:#94a3b8;font-size:11px;margin-top:24px;padding-top:14px;border-top:1px solid #f1f5f9;">${APP_NAME} · liciteagora.com.br · <a href="${unsubLink}" style="color:#94a3b8;">Descadastrar</a></p>
${honeypotHtml(hpLink)}
</body></html>`,
  });
}

/**
 * Cadência inbound "landing_recovery" — lead que veio da landing (consulta de
 * CNPJ ou "avisar quando sair edital"). 2 toques apenas:
 *   step 2 — entrega o que estava desfocado na tela (os editais + link /convite)
 *   step 3 — prazo mais próximo + pergunta se quer continuar recebendo
 * O encerramento da sequência fica no cron (outreach-followup).
 */
export async function sendLandingRecoveryEmail(params: {
  to:             string;
  nomeEmpresa?:   string | null;
  step:           2 | 3;
  editaisResumo?: { orgao: string; objeto: string; valor: number | null; fechaEm: string | null }[];
  signupLink?:    string;
}) {
  const { to, nomeEmpresa, step, editaisResumo, signupLink } = params;

  const nomeDisplay = nomeEmpresa?.split(" ").slice(0, 2).join(" ") || null;

  const fmtBRL = (v: number) =>
    v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

  const unsubLink = `${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}`;
  const hpLink = honeypotLink(to);
  const link = signupLink ?? `${APP_URL}/signup`;

  const saudacao = nomeDisplay ? `Oi, ${nomeDisplay} —` : "Oi —";
  const lista = (editaisResumo ?? []).slice(0, 3);
  const listaTexto = lista
    .map((e, i) => `${i + 1}. ${e.orgao} — ${e.objeto.slice(0, 90)}${e.objeto.length > 90 ? "…" : ""}\n   ${e.valor ? fmtBRL(e.valor) : "valor a definir"}${e.fechaEm ? ` · fecha ${e.fechaEm}` : ""}`)
    .join("\n\n");

  let subject = "";
  let textBody = "";

  if (step === 2) {
    // Entrega o que ele viu desfocado — sem pedir nada em troca
    subject = lista.length > 0
      ? `os ${lista.length} editais que ficaram desfocados`
      : "os editais do seu segmento";
    textBody = `${saudacao}

Você consultou seu CNPJ no LiciteAgora e ficaram ${lista.length > 0 ? "editais desfocados na tela" : "editais do seu segmento por ver"}. Segue a lista completa:

${listaTexto || "Não saiu edital novo do seu segmento desde a sua consulta — o próximo que abrir, eu te aviso."}

${lista.length > 0 ? `Prazo, valor e a cláusula de multa de cada um já estão lidos. Se quiser ver o parecer completo, o link abaixo abre sua conta — sem senha, sem cartão:` : "Quando abrir um edital do seu segmento, você recebe o parecer com prazo, valor e a cláusula de multa — o link abaixo já deixa sua conta pronta, sem senha e sem cartão:"}

${link}

Se não quiser mais receber, é só ignorar — não insisto.`;
  } else {
    // Step 3 — o prazo mais próximo como urgência real
    const proximo = lista.find((e) => e.fechaEm);
    subject = proximo
      ? `o edital de ${proximo.orgao.split(" ").slice(0, 3).join(" ")} fecha ${proximo.fechaEm}`
      : "ainda quer receber os editais?";
    textBody = `${saudacao}

${proximo ? `Dos editais que te mandei, o primeiro a fechar é o de ${proximo.orgao} — propostas até ${proximo.fechaEm}.` : "Te mandei os editais abertos do seu segmento e você ainda não abriu a conta."}

Quer que eu continue te avisando quando sair edital assim? Se sim, o link abaixo abre sua conta em 30 segundos:

${link}

Se a resposta for não, não precisa fazer nada — paro por aqui.`;
  }

  await sendEmailOrThrow({
    from:    prospectFrom(),
    replyTo: prospectReplyTo(),
    to,
    subject,
    text:    textBody + `\n\n---\n${APP_NAME} · liciteagora.com.br\nDescadastrar: ${unsubLink}`,
    // HTML mínimo: mesmo texto, link clicável — plain-text é o principal aqui
    html: `<!DOCTYPE html><html lang="pt-BR"><body style="font-family:-apple-system,sans-serif;max-width:560px;margin:auto;padding:24px 16px;color:#334155;font-size:15px;line-height:1.65;">
${textBody.split("\n\n").map(p => `<p style="margin:0 0 14px;white-space:pre-line;">${p}</p>`).join("\n")}
<p style="margin:20px 0 4px;"><a href="${link}" style="display:inline-block;background:#f07a0a;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;">Abrir minha conta</a></p>
<p style="color:#94a3b8;font-size:11px;margin-top:24px;padding-top:14px;border-top:1px solid #f1f5f9;">${APP_NAME} · liciteagora.com.br · <a href="${unsubLink}" style="color:#94a3b8;">Descadastrar</a></p>
${honeypotHtml(hpLink)}
</body></html>`,
  });
}

// ── Eventos do ciclo PNCP ─────────────────────────────────────────────────────

export async function sendHomologacaoEmail(opts: {
  to: string;
  nomeUsuario: string;
  orgao: string;
  objeto: string;
  processo: string;
  valorHomologado: number;
  bidId: string;
}) {
  const { to, nomeUsuario, orgao, objeto, processo, valorHomologado, bidId } = opts;
  const link  = await magicLinkOrFallback(to, `/bids/${bidId}`, `${APP_URL}/bids/${bidId}`);
  const valor = valorHomologado.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  await sendEmailOrThrow({
    from:    `Equipe LiciteAgora <${FROM}>`,
    to,
    subject: `🏆 Homologação detectada — ${processo} — ${valor}`,
    html: baseTemplate("🏆 Nova Homologação Detectada no PNCP", `
      <p>Olá, <strong>${nomeUsuario}</strong>!</p>
      <p>Identificamos uma nova homologação vinculada ao CNPJ da sua organização:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
        <tr><td style="padding:6px;color:#64748b;">Pregão/Processo</td><td style="padding:6px;font-weight:600;">${processo}</td></tr>
        <tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Órgão</td><td style="padding:6px;">${orgao}</td></tr>
        <tr><td style="padding:6px;color:#64748b;">Objeto</td><td style="padding:6px;">${objeto}</td></tr>
        <tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Valor Homologado</td><td style="padding:6px;font-weight:700;color:#16a34a;">${valor}</td></tr>
      </table>
      <p>A licitação foi importada automaticamente no sistema. Acompanhe o andamento:</p>
      <a class="btn" href="${link}">Ver Licitação</a>
      <p style="font-size:13px;color:#94a3b8;">Assim que a ATA ou Contrato for publicado no PNCP, você receberá outro aviso.</p>
    `, to),
  });
}

export async function sendAtaPublicadaEmail(opts: {
  to: string;
  nomeUsuario: string;
  orgao: string;
  numeroAta: string;
  dataFim: string;
  valorHomologado: number;
  bidId: string;
}) {
  const { to, nomeUsuario, orgao, numeroAta, dataFim, valorHomologado, bidId } = opts;
  const link  = await magicLinkOrFallback(to, `/bids/${bidId}`, `${APP_URL}/bids/${bidId}`);
  const valor = valorHomologado.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  await sendEmailOrThrow({
    from:    `Equipe LiciteAgora <${FROM}>`,
    to,
    subject: `📋 ATA/Contrato publicado — ${numeroAta}`,
    html: baseTemplate("📋 ATA / Contrato Publicado no PNCP", `
      <p>Olá, <strong>${nomeUsuario}</strong>!</p>
      <p>A ATA ou Contrato referente à sua homologação foi publicado oficialmente no PNCP:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
        <tr><td style="padding:6px;color:#64748b;">Número</td><td style="padding:6px;font-weight:600;">${numeroAta}</td></tr>
        <tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Órgão</td><td style="padding:6px;">${orgao}</td></tr>
        <tr><td style="padding:6px;color:#64748b;">Vigência até</td><td style="padding:6px;">${dataFim}</td></tr>
        <tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Valor</td><td style="padding:6px;font-weight:700;color:#16a34a;">${valor}</td></tr>
      </table>
      <p>A ATA foi criada automaticamente no sistema. Agora você pode registrar empenhos e entregas:</p>
      <a class="btn" href="${link}">Acessar ATA</a>
    `, to),
  });
}

export async function sendEmpenhoRecebidoEmail(opts: {
  to: string;
  nomeUsuario: string;
  orgao: string;
  numeroEmpenho: string;
  valor: number;
  objeto: string;
  ataId: string;
}) {
  const { to, nomeUsuario, orgao, numeroEmpenho, valor, objeto, ataId } = opts;
  const link       = await magicLinkOrFallback(to, `/atas/${ataId}`, `${APP_URL}/atas/${ataId}`);
  const valorFmt   = valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  await sendEmailOrThrow({
    from:    `Equipe LiciteAgora <${FROM}>`,
    to,
    subject: `💰 Novo empenho recebido — ${numeroEmpenho} — ${valorFmt}`,
    html: baseTemplate("💰 Novo Empenho Detectado no PNCP", `
      <p>Olá, <strong>${nomeUsuario}</strong>!</p>
      <p>Um novo empenho foi detectado e registrado automaticamente na sua ATA:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
        <tr><td style="padding:6px;color:#64748b;">Empenho Nº</td><td style="padding:6px;font-weight:600;">${numeroEmpenho}</td></tr>
        <tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Órgão</td><td style="padding:6px;">${orgao}</td></tr>
        <tr><td style="padding:6px;color:#64748b;">Objeto</td><td style="padding:6px;">${objeto}</td></tr>
        <tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Valor</td><td style="padding:6px;font-weight:700;color:#16a34a;">${valorFmt}</td></tr>
      </table>
      <p>Acesse o sistema para confirmar o recebimento e registrar a entrega:</p>
      <a class="btn" href="${link}">Ver ATA e Empenhos</a>
    `, to),
  });
}

export interface ContractAlertItem {
  tipo:           "CONTRATO" | "EMPENHO" | "HOMOLOGACAO";
  orgao:          string;
  objeto:         string;
  valor:          number | null;
  numeroContrato: string | null;
  dataPublicacao: Date;
  url:            string | null;
  uf:             string | null;
  totalItens:     number | null;
}

export async function sendContractAlertEmail(
  to: string,
  name: string,
  items: ContractAlertItem[],
) {
  const count = items.length;
  const dateStr = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  const alertsUrl = await magicLinkOrFallback(to, '/atas', `${APP_URL}/atas`);

  const tipoLabel: Record<string, string> = {
    CONTRATO: "Contrato",
    EMPENHO: "Empenho",
    HOMOLOGACAO: "Homologação",
  };
  const tipoIcon: Record<string, string> = {
    CONTRATO: "📄",
    EMPENHO: "💰",
    HOMOLOGACAO: "✅",
  };
  const tipoColor: Record<string, string> = {
    CONTRATO: "#2563eb",
    EMPENHO: "#16a34a",
    HOMOLOGACAO: "#7c3aed",
  };

  const cards = items.map((item) => {
    const objeto = item.objeto.length > 120 ? item.objeto.slice(0, 120) + "…" : item.objeto;
    const valorStr = item.valor
      ? item.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
      : "Não informado";
    const dataStr = item.dataPublicacao.toLocaleDateString("pt-BR");
    const ufPart = item.uf ? ` — ${item.uf}` : "";
    const color = tipoColor[item.tipo] ?? "#475569";

    return `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin:12px 0;">
      <div style="display:inline-block;background:${color}15;color:${color};font-size:11px;font-weight:700;padding:2px 10px;border-radius:12px;margin-bottom:10px;text-transform:uppercase;letter-spacing:0.05em;">${tipoIcon[item.tipo]} ${tipoLabel[item.tipo]}</div>
      <p style="font-size:14px;font-weight:600;color:#0f172a;margin:0 0 10px;line-height:1.5;">${objeto}</p>
      <table style="width:100%;font-size:12px;color:#64748b;border-collapse:collapse;">
        <tr><td style="padding:2px 0;width:90px;color:#94a3b8;font-size:11px;">Órgão</td><td>${item.orgao}${ufPart}</td></tr>
        <tr><td style="padding:2px 0;color:#94a3b8;font-size:11px;">Data</td><td>${dataStr}</td></tr>
        <tr><td style="padding:2px 0;color:#94a3b8;font-size:11px;">Valor</td><td style="font-weight:600;color:#16a34a;">${valorStr}</td></tr>
        ${item.numeroContrato ? `<tr><td style="padding:2px 0;color:#94a3b8;font-size:11px;">Nº</td><td>${item.numeroContrato}</td></tr>` : ""}
        ${item.totalItens ? `<tr><td style="padding:2px 0;color:#94a3b8;font-size:11px;">Itens</td><td>${item.totalItens}</td></tr>` : ""}
      </table>
      <a href="${alertsUrl}" style="display:inline-block;background:${color};color:#fff;padding:6px 14px;border-radius:5px;text-decoration:none;font-size:12px;font-weight:600;margin-top:8px;">Ver no LiciteAgora →</a>
    </div>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f1f5f9;margin:0;padding:24px 0;">
<div style="max-width:600px;margin:auto;padding:0 16px;">
  <div style="background:linear-gradient(135deg,#0f172a,#1e40af);border-radius:12px 12px 0 0;padding:28px 32px;text-align:center;">
    <div style="display:inline-block;background:#fff;color:#1e40af;font-size:28px;font-weight:800;border-radius:50%;width:56px;height:56px;line-height:56px;text-align:center;margin-bottom:12px;">${count}</div>
    <h1 style="color:#fff;font-size:22px;margin:0 0 6px;font-weight:700;">${count} novo${count > 1 ? "s" : ""} contrato${count > 1 ? "s" : ""}/empenho${count > 1 ? "s" : ""} detectado${count > 1 ? "s" : ""}</h1>
    <p style="color:#bfdbfe;font-size:14px;margin:0;">Monitoramento PNCP — ${dateStr}</p>
  </div>
  <div style="background:#fff;padding:24px 32px;">
    <p style="color:#475569;font-size:14px;margin:0 0 4px;">Olá, <strong>${name}</strong>!</p>
    <p style="color:#475569;font-size:14px;margin:0 0 16px;">Encontramos novos contratos e/ou empenhos vinculados ao seu CNPJ no PNCP:</p>
    ${cards}
  </div>
  <div style="background:#f8fafc;border-radius:0 0 12px 12px;padding:20px 32px;text-align:center;border-top:1px solid #e2e8f0;">
    <p style="color:#64748b;font-size:13px;margin:0 0 8px;">Acesse o sistema para ver todos os detalhes:</p>
    <a href="${alertsUrl}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:13px;font-weight:600;">Ver meus contratos →</a>
    <p style="color:#94a3b8;font-size:11px;margin-top:16px;">${APP_NAME} — Este email foi enviado automaticamente. Não responda.<br><a href="${APP_URL}/api/email/unsubscribe?e=${Buffer.from(to, "utf-8").toString("base64url")}" style="color:#94a3b8;text-decoration:underline;">Descadastrar</a> · <a href="${APP_URL}/privacidade" style="color:#94a3b8;text-decoration:underline;">Privacidade</a></p>
  </div>
</div>
</body>
</html>`;

  const subject = count === 1
    ? `[${APP_NAME}] ${tipoIcon[items[0].tipo]} Novo ${tipoLabel[items[0].tipo]} detectado no PNCP`
    : `[${APP_NAME}] ${count} novos contratos e empenhos detectados no PNCP`;

  await sendEmailOrThrow({ from: FROM, to, subject, html });
}

// ─── D1: Lifecycle de trial ──────────────────────────────────────────────────

export type TrialStage = "day1" | "day3" | "day5" | "day6" | "day7_expired";

export interface TrialOpportunity {
  orgaoNome: string;
  objeto: string;
  valorEstimado?: number | null;
  uf?: string | null;
  dataEncerramentoProposta?: Date | null;
  pncpUrl: string;
}

export interface TrialCompetitorContract {
  nomeFornecedor: string;
  nomeOrgao: string;
  objeto: string;
  valorGlobal?: number | null;
  ufOrgao?: string | null;
  dataPublicacao: Date;
  urlContrato?: string | null;
}

export async function sendTrialLifecycleEmail(opts: {
  to: string;
  name: string;
  stage: TrialStage;
  orgao?: string | null;
  opportunitiesCount?: number;
  opportunities?: TrialOpportunity[];
  competitorContracts?: TrialCompetitorContract[];
  totalOpportunitiesValue?: number;
  trialEndsAt?: Date | null;
}) {
  const { to, name, stage, orgao, opportunitiesCount = 0, opportunities = [], competitorContracts = [], totalOpportunitiesValue = 0, trialEndsAt } = opts;
  // Magic link: o trial do /convite nasce sem senha conhecida pelo usuário —
  // um CTA para /alerts puro cai no /login e o retorno morre ali (medido em
  // produção: 6 cliques pós-expiração, zero entradas no app).
  // UM token para os dois CTAs: gerar um por link sobrescrevia o anterior
  // (campo único no User) e o primeiro botão do email nascia morto.
  const magic = await createMagicSession(to).catch(() => null);
  const dashUrl = magic ? magic('/alerts') : `${APP_URL}/alerts`;
  const planUrl = magic ? magic('/config/plan') : `${APP_URL}/config/plan`;
  const alertsUrl = dashUrl;
  const preco = await precoAssinatura(to);
  // Oferta secundária nos emails D1/D3/D5 — quem se convence cedo não
  // precisa esperar o D6 pra assinar.
  const planLinkSecundario = `<p style="font-size:13px;color:#64748b;margin-top:12px;">Quer garantir sem interrupção? <a href="${planUrl}" style="color:#0f172a;font-weight:600;">Assinar o Profissional — ${preco}</a></p>`;
  // Link "dados vivos": /oferta mostra contratos/empenhos do nicho enquanto o
  // trial está ativo; depois de vencido, o clique cai direto no WhatsApp.
  const ofertaUrl = `${APP_URL}/oferta?t=${ofertaToken(to)}`;
  const ofertaCta =
    stage === "day7_expired"
      ? `<p style="margin-top:16px"><a class="btn" href="${ofertaUrl}">Meus dados do nicho sumiram — quero voltar →</a></p>`
      : `<p style="margin-top:16px"><a class="btn" href="${ofertaUrl}">Ver quem ganhou no meu nicho →</a></p>`;
  const daysLeft = trialEndsAt ? Math.ceil((trialEndsAt.getTime() - Date.now()) / 86400000) : null;

  // ── helpers de formatação ──
  const fmtCurrency = (v?: number | null) => {
    if (v == null) return "";
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  };
  const fmtDate = (d?: Date | null) => {
    if (!d) return "";
    return new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  };
  const fmtPrazo = (d?: Date | null) => {
    if (!d) return "";
    const dias = Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
    if (dias < 0) return "encerrado";
    if (dias === 0) return "fecha hoje";
    if (dias === 1) return "fecha amanhã";
    return `fecha em ${dias}d`;
  };

  // ── renderiza lista de oportunidades reais ──
  const renderOpportunities = (max: number) => {
    if (opportunities.length === 0) return "";
    const items = opportunities.slice(0, max).map((o, i) => {
      const valorStr = o.valorEstimado ? fmtCurrency(o.valorEstimado) : "";
      const prazoStr = fmtPrazo(o.dataEncerramentoProposta);
      const ufStr = o.uf ? ` · ${o.uf}` : "";
      return `
        <tr style="${i % 2 === 1 ? "background:#f8fafc;" : ""}">
          <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;">
            <div style="font-weight:600;font-size:13px;"><a href="${alertsUrl}" style="color:#0f172a;text-decoration:none;">${o.orgaoNome}${ufStr}</a></div>
            <div style="color:#64748b;font-size:12px;margin-top:2px;">${o.objeto.slice(0, 100)}${o.objeto.length > 100 ? "…" : ""}</div>
            <div style="margin-top:3px;"><a href="${alertsUrl}" style="color:#2563eb;font-size:11px;text-decoration:none;">Ver no LiciteAgora →</a></div>
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap;">
            ${valorStr ? `<div style="font-weight:700;color:#16a34a;font-size:13px;">${valorStr}</div>` : ""}
            ${prazoStr ? `<div style="color:${prazoStr.includes("hoje") || prazoStr.includes("amanhã") ? "#dc2626" : "#94a3b8"};font-size:11px;margin-top:2px;">${prazoStr}</div>` : ""}
          </td>
        </tr>`;
    }).join("");
    const totalStr = totalOpportunitiesValue > 0
      ? `<tr><td colspan="2" style="padding:10px 8px;text-align:right;font-size:12px;color:#64748b;">Valor total estimado: <strong style="color:#0f172a;">${fmtCurrency(totalOpportunitiesValue)}</strong></td></tr>`
      : "";
    return `
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">
        <thead>
          <tr style="border-bottom:2px solid #e2e8f0;">
            <th style="padding:8px;text-align:left;font-size:11px;color:#94a3b8;text-transform:uppercase;">Oportunidade</th>
            <th style="padding:8px;text-align:right;font-size:11px;color:#94a3b8;text-transform:uppercase;">Valor / Prazo</th>
          </tr>
        </thead>
        <tbody>${items}${totalStr}</tbody>
      </table>`;
  };

  // ── renderiza lista de contratos de concorrentes ──
  const renderCompetitors = (max: number) => {
    if (competitorContracts.length === 0) return "";
    const items = competitorContracts.slice(0, max).map((c, i) => {
      const valorStr = c.valorGlobal ? fmtCurrency(c.valorGlobal) : "";
      const ufStr = c.ufOrgao ? ` · ${c.ufOrgao}` : "";
      return `
        <tr style="${i % 2 === 1 ? "background:#f8fafc;" : ""}">
          <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;">
            <div style="font-weight:600;color:#0f172a;font-size:13px;">${c.nomeFornecedor}</div>
            <div style="color:#64748b;font-size:12px;margin-top:2px;">ganhou contrato com ${c.nomeOrgao}${ufStr}</div>
            <div style="color:#94a3b8;font-size:11px;margin-top:2px;">${c.objeto.slice(0, 80)}${c.objeto.length > 80 ? "…" : ""}</div>
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap;">
            ${valorStr ? `<div style="font-weight:700;color:#dc2626;font-size:13px;">${valorStr}</div>` : ""}
            <div style="color:#94a3b8;font-size:11px;margin-top:2px;">${fmtDate(c.dataPublicacao)}</div>
          </td>
        </tr>`;
    }).join("");
    return `
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">
        <thead>
          <tr style="border-bottom:2px solid #e2e8f0;">
            <th style="padding:8px;text-align:left;font-size:11px;color:#94a3b8;text-transform:uppercase;">Concorrente</th>
            <th style="padding:8px;text-align:right;font-size:11px;color:#94a3b8;text-transform:uppercase;">Valor</th>
          </tr>
        </thead>
        <tbody>${items}</tbody>
      </table>`;
  };

  const templates: Record<TrialStage, { subject: string; title: string; body: string }> = {
    day1: {
      subject: opportunitiesCount > 0
        ? `Bem-vindo ao ${APP_NAME} — ${opportunitiesCount} ${opportunitiesCount === 1 ? "oportunidade encontrada" : "oportunidades encontradas"}`
        : `Bem-vindo ao ${APP_NAME} — sua conta está pronta`,
      title: opportunitiesCount > 0 ? "Suas oportunidades estão prontas" : "Sua conta está pronta",
      body: `
        <p>Olá, <strong>${name}</strong>!</p>
        <p>Sua conta no ${APP_NAME} está configurada${orgao ? ` com alertas de <strong>${orgao}</strong>` : ""}.</p>
        ${opportunities.length > 0
          ? `${renderOpportunities(3)}
             ${opportunities.length > 3 ? `<p style="font-size:13px;color:#64748b;">E mais ${opportunitiesCount - 3} ${opportunitiesCount - 3 === 1 ? "oportunidade" : "oportunidades"} no seu painel.</p>` : ""}
             <a class="btn" href="${dashUrl}">Ver todas as oportunidades →</a>`
          : `<p>Já estamos monitorando editais compatíveis com sua empresa. Assim que aparecer uma oportunidade, você recebe alerta por email.</p>
             <a class="btn" href="${dashUrl}">Acessar dashboard →</a>`}${planLinkSecundario}`,
    },
    day3: {
      subject: opportunitiesCount > 0
        ? `${opportunitiesCount} ${opportunitiesCount === 1 ? "oportunidade" : "oportunidades"} encontradas — não perca os prazos`
        : "Continuamos monitorando editais para você",
      title: opportunitiesCount > 0 ? `${opportunitiesCount} ${opportunitiesCount === 1 ? "oportunidade" : "oportunidades"} para você` : "Continuamos monitorando",
      body: `
        <p>Olá, <strong>${name}</strong>!</p>
        ${opportunities.length > 0
          ? `<p>Já encontramos <strong>${opportunitiesCount}</strong> ${opportunitiesCount === 1 ? "oportunidade" : "oportunidades"} compatíveis${orgao ? ` em <strong>${orgao}</strong>` : ""}.</p>
             ${renderOpportunities(5)}
             <div class="highlight">Alguns editais fecham em poucos dias. Verifique os prazos antes que seja tarde.</div>
             <a class="btn" href="${alertsUrl}">Ver oportunidades →</a>`
          : `<p>Ainda não encontramos licitações novas compatíveis com suas palavras-chave${orgao ? ` de <strong>${orgao}</strong>` : ""}, mas continuamos monitorando todos os dias.</p>
             <p>Você pode <a href="${dashUrl}">adicionar mais palavras-chave</a> para ampliar sua busca.</p>
             <a class="btn" href="${dashUrl}">Configurar alertas →</a>`}${ofertaCta}${planLinkSecundario}`,
    },
    day5: {
      subject: competitorContracts.length > 0
        ? `${competitorContracts.length} ${competitorContracts.length === 1 ? "concorrente ganhou" : "concorrentes ganharam"} contratos esta semana`
        : "O que seus concorrentes estão fazendo",
      title: competitorContracts.length > 0 ? "Seus concorrentes estão faturando" : "Inteligência de mercado",
      body: `
        <p>Olá, <strong>${name}</strong>!</p>
        ${competitorContracts.length > 0
          ? `<p>Enquanto você avalia o ${APP_NAME}, seus concorrentes fecharam contratos públicos esta semana:</p>
             ${renderCompetitors(5)}
             <div class="highlight">Estes contratos são públicos e verificáveis no PNCP. Você poderia ter participado.</div>
             <p>Com o ${APP_NAME} você recebe alerta assim que o edital é publicado — antes da concorrência.</p>
             <a class="btn" href="${alertsUrl}">Ver oportunidades abertas →</a>`
          : `<p>Estamos monitorando contratos homologados na sua região e categoria.</p>
             <p>Assim que um concorrente ganhar um contrato compatível com sua empresa, você recebe um alerta para se preparar para a próxima licitação.</p>
             <a class="btn" href="${dashUrl}">Ver dashboard →</a>`}${ofertaCta}${planLinkSecundario}`,
    },
    day6: {
      subject: `Últimas 24h dos seus 7 dias — não perca o que encontramos`,
      title: "Faltam 24 horas para o fim do seu período de teste",
      body: `
        <p>Olá, <strong>${name}</strong>!</p>
        <p>Seus 7 dias para experimentar terminam <strong>amanhã</strong>.</p>
        ${opportunities.length > 0
          ? `${renderOpportunities(3)}
             <div class="highlight">
               <strong>${opportunitiesCount}</strong> ${opportunitiesCount === 1 ? "oportunidade" : "oportunidades"} sendo monitoradas${totalOpportunitiesValue > 0 ? ` · ${fmtCurrency(totalOpportunitiesValue)} em valor estimado` : ""}.
               <br>Sem o plano ativo, você para de receber alertas e perde essas oportunidades.
             </div>`
          : `<p>Sem o plano ativo, você para de receber alertas de novos editais${orgao ? ` de <strong>${orgao}</strong>` : ""}.</p>`}
        <p>Com o plano <strong>Profissional</strong> (${preco}) você continua recebendo:</p>
        <div class="features">
          <div class="feat"><strong>-</strong> Alertas em tempo real de novos editais</div>
          <div class="feat"><strong>-</strong> Análise de edital com IA em segundos</div>
          <div class="feat"><strong>-</strong> Inteligência de mercado e preços praticados</div>
        </div>
        ${totalOpportunitiesValue > 0
          ? `<p style="font-size:13px;color:#475569;">Por ${preco} você acessa ${fmtCurrency(totalOpportunitiesValue)} em oportunidades abertas. O ROI é direto.</p>`
          : ""}
        ${opportunities.length > 0
          ? `<a class="btn" href="${alertsUrl}">Ver minhas ${opportunitiesCount} ${opportunitiesCount === 1 ? "oportunidade aberta" : "oportunidades abertas"} →</a>
             <p style="font-size:13px;color:#64748b;margin-top:12px;">Para continuar recebendo alertas depois de amanhã: <a href="${planUrl}" style="color:#0f172a;font-weight:600;">assinar o Profissional — ${preco}</a></p>`
          : `<a class="btn" href="${planUrl}">Assinar agora — ${preco} →</a>`}
        <p style="font-size:13px;color:#94a3b8;">Sem fidelidade. Cancele quando quiser.</p>${ofertaCta}`,
    },
    day7_expired: {
      subject: opportunitiesCount > 0
        ? `Seus 7 dias acabaram — ${opportunitiesCount} ${opportunitiesCount === 1 ? "oportunidade continua" : "oportunidades continuam"} abertas`
        : `Seus 7 dias acabaram — reative para continuar recebendo alertas`,
      title: "Seus 7 dias acabaram",
      body: `
        <p>Olá, <strong>${name}</strong>!</p>
        <p>Seu período de teste no ${APP_NAME} terminou.</p>
        <p>Sem o plano ativo, você <strong>não recebe mais alertas</strong> de novos editais${orgao ? ` de <strong>${orgao}</strong>` : ""}.</p>
        ${opportunities.length > 0
          ? `<div class="highlight"><strong>${opportunitiesCount}</strong> ${opportunitiesCount === 1 ? "oportunidade continua" : "oportunidades continuam"} abertas agora${totalOpportunitiesValue > 0 ? ` (${fmtCurrency(totalOpportunitiesValue)} em valor estimado)` : ""} — e você não está vendo:</div>
             ${renderOpportunities(3)}`
          : ""}
        <p>Reative agora para voltar a acompanhar essas oportunidades em tempo real:</p>
        <a class="btn" href="${planUrl}">${opportunities.length > 0 ? `Reativar e recuperar minhas ${opportunitiesCount} oportunidades →` : `Reativar agora — ${preco} →`}</a>
        ${ofertaCta}
        <p style="font-size:13px;color:#94a3b8;">${preco} · Sem fidelidade. Cancele quando quiser.</p>`,
    },
  };

  const tpl = templates[stage];
  const html = baseTemplate(tpl.title, tpl.body, to);

  await sendEmailOrThrow({ from: FROM, to, subject: `[${APP_NAME}] ${tpl.subject}`, html });
}

// ─── D2: Notificação de primeira oportunidade ────────────────────────────────

export async function sendFirstOpportunityEmail(opts: {
  to: string;
  name: string;
  orgao: string;
  objeto: string;
  valor?: number | null;
  uf?: string | null;
  pncpUrl?: string | null;
}) {
  const { to, name, orgao, objeto, valor, uf } = opts;
  const dashUrl = await magicLinkOrFallback(to, '/alerts', `${APP_URL}/alerts`);
  const valorStr = valor ? ` · ${valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : "";
  // Sempre aponta pro LiciteAgora — nunca pro PNCP direto. O link do PNCP
  // fica acessível dentro do /alerts: email chama, plataforma retém.
  const link = dashUrl;

  const html = baseTemplate("Encontramos sua primeira oportunidade", `
    <p>Olá, <strong>${name}</strong>!</p>
    <p>Boas notícias: encontramos uma nova licitação compatível com sua empresa!</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
      <tr><td style="padding:6px;color:#64748b;">Órgão</td><td style="padding:6px;font-weight:600;">${orgao}</td></tr>
      ${uf ? `<tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">UF</td><td style="padding:6px;">${uf}</td></tr>` : ""}
      <tr><td style="padding:6px;color:#64748b;">Objeto</td><td style="padding:6px;">${objeto.slice(0, 120)}${objeto.length > 120 ? "…" : ""}</td></tr>
      ${valor ? `<tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Valor estimado</td><td style="padding:6px;font-weight:700;color:#16a34a;">${valorStr}</td></tr>` : ""}
    </table>
    <a class="btn" href="${link}">Ver detalhes →</a>
    <p style="font-size:13px;color:#94a3b8;">Esta é a primeira de muitas. Continue monitorando para não perder os próximos editais.</p>
  `, to);

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Nova oportunidade: ${orgao}${valorStr}`,
    html,
  });
}

// ─── E4: Email semanal de resumo ──────────────────────────────────────────────

export async function sendWeeklySummaryEmail(opts: {
  to: string;
  name: string;
  orgaosMonitored: number;
  newOpportunities: number;
  atasExpiring: number;
  contractsExpiring: number;
  competitorsActive: number;
}) {
  const { to, name, orgaosMonitored, newOpportunities, atasExpiring, contractsExpiring, competitorsActive } = opts;
  // Dois destinos no mesmo email → createMagicSession (1 token, N URLs).
  // magicLinkOrFallback por destino geraria tokens que se sobrescrevem.
  const magic = await createMagicSession(to).catch(() => null);
  const dashUrl = magic ? magic('/meu-desempenho') : `${APP_URL}/meu-desempenho`;
  const buscadorUrl = magic ? magic('/buscador') : `${APP_URL}/buscador`;
  const hasActivity = newOpportunities > 0 || atasExpiring > 0 || contractsExpiring > 0;

  const html = baseTemplate("Resumo semanal", `
    <p>Olá, <strong>${name}</strong>!</p>
    <p>Este é o seu resumo da semana no ${APP_NAME}:</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
      <tr><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;">Orgaos monitorados</td><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;font-weight:700;text-align:right;">${orgaosMonitored}</td></tr>
      <tr style="background:#f0fdf4"><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;">Novas oportunidades</td><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;font-weight:700;color:#16a34a;text-align:right;">${newOpportunities}</td></tr>
      ${atasExpiring > 0 ? `<tr><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;">ATAs vencendo</td><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;font-weight:700;color:#ca8a04;text-align:right;">${atasExpiring}</td></tr>` : ""}
      ${contractsExpiring > 0 ? `<tr><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;">Contratos vencendo</td><td style="padding:8px 6px;border-bottom:1px solid #f1f5f9;font-weight:700;color:#ca8a04;text-align:right;">${contractsExpiring}</td></tr>` : ""}
      <tr><td style="padding:8px 6px;">Concorrentes ativos</td><td style="padding:8px 6px;font-weight:700;text-align:right;">${competitorsActive}</td></tr>
    </table>
    ${hasActivity
      ? `<a class="btn" href="${dashUrl}">Ver detalhes →</a>`
      : `<p>Nenhuma nova oportunidade esta semana, mas continuamos monitorando ${orgaosMonitored} órgão${orgaosMonitored !== 1 ? "s" : ""} para você.</p>
         <a class="btn" href="${buscadorUrl}">Buscar editais manualmente →</a>`}
  `, to);

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Resumo da semana: ${newOpportunities} ${newOpportunities === 1 ? "oportunidade" : "oportunidades"}${atasExpiring > 0 ? `, ${atasExpiring} ATAs vencendo` : ""}`,
    html,
  });
}

// ─── F2: Gatilho "você perdeu" (concorrente ganhou) ──────────────────────────

export async function sendCompetitorWonEmail(opts: {
  to: string;
  name: string;
  competitorName: string;
  orgao: string;
  objeto: string;
  valor?: number | null;
  uf?: string | null;
  pncpUrl?: string | null;
}) {
  const { to, name, competitorName, orgao, objeto, valor, uf } = opts;
  // Sempre LiciteAgora — o link do PNCP fica disponível dentro da plataforma
  const link = `${APP_URL}/inteligencia-mercado`;
  const valorStr = valor ? ` · ${valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : "";

  const html = baseTemplate("Concorrente ganhou contrato", `
    <p>Olá, <strong>${name}</strong>!</p>
    <div class="highlight" style="background:#fef2f2;border-left-color:#dc2626;">
      <strong style="color:#dc2626;">${competitorName}</strong> foi homologado em um contrato que era compatível com sua empresa.
    </div>
    <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px;">
      <tr><td style="padding:6px;color:#64748b;">Órgão</td><td style="padding:6px;font-weight:600;">${orgao}</td></tr>
      ${uf ? `<tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">UF</td><td style="padding:6px;">${uf}</td></tr>` : ""}
      <tr><td style="padding:6px;color:#64748b;">Objeto</td><td style="padding:6px;">${objeto.slice(0, 120)}${objeto.length > 120 ? "…" : ""}</td></tr>
      ${valor ? `<tr style="background:#f8fafc"><td style="padding:6px;color:#64748b;">Valor</td><td style="padding:6px;font-weight:700;">${valorStr}</td></tr>` : ""}
    </table>
    <p>Veja o contrato completo e prepare-se para a próxima licitação deste órgão:</p>
    <a class="btn" href="${link}">Ver contrato →</a>
    <p style="font-size:13px;color:#94a3b8;">Não perca o próximo. Configure alertas de ${orgao} para ser avisado primeiro.</p>
  `, to);

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] ${competitorName} ganhou contrato com ${orgao}${valorStr}`,
    html,
  });
}

// ─── F4: Win-back de churn ────────────────────────────────────────────────────

export async function sendWinBackEmail(opts: {
  to: string;
  name: string;
  orgao?: string | null;
  daysSinceChurn: number;
}) {
  const { to, name, orgao, daysSinceChurn } = opts;
  const planUrl = await magicLinkOrFallback(to, '/config/plan', `${APP_URL}/config/plan`);

  const html = baseTemplate("Sentimos sua falta", `
    <p>Olá, <strong>${name}</strong>!</p>
    <p>Você cancelou sua conta há ${daysSinceChurn} dias${orgao ? ` e desde então <strong>${orgao}</strong> continuou publicando licitações` : ""}.</p>
    <div class="highlight">
      <strong>Não perca os próximos editais.</strong> Reative sua conta e volte a receber alertas em tempo real.
    </div>
    <a class="btn" href="${planUrl}">Reativar com 50% OFF no primeiro mês →</a>
    <p style="font-size:13px;color:#94a3b8;">Oferta válida por 7 dias. Sem fidelidade.</p>
  `, to);

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Sentimos sua falta — reative com 50% OFF`,
    html,
  });
}

// ─── Recuperação de checkout abandonado ──────────────────────────────────────

export async function sendCheckoutRecoveryEmail(opts: {
  to: string;
  name?: string | null;
  attempt: 1 | 2;
  checkoutUrl: string;
  editaisNovos?: number;
}) {
  const { to, name, attempt, editaisNovos } = opts;
  // Magic link para o checkout: quem abandonou pagamento costuma estar
  // deslogado quando o email chega — pedir senha aqui é perder a venda.
  const checkoutUrl = await magicLinkOrFallback(to, '/config/plan', opts.checkoutUrl);
  const greet = name ? `Olá, <strong>${name}</strong>!` : "Olá!";

  const html = attempt === 1
    ? baseTemplate("Sua assinatura ficou pendente", `
      <p>${greet}</p>
      <p>Você iniciou a assinatura do ${APP_NAME}, mas o pagamento não foi concluído.</p>
      <div class="highlight">
        <strong>Sua conta está pronta.</strong> Falta só confirmar o pagamento para os alertas começarem a chegar.
      </div>
      <a class="btn" href="${checkoutUrl}">Concluir pagamento →</a>
      <p style="font-size:13px;color:#94a3b8;">O link leva direto para a página de planos. Sem precisar refazer o cadastro.</p>
    `, to)
    : baseTemplate("Sem a assinatura, isso para", `
      <p>${greet}</p>
      <p>Sem a assinatura ativa, sua conta para de vigiar o que importa:</p>
      <ul style="color:#475569;line-height:1.8;">
        <li>Alertas de editais do seu segmento${editaisNovos ? ` — <strong>${editaisNovos} novos</strong> saíram desde que você parou` : ""}</li>
        <li>Parecer de risco e prazo de cada edital</li>
        <li>Vigilância de certidões, ATAs e empenhos</li>
      </ul>
      <a class="btn" href="${checkoutUrl}">Ativar agora →</a>
      <p style="font-size:13px;color:#94a3b8;">Sem fidelidade. Cancele quando quiser.</p>
    `, to);

  await sendEmailOrThrow({
    // Ciclo de vida, não prospecção: quem recebe isto já tem conta e já
    // clicou em assinar. Sai do domínio principal (ver lifecycleFrom).
    from: lifecycleFrom(),
    replyTo: lifecycleReplyTo(),
    to,
    subject: attempt === 1
      ? `[${APP_NAME}] Sua assinatura ficou pendente`
      : `[${APP_NAME}] Sem a assinatura, isso para`,
    html,
  });
}

// ─── Win-back de trial expirado (não-conversão ≠ churn) ──────────────────────

export async function sendTrialWinBackEmail(opts: {
  to: string;
  name: string;
  orgao?: string | null;
  daysSinceExpiry: number;
  editaisNovos: number;
  planUrl: string;
}) {
  const { to, name, orgao, daysSinceExpiry, editaisNovos } = opts;
  const planUrl = await magicLinkOrFallback(to, '/config/plan', opts.planUrl);

  const html = daysSinceExpiry <= 3
    ? baseTemplate("Os editais não pararam", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Seu trial encerrou há ${daysSinceExpiry} dias${orgao ? `, mas <strong>${orgao}</strong> e outros órgãos seguiram publicando` : ""}.</p>
      <div class="highlight">
        ${editaisNovos > 0
          ? `<strong>${editaisNovos} editais novos</strong> saíram no seu segmento desde que o trial acabou.`
          : "Editais novos saíram no seu segmento desde que o trial acabou."}
      </div>
      <a class="btn" href="${planUrl}">Voltar a acompanhar →</a>
    `, to)
    : baseTemplate("Última chamada", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Faz uma semana que seu trial encerrou. Seus concorrentes continuam vendo os editais — você não.</p>
      <div class="highlight">
        Reative agora e retome de onde parou: alertas, parecer de risco e vigilância de prazos.
      </div>
      <a class="btn" href="${planUrl}">Reativar minha conta →</a>
      <p style="font-size:13px;color:#94a3b8;">Sem fidelidade. Cancele quando quiser.</p>
    `, to);

  await sendEmailOrThrow({
    from: lifecycleFrom(),
    replyTo: lifecycleReplyTo(),
    to,
    subject: daysSinceExpiry <= 3
      ? `[${APP_NAME}] ${editaisNovos > 0 ? `${editaisNovos} editais novos` : "Editais novos"} desde que o trial acabou`
      : `[${APP_NAME}] Última chamada — reative sua conta`,
    html,
  });
}

// ─── Segunda chance de trial ─────────────────────────────────────────────────
// Trial expirado sem o usuário ter tido chance real de usar (o cron logout-all
// derrubava todas as sessões e quem veio pelo /convite não tinha senha — ver
// app/api/cron/logout-all). O email é um convite de recomeço, não de desculpa:
// devolve +7 dias de trial e leva ao /welcome, onde o passo "crie sua senha"
// faz o usuário virar dono da conta de uma vez.
export async function sendSecondChanceEmail(opts: {
  to: string;
  name: string;
  editaisNovos: number;
  trialDays: number;
}) {
  const { to, name, editaisNovos, trialDays } = opts;
  const entryUrl = await magicLinkOrFallback(to, '/welcome', `${APP_URL}/welcome`);

  const html = baseTemplate("Uma segunda chance de verdade", `
    <p>Olá, <strong>${name}</strong>!</p>
    <p>Sentimos sua falta por aqui — então decidimos te dar a oportunidade de começar de novo:</p>
    <div class="highlight">
      <strong>+${trialDays} dias de trial reativados agora.</strong>
      ${editaisNovos > 0
        ? `Seu radar continuou de pé: <strong>${editaisNovos} editais novos</strong> do seu segmento saíram enquanto você estava fora.`
        : "Seu radar continuou de pé — editais do seu segmento seguem sendo detectados."}
    </div>
    <a class="btn" href="${entryUrl}">Recomeçar agora →</a>
    <p style="font-size:13px;color:#94a3b8;">Um clique entra, você cria sua senha e os seus ${trialDays} dias já estão contando — sem precisar pagar nada.</p>
  `, to);

  await sendEmailOrThrow({
    // Ciclo de vida: vai para quem já criou conta e já usou o produto.
    // Não pode herdar a reputação do subdomínio de prospecção fria.
    from: lifecycleFrom(),
    replyTo: lifecycleReplyTo(),
    to,
    subject: `[${APP_NAME}] Sentimos sua falta — +${trialDays} dias pra você voltar`,
    html,
  });
}

// ─── Abandono de checkout ────────────────────────────────────────────────────
// Clicou em assinar mas não concluiu o pagamento em ~24h. Maior intenção de
// compra do funil inteiro — o email só precisa remover atrito, não convencer.
export async function sendCheckoutAbandonedEmail(opts: {
  to: string;
  name: string;
  planUrl: string;
  opportunitiesCount?: number;
}) {
  const { to, name, opportunitiesCount = 0 } = opts;
  const planUrl = await magicLinkOrFallback(to, '/config/plan', opts.planUrl);

  const html = baseTemplate("Falta um passo", `
    <p>Olá, <strong>${name}</strong>!</p>
    <p>Você começou a assinar o ${APP_NAME} mas o pagamento não foi concluído.</p>
    ${opportunitiesCount > 0
      ? `<div class="highlight">Suas <strong>${opportunitiesCount} ${opportunitiesCount === 1 ? "oportunidade" : "oportunidades"}</strong> continuam sendo monitoradas — finalize a assinatura para manter o acesso.</div>`
      : ""}
    <p>Complete agora — leva menos de 1 minuto, aceita <strong>Pix</strong> e cartão:</p>
    <a class="btn" href="${planUrl}">Concluir minha assinatura →</a>
    <p style="font-size:13px;color:#94a3b8;">Sem fidelidade. Cancele quando quiser. Se o pagamento já foi feito, ignore este email — a ativação pode levar alguns minutos.</p>
  `, to);

  await sendEmailOrThrow({
    from: lifecycleFrom(),
    replyTo: lifecycleReplyTo(),
    to,
    subject: `[${APP_NAME}] Falta um passo para reativar seu acesso`,
    html,
  });
}

// ─── Pós-pagamento ────────────────────────────────────────────────────────────
// Email transacional disparado quando o webhook do Mercado Pago confirma o
// pagamento. Confirma a cobrança, mostra o que o radar já detectou e dá o
// próximo passo — o momento de maior engajamento do cliente não pode passar
// em silêncio.
export async function sendPaymentConfirmedEmail(opts: {
  to: string;
  name: string;
  planLabel: string;
  amountPaid: number;
  opportunitiesCount: number;
}) {
  const { to, name, planLabel, amountPaid, opportunitiesCount } = opts;
  const valorFmt = amountPaid.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const radarLine = opportunitiesCount > 0
    ? `Seu radar já está ativo — <strong>${opportunitiesCount} oportunidade${opportunitiesCount > 1 ? "s" : ""} ${opportunitiesCount > 1 ? "foram detectadas" : "foi detectada"}</strong> para o seu perfil até agora.`
    : "Seu radar está ativo — novos editais do seu segmento aparecem automaticamente no painel e chegam por email.";

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Pagamento confirmado — ${planLabel} ativo`,
    html: baseTemplate("Pagamento confirmado ✓", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Seu pagamento de <strong>${valorFmt}</strong> foi aprovado e o plano <strong>${planLabel}</strong> está ativo.</p>
      <div class="highlight">
        ${radarLine}
      </div>
      <a class="btn" href="${await magicLinkOrFallback(to, '/', `${APP_URL}/`)}">Abrir meu painel →</a>
      <p style="font-size:13px;color:#64748b;">Dúvidas? Responda este email — nossa equipe acompanha de perto.</p>
    `, to),
  });
}

// ─── Vencimento de período avulso (Pix/boleto não renovam sozinhos) ──────────
// Quem pagou por Pix descobria que o acesso venceu só quando já estava
// bloqueado: o trial-expire suspende no fim do currentPeriodEnd e o winback
// pós-trial exige trialEndsAt, que o pagante não tem. Churn invisível no
// único segmento que já abriu a carteira.
export async function sendPeriodExpiringEmail(opts: {
  to: string;
  name: string;
  planLabel: string;
  daysLeft: number;
  opportunitiesCount?: number;
}) {
  const { to, name, planLabel, daysLeft, opportunitiesCount = 0 } = opts;
  const renewUrl = await magicLinkOrFallback(to, '/config/plan', `${APP_URL}/config/plan`);
  const prazo = daysLeft <= 0
    ? "vence hoje"
    : daysLeft === 1 ? "vence amanhã" : `vence em ${daysLeft} dias`;

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Seu acesso ${prazo} — renove para não perder o radar`,
    html: baseTemplate("Hora de renovar", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>Seu plano <strong>${planLabel}</strong> ${prazo}. Pagamentos via Pix e boleto não
         renovam automaticamente — basta um clique para continuar.</p>
      ${opportunitiesCount > 0 ? `<div class="highlight">
        Você tem <strong>${opportunitiesCount} oportunidade${opportunitiesCount > 1 ? "s" : ""}</strong>
        em monitoramento agora. Sem renovar, o radar para e os alertas deixam de chegar.
      </div>` : ""}
      <a class="btn" href="${renewUrl}">Renovar meu acesso →</a>
      <p style="font-size:13px;color:#64748b;">Quer deixar no automático? Assine com cartão e não precisa lembrar disso.</p>
    `, to),
  });
}

// ─── Dunning: cobrança recusada ──────────────────────────────────────────────
// A assinatura pausada no MP suspendia a org em silêncio. Cartão vencido é o
// motivo de churn mais fácil de reverter — desde que o cliente saiba.
export async function sendPaymentFailedEmail(opts: {
  to: string;
  name: string;
  planLabel: string;
}) {
  const { to, name, planLabel } = opts;
  const fixUrl = await magicLinkOrFallback(to, '/config/plan', `${APP_URL}/config/plan`);

  await sendEmailOrThrow({
    from: FROM,
    to,
    subject: `[${APP_NAME}] Não conseguimos processar seu pagamento`,
    html: baseTemplate("Pagamento recusado", `
      <p>Olá, <strong>${name}</strong>!</p>
      <p>A cobrança do plano <strong>${planLabel}</strong> foi recusada pelo banco — normalmente
         é cartão vencido, limite ou bloqueio preventivo.</p>
      <div class="highlight">
        Seu acesso está pausado até a regularização. Atualizar o pagamento leva 1 minuto
        e o radar volta na hora.
      </div>
      <a class="btn" href="${fixUrl}">Atualizar pagamento →</a>
      <p style="font-size:13px;color:#64748b;">Se preferir pagar por Pix, a opção está na mesma página. Dúvidas? Responda este email.</p>
    `, to),
  });
}

// Envio de WhatsApp pós-signup. Três provedores suportados:
//   - "callmebot" — CallMeBot (GRÁTIS, mas só manda pro SEU número —
//                   usado pro alerta de novo cadastro com link wa.me
//                   de 1-toque pro cliente)
//   - "zapi"      — Z-API (hosted pago, manda pra qualquer número)
//   - "evolution" — Evolution API self-hosted (Docker/VPS)
// A sessão do chip NÃO pode rodar na Vercel (serverless não segura socket);
// por isso sempre é uma API externa que a Vercel só chama.
//
// Desligado por padrão: sem as envs do provedor ativo, vira no-op silencioso.
//
// Envs comuns:
//   WHATSAPP_PROVIDER       "callmebot" | "zapi" | "evolution" (default: callmebot)
//   WHATSAPP_NOTIFY_NUMBER  SEU número p/ alerta de cadastro (55DDDNUMERO)
//   WHATSAPP_WELCOME_USER   "true" p/ mandar boas-vindas automática ao
//                           cadastrado (só zapi/evolution — callmebot não
//                           alcança outros números)
//
// CallMeBot (WHATSAPP_PROVIDER=callmebot):
//   WHATSAPP_CALLMEBOT_KEY  apikey que o bot devolve após a ativação
//   Ativação (1x, no celular): salvar +34 644 51 95 28 como contato e
//   mandar "I allow callmebot to send me messages" — ele responde a apikey.
//
// TextMeBot (WHATSAPP_PROVIDER=textmebot) — alternativa se o CallMeBot
//   não responder: envs WHATSAPP_TEXTMEBOT_KEY + WHATSAPP_NOTIFY_NUMBER.
//   Ativação: mandar "I allow textmebot to send me messages" pro número
//   do bot que aparece em textmebot.com — apikey chega na resposta.
//
// ntfy (WHATSAPP_PROVIDER=ntfy) — push pro celular do dono, grátis e sem
//   conta: envs WHATSAPP_NTFY_TOPIC=<topico-secreto>. No celular, instalar
//   o app ntfy (Play Store) e assinar o mesmo tópico. Não é WhatsApp —
//   é push nativo, mas chega instantâneo e não depende de gateway.
//
// Z-API (WHATSAPP_PROVIDER=zapi):
//   WHATSAPP_ZAPI_INSTANCE  id da instância no painel
//   WHATSAPP_ZAPI_TOKEN     token da instância
//   WHATSAPP_ZAPI_CLIENT    Client-Token da conta (header de segurança)
//
// Evolution (WHATSAPP_PROVIDER=evolution):
//   WHATSAPP_API_URL        ex.: https://evo.seudominio.com
//   WHATSAPP_API_KEY        apikey da instância
//   WHATSAPP_INSTANCE       nome da instância

const PROVIDER = (process.env.WHATSAPP_PROVIDER ?? "callmebot").toLowerCase();

const CALLMEBOT_KEY = process.env.WHATSAPP_CALLMEBOT_KEY ?? "";
const TEXTMEBOT_KEY = process.env.WHATSAPP_TEXTMEBOT_KEY ?? "";
const NTFY_TOPIC = process.env.WHATSAPP_NTFY_TOPIC ?? "";

const ZAPI_INSTANCE = process.env.WHATSAPP_ZAPI_INSTANCE ?? "";
const ZAPI_TOKEN = process.env.WHATSAPP_ZAPI_TOKEN ?? "";
const ZAPI_CLIENT = process.env.WHATSAPP_ZAPI_CLIENT ?? "";

const API_URL = process.env.WHATSAPP_API_URL ?? "";
const API_KEY = process.env.WHATSAPP_API_KEY ?? "";
const INSTANCE = process.env.WHATSAPP_INSTANCE ?? "";

const NOTIFY_NUMBER = process.env.WHATSAPP_NOTIFY_NUMBER ?? "";
const WELCOME_USER = process.env.WHATSAPP_WELCOME_USER === "true";

export function whatsappAutoEnabled(): boolean {
  if (PROVIDER === "callmebot") return Boolean(CALLMEBOT_KEY && NOTIFY_NUMBER);
  if (PROVIDER === "textmebot") return Boolean(TEXTMEBOT_KEY && NOTIFY_NUMBER);
  if (PROVIDER === "ntfy") return Boolean(NTFY_TOPIC);
  return PROVIDER === "zapi"
    ? Boolean(ZAPI_INSTANCE && ZAPI_TOKEN && ZAPI_CLIENT)
    : Boolean(API_URL && API_KEY && INSTANCE);
}

/**
 * Normaliza "(69) 99999-1234" → "5569999991234". Aceita já com 55.
 * Só celular: 11 dígitos (DDD+9...) ou 8 dígitos antigos começando 6-9.
 * Fixo (DDD+8 começando 2-5) não tem WhatsApp → null.
 */
export function normalizeWaNumber(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  const local = d.startsWith("55") ? d.slice(2) : d;
  if (local.length === 11 && local[2] === "9") return "55" + local;
  if (local.length === 10 && /[6-9]/.test(local[2])) return "55" + local;
  return null;
}

/**
 * Validação estrita de celular BR para ENTRADA de dados: exige o formato
 * completo DDD(2) + 9 + 8 dígitos (11 no total, 3º dígito = 9), com ou sem
 * prefixo 55. Diferente do normalizeWaNumber, não aceita o formato antigo
 * de 10 dígitos — número assim quase sempre é celular digitado sem o 9 ou
 * fixo, e enviar pra ele falha na Evolution.
 */
export function isMobileBR(raw: string | null | undefined): boolean {
  const d = (raw ?? "").replace(/\D/g, "");
  const local = d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
  return local.length === 11 && local[2] === "9";
}

export async function sendWhatsAppText(number: string, text: string): Promise<boolean> {
  if (!whatsappAutoEnabled()) return false;
  // ntfy não usa número de destino — o tópico já é o "destinatário"
  if (PROVIDER === "ntfy") {
    try {
      const res = await fetch(`https://ntfy.sh/${encodeURIComponent(NTFY_TOPIC)}`, {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=utf-8", Title: "LiciteAgora" },
        body: text,
        signal: AbortSignal.timeout(10000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
  const n = normalizeWaNumber(number);
  if (!n) return false;
  try {
    // Bots gratuitos: GET simples, só alcançam o número que ativou a apikey
    if (PROVIDER === "callmebot") {
      const url = `https://api.callmebot.com/whatsapp.php?phone=%2B${n}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(CALLMEBOT_KEY)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      return res.ok;
    }
    if (PROVIDER === "textmebot") {
      const url = `https://api.textmebot.com/send.php?recipient=%2B${n}&apikey=${encodeURIComponent(TEXTMEBOT_KEY)}&text=${encodeURIComponent(text)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      return res.ok;
    }
    const url =
      PROVIDER === "zapi"
        ? `https://api.z-api.io/instances/${ZAPI_INSTANCE}/token/${ZAPI_TOKEN}/send-text`
        : `${API_URL.replace(/\/$/, "")}/message/sendText/${INSTANCE}`;
    const headers: Record<string, string> =
      PROVIDER === "zapi"
        ? { "Content-Type": "application/json", "Client-Token": ZAPI_CLIENT }
        : { "Content-Type": "application/json", apikey: API_KEY };
    const body = PROVIDER === "zapi" ? { phone: n, message: text } : { number: n, text };
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Disparos pós-signup:
 *  1. Alerta pro SEU número (novo cadastro — quem, empresa, CNPJ, telefone)
 *  2. Boas-vindas pro cadastrado (só se WHATSAPP_WELCOME_USER=true e ele
 *     informou whatsapp no cadastro)
 * Chamado fire-and-forget — nunca bloqueia nem derruba o cadastro.
 */
export async function notifySignupWhatsApp(ctx: {
  name: string;
  orgName: string;
  cnpj?: string | null;
  whatsapp?: string | null;
  source: "homologation" | "direct";
}): Promise<void> {
  if (!whatsappAutoEnabled()) return;

  const primeiro = ctx.name.trim().split(/\s+/)[0] ?? "";
  const boasVindas = `Oi ${primeiro}, aqui é o time do LiciteAgora. Vi que a ${ctx.orgName} acabou de ativar o acesso — o radar já está varrendo os editais. Qualquer dúvida é só responder aqui.`;

  if (NOTIFY_NUMBER || PROVIDER === "ntfy") {
    const numCliente = normalizeWaNumber(ctx.whatsapp);
    const linhas = [
      "Novo cadastro LiciteAgora",
      ctx.orgName,
      `${ctx.name}${ctx.whatsapp ? ` · ${ctx.whatsapp}` : ""}`,
      ...(ctx.cnpj ? [`CNPJ ${ctx.cnpj}`] : []),
      `origem: ${ctx.source === "homologation" ? "convite PNCP" : "direto"}`,
      // 1-toque: abre o chat do cliente com a mensagem já escrita
      ...(numCliente
        ? [`Responder: https://wa.me/${numCliente}?text=${encodeURIComponent(boasVindas)}`]
        : []),
    ];
    await sendWhatsAppText(NOTIFY_NUMBER, linhas.join("\n")).catch(() => {});
  }

  // Boas-vindas automática direta ao cliente — só provedores que alcançam
  // números de terceiros (zapi/evolution/textmebot). CallMeBot e ntfy não
  // alcançam; nesse caso o link wa.me do alerta cobre o contato com 1 toque.
  if (WELCOME_USER && ctx.whatsapp && !["callmebot", "ntfy"].includes(PROVIDER)) {
    await sendWhatsAppText(ctx.whatsapp, boasVindas).catch(() => {});
  }
}

// Renovação automática de certidões.
// TST (CNDT): portal público com captcha simples — resolvido via visão (gpt-4o).
// Federal/estadual/municipal: captcha forte ou portal próprio — manual por ora.
import OpenAI from "openai";
import { prisma } from "./db";
import type { EmissorRenovacao } from "./certidao-match";

export type { EmissorRenovacao } from "./certidao-match";

const openai = new OpenAI();

export type EmitResult =
  | {
      ok: true;
      pdf?: Buffer;
      numero?: string | null;
      dataEmissao?: string | null;
      dataVencimento?: string | null;
      receiptUrl?: string | null;
      custo?: string | null;
    }
  | { ok: false; reason: string };

function brToIso(d: unknown): string | null {
  if (typeof d !== "string") return null;
  const m = d.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

async function solveCaptcha(imagemB64: string): Promise<string | null> {
  try {
    const r = await openai.chat.completions.create({
      model: "gpt-4o",
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Leia os caracteres desta imagem de captcha. Responda APENAS com os caracteres lidos, sem espaços nem pontuação.",
            },
            {
              type: "image_url",
              image_url: { url: `data:image/jpeg;base64,${imagemB64}` },
            },
          ],
        },
      ],
    });
    const t = (r.choices[0]?.message?.content || "").replace(/[^A-Za-z0-9]/g, "");
    return t.length >= 3 && t.length <= 8 ? t : null;
  } catch {
    return null;
  }
}

// CNDT — Justiça do Trabalho. Fluxo: GET /api/captcha → vision → POST /api/certidao → PDF.
// Captcha errado re-tenta até 4x (cada tentativa ~1 chamada de visão).
export async function emitirCndt(cnpj: string): Promise<EmitResult> {
  const cnpjDigits = cnpj.replace(/\D/g, "");
  if (cnpjDigits.length !== 14) return { ok: false, reason: "CNPJ inválido para emissão" };

  let lastReason = "sem resposta do TST";
  for (let tent = 0; tent < 4; tent++) {
    const cap = await fetch("https://cndt-certidao.tst.jus.br/api/captcha", {
      signal: AbortSignal.timeout(15000),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (!cap?.token || !cap?.imagem) return { ok: false, reason: "captcha do TST indisponível" };

    const resposta = await solveCaptcha(cap.imagem);
    if (!resposta) {
      lastReason = "captcha ilegível";
      continue;
    }

    const res = await fetch("https://cndt-certidao.tst.jus.br/api/certidao", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpfCnpj: cnpjDigits,
        tokenDesafio: cap.token,
        resposta,
        email: "",
      }),
      signal: AbortSignal.timeout(30000),
    }).catch(() => null);
    if (!res) return { ok: false, reason: "timeout no TST" };

    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.includes("pdf")) {
      return { ok: true, pdf: Buffer.from(await res.arrayBuffer()) };
    }

    const body = await res.json().catch(() => null);
    const msg = String(body?.mensagem || body?.erro || body?.message || `HTTP ${res.status}`);
    if (/captcha|caracteres|desafio|resposta/i.test(msg)) {
      lastReason = "captcha rejeitado";
      continue;
    }
    return { ok: false, reason: msg };
  }
  return { ok: false, reason: `não emitida (${lastReason})` };
}

// CND Federal — via API paga da Infosimples (portal usa hCaptcha, sem acesso
// direto). preferencia_emissao=2via aumenta a chance de sucesso quando há
// certidão positiva com efeitos de negativa já válida.
// O token vem do AppSettings da ORGANIZAÇÃO (cada cliente paga a sua conta
// Infosimples); INFOSIMPLES_TOKEN no env serve como fallback da plataforma.
// Custo ~R$0,24/emissão — cobrado da conta de quem detém o token.
export async function emitirCndFederal(cnpj: string, orgToken?: string | null): Promise<EmitResult> {
  const token = orgToken || process.env.INFOSIMPLES_TOKEN;
  if (!token) {
    return { ok: false, reason: "sem token Infosimples — cadastre o seu em /certidoes (conta em infosimples.com)" };
  }

  const cnpjDigits = cnpj.replace(/\D/g, "");
  if (cnpjDigits.length !== 14) return { ok: false, reason: "CNPJ inválido para emissão" };

  const body = new URLSearchParams({
    token,
    cnpj: cnpjDigits,
    preferencia_emissao: "2via",
  });
  const res = await fetch("https://api.infosimples.com/api/v2/consultas/receita-federal/pgfn", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(120000),
  }).catch(() => null);
  if (!res) return { ok: false, reason: "timeout na Infosimples" };

  const json = await res.json().catch(() => null);
  if (!json) return { ok: false, reason: `HTTP ${res.status}` };

  const d = json.data?.[0];
  if (json.code !== 200 || !d) {
    const errs = Array.isArray(json.errors) ? json.errors.join("; ") : json.code_message;
    return { ok: false, reason: errs || "consulta falhou" };
  }
  if (d.conseguiu_emitir_certidao_negativa === false) {
    return { ok: false, reason: d.mensagem || "órgão não emitiu a certidão" };
  }

  // Tenta baixar o PDF do comprovante (site_receipts traz URLs do portal)
  let pdf: Buffer | undefined;
  let receiptUrl: string | null = null;
  const receipts: string[] = Array.isArray(json.site_receipts) ? json.site_receipts : [];
  for (const url of receipts) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const ct = r.headers.get("content-type") || "";
      if (r.ok && ct.includes("pdf")) {
        pdf = Buffer.from(await r.arrayBuffer());
        receiptUrl = url;
        break;
      }
      if (r.ok && !receiptUrl) receiptUrl = url;
    } catch { /* próxima URL */ }
  }

  return {
    ok: true,
    pdf,
    numero: typeof d.certidao_codigo === "string" ? d.certidao_codigo : null,
    dataEmissao: brToIso(d.emissao_data),
    dataVencimento: brToIso(d.validade_data),
    receiptUrl,
    custo: json.header?.price ?? null,
  };
}

export async function emitir(
  emissor: EmissorRenovacao,
  cnpj: string,
  orgToken?: string | null
): Promise<EmitResult> {
  if (emissor === "tst") return emitirCndt(cnpj);
  if (emissor === "federal") return emitirCndFederal(cnpj, orgToken);
  return { ok: false, reason: "emissor desconhecido" };
}

// Token Infosimples da organização (cobrança na conta do cliente)
export async function getInfosimplesToken(organizationId: string): Promise<string | null> {
  const s = await prisma.appSettings.findFirst({
    where: { key: "INFOSIMPLES_TOKEN", organizationId },
    select: { value: true },
  });
  return s?.value || null;
}

// Extrai os campos do PDF emitido (reuso do fluxo /extrair, mas server-side
// a partir do buffer já em disco/memória).
export async function extrairCamposCertidao(texto: string): Promise<{
  dataEmissao: string | null;
  dataVencimento: string | null;
  numero: string | null;
}> {
  const r = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          'Extraia de uma certidão brasileira: {"numero": string|null, "dataEmissao": "YYYY-MM-DD"|null, "dataVencimento": "YYYY-MM-DD"|null}. numero = código de controle/protocolo. Se só houver "válida até", use como dataVencimento. Null quando não constar.',
      },
      { role: "user", content: texto.slice(0, 12000) },
    ],
  });
  try {
    const p = JSON.parse(r.choices[0]?.message?.content || "{}");
    const iso = (v: unknown) =>
      typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    return {
      dataEmissao: iso(p.dataEmissao),
      dataVencimento: iso(p.dataVencimento),
      numero: typeof p.numero === "string" ? p.numero : null,
    };
  } catch {
    return { dataEmissao: null, dataVencimento: null, numero: null };
  }
}

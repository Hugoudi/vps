/**
 * POST /api/monitor-ai
 *
 * Mapeamento assistido por IA para o monitor desktop (Licite Agora Monitor).
 * O app envia o esqueleto do DOM de uma página de disputa de pregão e a IA
 * devolve um "spec" de seletores/regexes que o app usa para:
 *   - extrair snapshot por item (melhor lance, meu lance, posição, tempo)
 *   - localizar o campo e o botão de envio de lance dentro do item
 *
 * Autenticação: Bearer <extensionApiToken> (mesmo token do relay de monitores).
 *
 * Body:   { kind: "disputa-map", platform: string, url: string, dom: string }
 * Return: { ok: true, spec: {...} }
 */

import { NextRequest, NextResponse } from "next/server"
import OpenAI from "openai"
import { prisma } from "@/lib/db"
import { logger } from "@/lib/logger"

export const runtime = "nodejs"
export const maxDuration = 60

async function resolveUser(req: NextRequest) {
  const auth = req.headers.get("authorization")
  const token = auth?.replace(/^Bearer\s+/i, "").trim()
  if (!token) return null
  return prisma.user.findUnique({
    where: { extensionApiToken: token },
    select: { id: true, name: true, email: true, organizationId: true },
  })
}

/** Mesma cadeia do getOpenAIKey(), mas recebe o orgId direto (sem sessão web). */
async function getOpenAIKeyForOrg(orgId: string | null): Promise<string | null> {
  try {
    if (orgId) {
      const s = await prisma.appSettings.findUnique({
        where: { key_organizationId: { key: "OPENAI_API_KEY", organizationId: orgId } },
      })
      if (s?.value) return s.value
    }
    const g = await prisma.appSettings.findFirst({
      where: { key: "OPENAI_API_KEY", organizationId: null },
    })
    if (g?.value) return g.value
  } catch (err) {
    logger.warn({ err }, "[monitor-ai] erro ao buscar chave no banco")
  }
  return process.env.OPENAI_API_KEY || null
}

const SPEC_PROMPT = `Você recebe o esqueleto do DOM de uma página de disputa de pregão eletrônico (portal brasileiro, ex: ComprasNet/cnetmobile, PrimeNG/Angular). A página mostra itens da disputa, cada um com melhor lance, lance próprio do usuário, posição/classificação e um campo + botão para dar lance.

Devolva APENAS um JSON com este formato (null quando não identificar):

{
  "itemContainer": "seletor CSS que casa EXATAMENTE um elemento por item da disputa (ex: 'p-card.cp-item', 'tr.linha-item')",
  "itemIdRegex": "regex com 1 grupo de captura que extrai o número do item do texto do container (ex: 'Item\\\\s*(?:n[°º.]?\\\\s*)?(\\\\d+)')",
  "fields": {
    "melhor": "regex que extrai o MELHOR LANCE ATUAL do texto do container; grupo 1 deve ser o valor monetário (ex: 'Melhor\\\\s*lance\\\\D{0,14}?(R\\\\$\\\\s*[\\\\d.,]+)')",
    "meu": "regex que extrai o MEU lance (do fornecedor logado); null se não houver",
    "classificacao": "regex que extrai a posição/classificação do usuário no item; grupo 1 = número",
    "intervaloMin": "regex do intervalo mínimo entre lances (valor monetário); null se não houver",
    "tempo": "regex do cronômetro do item (HH:MM:SS); null se não houver"
  },
  "bidInput": "seletor CSS do input de valor do lance DENTRO do container do item",
  "bidButton": "seletor CSS do botão de enviar lance DENTRO do container do item; null se preferir usar bidButtonText",
  "bidButtonText": "regex do texto do botão de lance (ex: 'lance|enviar|ofertar')",
  "confirmButtonText": "regex do botão de confirmação em diálogo/modal após o lance (ex: 'sim|confirmar')",
  "confidence": 0.0
}

Regras:
- Regexes casam com o texto completo do container (innerText com espaços normalizados), português brasileiro, case-insensitive.
- Se os seletores CSS forem difíceis de inferir, use classes parciais (ex: [class*="item"]) — elas serão mescladas com heurísticas.
- Não invente IDs que não aparecem no DOM.
- Se a página não parecer uma disputa de pregão, devolva {"itemContainer": null, "confidence": 0} e nada mais.`

const BID_DECIDE_PROMPT = `Você é um licitante humano experiente disputando pregão eletrônico por itens.
Recebe o estado atual do item e decide SE e QUANTO lançar agora — pensando como uma pessoa, não como máquina:
- se o item ainda tem tempo de sobra e o usuário está atrás por pouco, às vezes vale ESPERAR (lance instantâneo toda hora parece robô);
- se o preço ainda vale a pena e o relógio aperta, CUBRA;
- nunca lance abaixo do piso (preço mínimo aceitável da empresa);
- se lançar, o valor deve ser MENOR que o melhor lance atual por pelo menos o intervalo mínimo (ou centavos se não houver).

Responda APENAS JSON neste formato:
{"acao": "lance" | "esperar", "valor": 1234.56, "motivo": "frase curta em pt-BR"}
(valor = null quando acao = "esperar")`

export async function POST(req: NextRequest) {
  const user = await resolveUser(req)
  if (!user) return NextResponse.json({ error: "Token inválido" }, { status: 401 })

  const body = await req.json().catch(() => null)
  const { kind, platform, url, dom, contexto } = (body || {}) as {
    kind?: string
    platform?: string
    url?: string
    dom?: string
    contexto?: Record<string, unknown>
  }

  const apiKey = await getOpenAIKeyForOrg(user.organizationId)
  if (!apiKey) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY não configurada para a organização" },
      { status: 503 },
    )
  }

  // ── Decisão de lance estilo humano (robô-IA do monitor desktop) ────────────
  if (kind === "bid-decide") {
    if (!contexto || typeof contexto !== "object") {
      return NextResponse.json({ error: "Payload inválido" }, { status: 400 })
    }
    try {
      const client = new OpenAI({ apiKey })
      const completion = await client.chat.completions.create({
        model: "gpt-4o-mini",
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: BID_DECIDE_PROMPT },
          { role: "user", content: JSON.stringify(contexto).slice(0, 8000) },
        ],
      })
      const raw = completion.choices[0]?.message?.content || "{}"
      const decision = JSON.parse(raw) as { acao?: string; valor?: number | null; motivo?: string }
      prisma.aiUsageLog.create({
        data: {
          organizationId: user.organizationId ?? null,
          userId: user.id,
          action: "MONITOR_BID_DECIDE",
          model: "gpt-4o-mini",
          promptTokens: completion.usage?.prompt_tokens ?? 0,
          completionTokens: completion.usage?.completion_tokens ?? 0,
          totalTokens: completion.usage?.total_tokens ?? 0,
        },
      }).catch(() => {})
      return NextResponse.json({ ok: true, decision })
    } catch (err) {
      logger.error({ err, userId: user.id }, "[monitor-ai] falha na decisão de lance")
      return NextResponse.json({ error: "Falha ao consultar a IA" }, { status: 502 })
    }
  }

  if (kind !== "disputa-map" || !dom || typeof dom !== "string") {
    return NextResponse.json({ error: "Payload inválido" }, { status: 400 })
  }

  try {
    const client = new OpenAI({ apiKey })
    const completion = await client.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SPEC_PROMPT },
        {
          role: "user",
          content: `Plataforma: ${platform || "desconhecida"}\nURL: ${url || ""}\n\nDOM:\n${dom.slice(0, 24000)}`,
        },
      ],
    })

    const raw = completion.choices[0]?.message?.content || "{}"
    prisma.aiUsageLog.create({
      data: {
        organizationId: user.organizationId ?? null,
        userId: user.id,
        action: "MONITOR_DISPUTA_MAP",
        model: "gpt-4o-mini",
        promptTokens: completion.usage?.prompt_tokens ?? 0,
        completionTokens: completion.usage?.completion_tokens ?? 0,
        totalTokens: completion.usage?.total_tokens ?? 0,
      },
    }).catch(() => {})
    let spec: Record<string, unknown>
    try {
      spec = JSON.parse(raw)
    } catch {
      return NextResponse.json({ error: "IA retornou JSON inválido" }, { status: 502 })
    }

    if (!spec.itemContainer && !spec.fields) {
      logger.info({ userId: user.id, platform, url }, "[monitor-ai] página não reconhecida como disputa")
      return NextResponse.json({ error: "Página não reconhecida como disputa" }, { status: 422 })
    }

    logger.info(
      { userId: user.id, platform, url, confidence: spec.confidence },
      "[monitor-ai] spec de disputa gerado",
    )
    return NextResponse.json({ ok: true, spec })
  } catch (err) {
    logger.error({ err, userId: user.id }, "[monitor-ai] falha na chamada OpenAI")
    return NextResponse.json({ error: "Falha ao consultar a IA" }, { status: 502 })
  }
}

/**
 * GET  /api/monitors/relay  → valida token (usado pela extensão para testar conexão)
 * POST /api/monitors/relay  → recebe eventos/mensagens da extensão Chrome
 *
 * Autenticação: Bearer <extensionApiToken>
 *
 * Payloads aceitos:
 *   A) Legado (keyword):    { sessionUrl, sessionTitle?, keywords[], textSnippet? }
 *   B) Chat completo:       { sessionUrl, sessionTitle?, messages[{text, ts?, sender?, externalId?}], historic? }
 *
 * No modo B o servidor guarda as mensagens em BidMonitorMessage (dedup por
 * externalId), faz o match de keywords no servidor e dispara Web Push para os
 * dispositivos dos usuários da organização — é o que alimenta o app mobile.
 */

import { NextRequest, NextResponse } from "next/server"
import { createHash } from "crypto"
import { prisma } from "@/lib/db"
import { sendExtensionKeywordAlert } from "@/lib/email"
import { sendPushToOrg } from "@/lib/push"
import { logger } from "@/lib/logger"
import type { Prisma } from "@prisma/client"

export const runtime = "nodejs"
export const maxDuration = 60

function detectPlatform(url: string): "LICITANET" | "BLL" | "COMPRASNET" | "COMPRAS_PUBLICAS" | "BEC_SP" | "LICITAR_DIGITAL" | "OUTRO" {
  const u = url.toLowerCase()
  if (u.includes("licitanet"))         return "LICITANET"
  if (u.includes("bll.org.br") || u.includes("bllcompras")) return "BLL"
  if (u.includes("comprasnet") || u.includes("comprasgovernamentais")) return "COMPRASNET"
  if (u.includes("compras.gov"))       return "COMPRASNET"
  if (u.includes("compraspublicas") || u.includes("publicadigital")) return "COMPRAS_PUBLICAS"
  if (u.includes("bec.sp.gov"))        return "BEC_SP"
  if (u.includes("licitardigital"))    return "LICITAR_DIGITAL"
  return "OUTRO"
}

async function resolveUser(req: NextRequest) {
  const auth = req.headers.get("authorization")
  const token = auth?.replace(/^Bearer\s+/i, "").trim()
  if (!token) return null

  return prisma.user.findUnique({
    where: { extensionApiToken: token },
    select: { id: true, name: true, email: true, organizationId: true },
  })
}

/** Hash estável para deduplicação quando a extensão não manda externalId. */
function messageExternalId(m: { sender?: string; text: string; ts?: number }) {
  return createHash("sha256")
    .update(`${m.sender ?? ""}|${(m.text ?? "").slice(0, 300)}`)
    .digest("hex")
    .slice(0, 40)
}

/** Garante organização para o usuário (auto-cria se necessário). */
async function ensureOrgId(user: { id: string; name: string | null; email: string | null; organizationId: string | null }) {
  if (user.organizationId) return user.organizationId

  const emailSlug = (user.email ?? "usuario")
    .split("@")[0]
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "-")
    .slice(0, 40)
  const slug = `${emailSlug}-${user.id.slice(-6)}`
  const org = await prisma.organization.create({
    data: {
      name: user.name || user.email || "Organização",
      slug,
      updatedAt: new Date(),
      user: { connect: { id: user.id } },
    },
    select: { id: true },
  })
  logger.info({ userId: user.id, orgId: org.id }, "[relay] organização criada automaticamente")
  return org.id
}

/** Busca ou cria o BidMonitor para a sessionUrl. */
async function ensureMonitor(orgId: string, sessionUrl: string, sessionTitle?: string, keywords?: string[]) {
  let monitor = await prisma.bidMonitor.findFirst({
    where: { organizationId: orgId, sessionUrl, isActive: true },
    select: { id: true, label: true, alertKeywords: true },
  })

  if (!monitor) {
    const platform = detectPlatform(sessionUrl)
    const label = (sessionTitle?.trim() || new URL(sessionUrl).hostname).slice(0, 120)
    monitor = await prisma.bidMonitor.create({
      data: {
        organizationId: orgId,
        label,
        platform,
        sessionUrl,
        alertKeywords: keywords ?? [],
        isActive: true,
        intervalSeconds: 60,
        lastStatus: "ONLINE",
      },
      select: { id: true, label: true, alertKeywords: true },
    })
    logger.info({ monitorId: monitor.id, sessionUrl }, "[relay] monitor criado automaticamente pela extensão")
  }
  return monitor
}

// Valida token — usado pelo popup da extensão para testar conexão
export async function GET(req: NextRequest) {
  const user = await resolveUser(req)
  if (!user) return NextResponse.json({ error: "Token inválido" }, { status: 401 })
  return NextResponse.json({ ok: true, user: user.name })
}

// Recebe evento/mensagens da extensão
export async function POST(req: NextRequest) {
  const user = await resolveUser(req)
  if (!user) return NextResponse.json({ error: "Token inválido" }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body?.sessionUrl) {
    return NextResponse.json({ error: "Dados inválidos" }, { status: 400 })
  }

  const { sessionUrl, sessionTitle, keywords, textSnippet, messages, historic } = body as {
    sessionUrl: string
    sessionTitle?: string
    keywords?: string[]
    textSnippet?: string
    messages?: Array<{ text: string; ts?: number; sender?: string; externalId?: string }>
    historic?: boolean // lote do pré-scan: guarda mas não alerta/pusha
  }

  const hasMessages = Array.isArray(messages) && messages.length > 0
  if (!hasMessages && !keywords?.length) {
    return NextResponse.json({ error: "Dados inválidos" }, { status: 400 })
  }

  const orgId = await ensureOrgId(user)
  const monitor = await ensureMonitor(orgId, sessionUrl, sessionTitle, keywords)

  const now = new Date()

  // ── Modo B: lote de mensagens do chat ──────────────────────────────────────
  if (hasMessages) {
    // Normaliza e limita o lote (defesa contra payload abusivo)
    const incoming = messages
      .filter((m) => m && typeof m.text === "string" && m.text.trim().length > 0)
      .slice(0, 200)
      .map((m) => ({
        externalId: (m.externalId && String(m.externalId).slice(0, 80)) || messageExternalId(m),
        sender: (m.sender ?? "").slice(0, 120),
        text: m.text.slice(0, 1000),
        sentAt: m.ts ? new Date(m.ts) : null,
      }))

    if (incoming.length === 0) {
      return NextResponse.json({ ok: true, stored: 0 })
    }

    // Dedup: descobre quais externalIds já existem para este monitor
    const existing = await prisma.bidMonitorMessage.findMany({
      where: {
        monitorId: monitor.id,
        externalId: { in: incoming.map((m) => m.externalId) },
      },
      select: { externalId: true },
    })
    const existingIds = new Set(existing.map((e) => e.externalId))
    const fresh = incoming.filter((m) => !existingIds.has(m.externalId))

    if (fresh.length > 0) {
      await prisma.bidMonitorMessage.createMany({
        data: fresh.map((m) => ({
          monitorId: monitor.id,
          externalId: m.externalId,
          sender: m.sender,
          text: m.text,
          sentAt: m.sentAt,
        })),
        skipDuplicates: true,
      })
    }

    await prisma.bidMonitor.update({
      where: { id: monitor.id },
      data: {
        lastPolledAt: now,
        lastStatus: "ONLINE",
        ...(fresh.length > 0 ? { lastMessageAt: now } : {}),
      },
    })

    // Pré-scan = histórico: guarda mas não alerta nem pusha (mesma regra do
    // Licitante Prime — baseline nunca dispara alerta).
    if (historic || fresh.length === 0) {
      return NextResponse.json({ ok: true, stored: fresh.length, historic: !!historic })
    }

    // ── Keyword match no servidor (keywords editáveis pelo celular valem já) ──
    const monitorKeywords = (monitor.alertKeywords ?? []).map((k) => k.toLowerCase())
    const hitKeywords = new Set<string>()
    if (monitorKeywords.length > 0) {
      for (const m of fresh) {
        const lower = m.text.toLowerCase()
        for (const kw of monitorKeywords) {
          if (kw && lower.includes(kw)) hitKeywords.add(kw)
        }
      }
    }

    const triggered = [...hitKeywords]

    // Registra evento (alimenta a aba "Ver histórico" existente)
    await prisma.bidMonitorEvent.create({
      data: {
        monitorId: monitor.id,
        eventType: triggered.length > 0 ? "KEYWORD_ALERT" : "NEW_MESSAGES",
        messages: fresh.slice(0, 50).map((m) => ({
          sender: m.sender || "Chat",
          text: m.text,
          timestamp: (m.sentAt ?? now).toISOString(),
        })) as Prisma.InputJsonValue,
        keywords: triggered,
      },
    })

    // ── Email no keyword match (compatível com o fluxo atual) ────────────────
    if (triggered.length > 0 && user.email) {
      await sendExtensionKeywordAlert(user.email, user.name ?? "Usuário", {
        keywords: triggered,
        sessionTitle: sessionTitle ?? monitor.label,
        sessionUrl,
        textSnippet: fresh[0]?.text.slice(0, 400),
      }).catch(() => {})
    }

    // ── Web Push: TODA mensagem nova vira push (decisão do produto) ──────────
    const first = fresh[0]
    const preview = `${first.sender ? first.sender + ": " : ""}${first.text}`.slice(0, 180)
    await sendPushToOrg(orgId, {
      title: triggered.length > 0
        ? `🚨 ${monitor.label}`
        : `💬 ${monitor.label}`,
      body: fresh.length === 1
        ? preview
        : `${fresh.length} novas mensagens — ${preview}`,
      url: `/monitor?m=${monitor.id}`,
      tag: `monitor-${monitor.id}`,
    }).catch((e) => logger.warn({ e }, "[relay] push falhou"))

    return NextResponse.json({
      ok: true,
      stored: fresh.length,
      keywordHits: triggered,
    })
  }

  // ── Modo A (legado): só keyword + snippet ──────────────────────────────────
  logger.info({ userId: user.id, keywords, sessionUrl }, "[relay] evento de keyword da extensão")

  if (user.email) {
    await sendExtensionKeywordAlert(user.email, user.name ?? "Usuário", {
      keywords: keywords!,
      sessionTitle,
      sessionUrl,
      textSnippet,
    }).catch(() => {})
  }

  await prisma.bidMonitor.update({
    where: { id: monitor.id },
    data: { lastPolledAt: now, lastStatus: "ONLINE" },
  }).catch(() => {})

  await prisma.bidMonitorEvent.create({
    data: {
      monitorId: monitor.id,
      eventType: "KEYWORD_ALERT",
      messages: (textSnippet
        ? [{ sender: "Extensão Chrome", text: textSnippet, timestamp: new Date().toISOString() }]
        : []) as Prisma.InputJsonValue,
      keywords: keywords ?? [],
    },
  })

  await sendPushToOrg(orgId, {
    title: `🚨 ${monitor.label}`,
    body: `Palavra-chave: ${(keywords ?? []).join(", ")}${textSnippet ? ` — ${textSnippet.slice(0, 120)}` : ""}`,
    url: `/monitor?m=${monitor.id}`,
    tag: `monitor-${monitor.id}`,
  }).catch((e) => logger.warn({ e }, "[relay] push falhou"))

  return NextResponse.json({ ok: true })
}

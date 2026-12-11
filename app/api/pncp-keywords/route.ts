/**
 * /api/pncp-keywords
 *
 * CRUD de palavras-chave do Scanner PNCP para a organização do usuário.
 *
 * GET    — lista keywords ativas da organização
 * POST   — cria nova keyword (body: { keyword, uf?, valorMaximo? })
 * DELETE — remove keyword (query param ?id=)
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"
import { maxKeywords } from "@/lib/plan-gates"
import { canonicalCidade } from "@/lib/cidades"
import { isJunkKeyword } from "@/lib/keyword-filter"

export const runtime = "nodejs"

// ─── GET /api/pncp-keywords ───────────────────────────────────────────────────

export async function GET() {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const keywords = await prisma.pncpKeyword.findMany({
    where:   { organizationId: user.organizationId },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id:          true,
      keyword:     true,
      uf:          true,
      cidade:      true,
      valorMaximo: true,
      isActive:    true,
      createdAt:   true,
    },
  })

  return NextResponse.json(keywords)
}

// ─── POST /api/pncp-keywords ──────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const body = await req.json().catch(() => ({}))
  const keyword = (body.keyword ?? "").toString().trim()

  const uf          = body.uf ? String(body.uf).toUpperCase().slice(0, 2) : null
  const cidadeRaw   = body.cidade ? String(body.cidade).trim().slice(0, 120) : null
  // Canoniza para o nome oficial IBGE — o match usa igualdade normalizada
  const cidade      = cidadeRaw ? await canonicalCidade(uf, cidadeRaw) : null
  const valorMaximo = body.valorMaximo ? parseFloat(body.valorMaximo) : null

  // Keyword vazia é permitida quando há filtro geográfico — vira wildcard
  // ("monitora tudo daquela cidade/UF"). Sem keyword nem geo, não há o que filtrar.
  if (!keyword && !uf && !cidade) {
    return NextResponse.json({ error: "Informe uma palavra-chave ou um filtro de UF/cidade" }, { status: 400 })
  }
  if (keyword && keyword.length < 2) {
    return NextResponse.json({ error: "Keyword deve ter ao menos 2 caracteres" }, { status: 400 })
  }
  if (keyword.length > 120) {
    return NextResponse.json({ error: "Keyword muito longa (máx. 120 caracteres)" }, { status: 400 })
  }
  if (keyword && isJunkKeyword(keyword)) {
    return NextResponse.json(
      { error: "Essa palavra-chave é muito genérica — geraria milhares de alertas irrelevantes. Use um termo que descreva o que você vende (ex.: \"luminária\", \"material hospitalar\")." },
      { status: 400 },
    )
  }

  // Limite por plano (FREE=3, PROFESSIONAL+=ilimitado c/ teto 200)
  const org = await prisma.organization.findUnique({ where: { id: user.organizationId }, select: { plan: true } });
  const planLimit = org ? maxKeywords(org.plan as any) : 0;
  const hardLimit = planLimit === 0 ? 200 : planLimit;

  const count = await prisma.pncpKeyword.count({
    where: { organizationId: user.organizationId, isActive: true },
  })
  if (hardLimit > 0 && count >= hardLimit) {
    return NextResponse.json(
      { error: `Limite de ${hardLimit} keyword${hardLimit > 1 ? "s" : ""} atingido no seu plano. Faça upgrade para adicionar mais.` },
      { status: 403 },
    )
  }

  // Evitar duplicata na mesma organização. Com keyword vazia (wildcard geo),
  // a unicidade é do par (uf, cidade) — senão duas cidades colidiriam em "".
  const existing = await prisma.pncpKeyword.findFirst({
    where: keyword
      ? {
          organizationId: user.organizationId,
          keyword: { equals: keyword, mode: "insensitive" },
        }
      : {
          organizationId: user.organizationId,
          keyword: "",
          uf,
          cidade,
        },
  })
  if (existing) {
    // Se estava inativa, reativa
    if (!existing.isActive) {
      const updated = await prisma.pncpKeyword.update({
        where: { id: existing.id },
        data:  { isActive: true },
      })
      return NextResponse.json(updated, { status: 200 })
    }
    return NextResponse.json({ error: "Keyword já cadastrada" }, { status: 409 })
  }

  const created = await prisma.pncpKeyword.create({
    data: {
      organizationId: user.organizationId,
      keyword,
      uf:          uf || null,
      cidade:      cidade || null,
      valorMaximo: valorMaximo && !isNaN(valorMaximo) ? valorMaximo : null,
    },
  })

  return NextResponse.json(created, { status: 201 })
}

// ─── PATCH /api/pncp-keywords?id= ────────────────────────────────────────────
// Atualiza uf e/ou cidade de uma keyword existente.

export async function PATCH(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const id = req.nextUrl.searchParams.get("id") ?? ""
  if (!id) return NextResponse.json({ error: "Parâmetro id obrigatório" }, { status: 400 })

  // Verificar ownership
  const kw = await prisma.pncpKeyword.findFirst({
    where: { id, organizationId: user.organizationId },
  })
  if (!kw) return NextResponse.json({ error: "Keyword não encontrada" }, { status: 404 })

  const body = await req.json().catch(() => ({}))

  // uf: null para remover filtro, string de 2 chars para definir
  let uf: string | null | undefined
  if (body.uf !== undefined) {
    uf = body.uf === null || body.uf === ""
      ? null
      : String(body.uf).toUpperCase().slice(0, 2)
  }

  // cidade: null para remover, string para definir (canonizada p/ nome IBGE)
  let cidade: string | null | undefined
  if (body.cidade !== undefined) {
    if (body.cidade === null || body.cidade === "") {
      cidade = null
    } else {
      const cidadeRaw = String(body.cidade).trim().slice(0, 120)
      const ufEfetiva = uf !== undefined ? uf : kw.uf
      cidade = await canonicalCidade(ufEfetiva, cidadeRaw)
    }
  }

  const data: Record<string, unknown> = { updatedAt: new Date() }
  if (uf !== undefined)      data.uf = uf
  if (cidade !== undefined)  data.cidade = cidade
  if (body.valorMaximo !== undefined) {
    const v = parseFloat(body.valorMaximo)
    data.valorMaximo = !isNaN(v) ? v : null
  }

  const updated = await prisma.pncpKeyword.update({
    where: { id },
    data,
    select: { id: true, keyword: true, uf: true, cidade: true, valorMaximo: true, isActive: true },
  })

  return NextResponse.json(updated)
}

// ─── DELETE /api/pncp-keywords?id= ───────────────────────────────────────────

export async function DELETE(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const id = req.nextUrl.searchParams.get("id") ?? ""
  if (!id) return NextResponse.json({ error: "Parâmetro id obrigatório" }, { status: 400 })

  // Verificar ownership
  const kw = await prisma.pncpKeyword.findFirst({
    where: { id, organizationId: user.organizationId },
  })
  if (!kw) return NextResponse.json({ error: "Keyword não encontrada" }, { status: 404 })

  // Soft-delete (desativa) para manter histórico de notificações
  await prisma.pncpKeyword.update({
    where: { id },
    data:  { isActive: false },
  })

  return NextResponse.json({ ok: true })
}

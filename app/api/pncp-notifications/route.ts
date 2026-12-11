/**
 * /api/pncp-notifications
 *
 * GET  — lista todas as notificações PNCP (global, sem filtro de org).
 *        É intencional: a tela /alerts é o buscador de editais do Brasil.
 *        As keywords da org não filtram esta lista — elas definem o que o
 *        usuário recebe por EMAIL (digest do pncp-scan). Filtragem na tela
 *        é feita pelos controles de UF/cidade/modalidade/keyword/data.
 * POST — marca notificação como lida / importada
 */

import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  const t0 = Date.now()
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const sp    = req.nextUrl.searchParams
  const page  = Math.max(1, parseInt(sp.get("page") ?? "1"))
  const limit = Math.min(200, Math.max(1, parseInt(sp.get("limit") ?? "100")))
  const skip  = (page - 1) * limit
  const soNaoLidas = sp.get("unread") === "1"
  const ufFilter   = sp.get("uf") || undefined
  const kwFilter   = sp.get("keyword") || undefined
  const cidadeFilter = sp.get("cidade") || undefined
  const modalidadeFilter = sp.get("modalidade") || undefined
  const dateType = sp.get("dateType") || "disputa" // "publicacao" ou "disputa"
  const dateFrom = sp.get("dateFrom") || undefined
  const dateTo   = sp.get("dateTo") || undefined
  const qFilter  = (sp.get("q") || "").trim() || undefined

  // Filtro de data server-side
  const dateField = dateType === "publicacao" ? "dataPublicacao" : "dataEncerramentoProposta"
  const dateWhere: Record<string, unknown> = {}
  if (dateFrom) dateWhere.gte = new Date(`${dateFrom}T00:00:00`)
  if (dateTo)   dateWhere.lte = new Date(`${dateTo}T23:59:59`)

  // Busca textual (q): resolve os pncpIds candidatos via índice trigrama
  // (f_unaccent) — insensível a caso E a acentos ("generos" acha "gêneros").
  // Prisma não emite f_unaccent(), então os ids vêm de queryRaw e entram
  // como filtro IN no groupBy abaixo.
  let qPncpIds: string[] | null = null
  if (qFilter) {
    const terms = qFilter.split("|").map((t) => t.trim()).filter(Boolean)
    const conds = terms.map((t) => {
      const pat = `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
      return Prisma.sql`(f_unaccent(lower(objeto)) ILIKE f_unaccent(${pat}) OR f_unaccent(lower("orgaoNome")) ILIKE f_unaccent(${pat}))`
    })
    const itemConds = terms.map((t) => {
      const pat = `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
      return Prisma.sql`f_unaccent(lower("descricoes")) ILIKE f_unaccent(${pat})`
    })
    const idRows = await prisma.$queryRaw<{ pncpId: string }[]>`
      SELECT DISTINCT "pncpId" FROM "PncpNotification" WHERE ${Prisma.join(conds, " OR ")}
      UNION
      SELECT "pncpId" FROM "PncpItemTexto" WHERE ${Prisma.join(itemConds, " OR ")}
    `
    qPncpIds = idRows.map((r) => r.pncpId)
  }

  const where = {
    ...(soNaoLidas ? { isRead: false } : {}),
    ...(ufFilter ? { uf: ufFilter } : {}),
    ...(kwFilter ? { keyword: kwFilter } : {}),
    ...(cidadeFilter ? { cidade: cidadeFilter } : {}),
    ...(modalidadeFilter ? { modalidade: { contains: modalidadeFilter, mode: "insensitive" as const } } : {}),
    ...(qPncpIds ? { pncpId: { in: qPncpIds } } : {}),
    ...((dateFrom || dateTo) ? { [dateField]: dateWhere } : {}),
  }

  // A tabela guarda uma linha por ORG que casou o edital (cada org tem seu
  // isRead/score/keyword). A listagem é global — sem dedup, o mesmo edital
  // aparecia N vezes seguidas, uma por org. Dedup por pncpId: groupBy
  // devolve os ids da página na ordem certa, depois buscamos a melhor
  // linha de cada edital (maior score) para exibir.
  const [groups, allGroups] = await Promise.all([
    prisma.pncpNotification.groupBy({
      by: ["pncpId"],
      where,
      orderBy: [
        { _max: { score: "desc" } },
        { _max: { dataPublicacao: "desc" } },
      ],
      skip,
      take: limit,
    }),
    prisma.pncpNotification.groupBy({ by: ["pncpId"], where }),
  ]);

  const pncpIds = groups.map((g) => g.pncpId);
  const total = allGroups.length;

  const rows = pncpIds.length
    ? await prisma.pncpNotification.findMany({
        where: { pncpId: { in: pncpIds } },
        select: {
        id:             true,
        createdAt:      true,
        updatedAt:      true,
        keyword:        true,
        pncpId:         true,
        orgaoNome:      true,
        orgaoCnpj:      true,
        objeto:         true,
        valorEstimado:  true,
        uf:             true,
        cidade:         true,
        dataPublicacao: true,
        dataEncerramentoProposta: true,
        urlEdital:      true,
        pncpUrl:        true,
        linkSistemaOrigem: true,
        modalidade:      true,
        modalidadeCodigo: true,
        modalidadeNome:   true,
        isRead:         true,
        isImported:     true,
        score:          true,
        tags:           true,
      },
    })
    : [];

  // Uma linha por pncpId: fica a de maior score (empate → mais recente)
  const bestByPncpId = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const cur = bestByPncpId.get(r.pncpId);
    if (
      !cur ||
      (r.score ?? 0) > (cur.score ?? 0) ||
      ((r.score ?? 0) === (cur.score ?? 0) && r.createdAt > cur.createdAt)
    ) {
      bestByPncpId.set(r.pncpId, r);
    }
  }
  const notifications = pncpIds
    .map((id) => bestByPncpId.get(id))
    .filter((n): n is NonNullable<typeof n> => n != null);

  const elapsed = Date.now() - t0
  if (elapsed > 500) {
    console.warn(`[perf] GET /api/pncp-notifications ${elapsed}ms (page=${page} limit=${limit} total=${total})`)
  }

  return NextResponse.json({ notifications, total, page, limit }, {
    headers: { "X-Response-Time-ms": String(elapsed) },
  })
}

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const body = await req.json().catch(() => ({}))
  const { id, action } = body as { id?: string; action?: "read" | "import" }

  if (!id || !action) {
    return NextResponse.json({ error: "id e action são obrigatórios" }, { status: 400 })
  }

  const notif = await prisma.pncpNotification.findFirst({
    where: { id },
  })
  if (!notif) return NextResponse.json({ error: "Notificação não encontrada" }, { status: 404 })

  if (action === "read") {
    await prisma.pncpNotification.update({ where: { id }, data: { isRead: true } })
    return NextResponse.json({ ok: true })
  }

  if (action === "import") {
    // Apenas marca como lida — isImported será marcado quando a importação
    // for realmente concluída na página /imports (confirm do import-job)
    await prisma.pncpNotification.update({
      where: { id },
      data:  { isRead: true },
    })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: "action inválida" }, { status: 400 })
}

// ─── DELETE /api/pncp-notifications?id= ──────────────────────────────────────
export async function DELETE(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const id = req.nextUrl.searchParams.get("id") ?? ""
  if (!id) return NextResponse.json({ error: "Parâmetro id obrigatório" }, { status: 400 })

  const notif = await prisma.pncpNotification.findFirst({
    where: { id },
  })
  if (!notif) return NextResponse.json({ error: "Notificação não encontrada" }, { status: 404 })

  await prisma.pncpNotification.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}

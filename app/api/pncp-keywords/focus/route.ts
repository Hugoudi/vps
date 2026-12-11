/**
 * POST /api/pncp-keywords/focus  { uf: "RO" }
 *
 * Foco geográfico em 1 clique: aplica a UF em todas as keywords ativas
 * da org que ainda varrem o Brasil inteiro (uf=null). Keywords já
 * restritas a outra UF ou cidade não são tocadas.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

const UFS = new Set([
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG",
  "PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO",
]);

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const uf = String(body.uf ?? "").toUpperCase().slice(0, 2);
  if (!UFS.has(uf)) {
    return NextResponse.json({ error: "UF inválida" }, { status: 400 });
  }

  const res = await prisma.pncpKeyword.updateMany({
    where: { organizationId: user.organizationId, isActive: true, uf: null, cidade: null },
    data:  { uf, updatedAt: new Date() },
  });

  const { trackFunnelEvent } = await import("@/lib/funnel-db");
  trackFunnelEvent({
    stage:          "activation",
    event:          "radar:focused_uf",
    organizationId: user.organizationId,
    data:           { uf, keywordsAfetadas: res.count },
  }).catch(() => {});

  return NextResponse.json({ ok: true, uf, keywordsAfetadas: res.count });
}

/**
 * /api/welcome/config-radar
 *
 * POST — salva a configuração de radar escolhida pelo usuário no onboarding:
 *   { keywords: string[], ufs: string[], cidade?: string }
 *
 * O modelo de dados é (keyword, uf, cidade) por linha — cada UF escolhida
 * vira uma linha por keyword (o scan cruza geo por linha). Sem UF = nacional.
 * Cidade só é aplicada quando exatamente 1 UF foi escolhida.
 */

import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canonicalCidade } from "@/lib/cidades";
import { isJunkKeyword } from "@/lib/keyword-filter";
import { trackFunnelEvent } from "@/lib/funnel-db";

export const runtime = "nodejs";

const BR_UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
]);

const MAX_KEYWORDS = 8;
const MAX_UFS = 6;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.organizationId) {
    return NextResponse.json({ error: "Sessão expirada — faça login novamente" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const kwsRaw = Array.isArray(body.keywords) ? body.keywords : [];
  const ufsRaw = Array.isArray(body.ufs) ? body.ufs : [];
  const cidadeRaw = body.cidade ? String(body.cidade).trim().slice(0, 120) : null;

  // Sanitiza keywords: trim, dedupe, corta junk — o radar nasce limpo
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const k of kwsRaw) {
    const kw = String(k).trim().slice(0, 120);
    if (kw.length < 2 || isJunkKeyword(kw)) continue;
    const key = kw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    keywords.push(kw);
    if (keywords.length >= MAX_KEYWORDS) break;
  }
  if (keywords.length === 0) {
    return NextResponse.json(
      { error: "Escolha ao menos uma palavra-chave que descreva o que você vende (ex.: \"medicamento\", \"luminária\")." },
      { status: 400 },
    );
  }

  const ufs: string[] = [...new Set(
    (ufsRaw as unknown[]).map((u) => String(u).toUpperCase().slice(0, 2)),
  )].filter((u) => BR_UFS.has(u)).slice(0, MAX_UFS);

  // Cidade só pode ser combinada com 1 UF (o filtro geo é por linha)
  const cidade = cidadeRaw && ufs.length === 1 ? await canonicalCidade(ufs[0], cidadeRaw) : null;

  const organizationId = user.organizationId;

  // Substitui o conjunto inteiro: desativa as auto-detectadas e recria
  // exatamente o que o usuário escolheu (idempotente se clicar 2x).
  await prisma.pncpKeyword.updateMany({
    where: { organizationId, isActive: true },
    data:  { isActive: false },
  });

  const geo: Array<string | null> = ufs.length > 0 ? ufs : [null];
  const rows = keywords.flatMap((keyword) =>
    geo.map((uf) => ({
      organizationId,
      keyword,
      uf,
      cidade: uf && cidade ? cidade : null,
    })),
  );

  await prisma.pncpKeyword.createMany({ data: rows });

  // Quando o usuário escolhe 1 UF, ela vira o default do onboarding
  // (welcome/scan usa onboardingUf como fallback de filtro).
  if (ufs.length === 1) {
    await prisma.organization.update({
      where: { id: organizationId },
      data:  { onboardingUf: ufs[0] },
    }).catch(() => {});
  }

  await trackFunnelEvent({
    stage:          "activation",
    event:          "onboarding:radar_configured",
    organizationId,
    userId:         user.id,
    email:          user.email,
    data: {
      keywords: keywords.length,
      ufs,
      cidade,
      rows:      rows.length,
      scope:     ufs.length === 0 ? "nacional" : cidade ? "cidade" : "estadual",
    },
  });

  return NextResponse.json({ ok: true, saved: rows.length, keywords, ufs, cidade });
}

/**
 * POST /api/public/lead
 *
 * Converte sinais da landing em OutreachSequence "landing_recovery":
 *   origem "landing_cnpj" — consultou CNPJ, viu o resultado, deixou e-mail
 *   origem "landing_feed" — pediu aviso de edital parecido no stream PNCP
 *
 * Idempotente: duplicata, suprimido ou já-cliente → { ok: true } sem criar nada.
 * Nunca devolve dados do fornecedor — só { ok, convite? }.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { preflightEmail } from "@/lib/email-preflight";
import { createSignupConviteLink } from "@/lib/signup-link";

export const runtime = "nodejs";

const ORIGENS = new Set(["landing_cnpj", "landing_feed"]);
const RECOVERY_CAMPAIGN = "landing_recovery";
const FIRST_STEP_DELAY_MS = 20 * 60 * 60 * 1000; // step 2 sai em ~20h

function tokenFromLink(link: string | null): string | null {
  if (!link) return null;
  try { return new URL(link).searchParams.get("t"); } catch { return null; }
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim()
    ?? req.headers.get("x-real-ip")
    ?? "unknown";

  const rl = await rateLimit(`lead:${ip}`, 5, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Muitas requisições. Tente em 1 minuto." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } },
    );
  }

  let body: { email?: string; cnpj?: string; termos?: string[]; origem?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const email = (body.email ?? "").toLowerCase().trim();
  const cnpj = (body.cnpj ?? "").replace(/\D/g, "") || null;
  const termos = Array.isArray(body.termos)
    ? body.termos.filter((t): t is string => typeof t === "string").slice(0, 5)
    : [];
  const origem = ORIGENS.has(body.origem ?? "") ? body.origem! : "landing_feed";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
  }

  const pre = await preflightEmail(email);
  if (!pre.ok) {
    return NextResponse.json(
      { error: "Não conseguimos entregar nesse e-mail. Confira se está certo." },
      { status: 400 },
    );
  }

  // Suprimido → 200 silencioso (não revela que está na lista)
  const optOut = await prisma.emailOptOut.findUnique({ where: { email }, select: { id: true } });
  if (optOut) return NextResponse.json({ ok: true });

  // Já é cliente (mesmo e-mail ou mesmo CNPJ) → não cria cadência
  const [existingUser, existingOrg] = await Promise.all([
    prisma.user.findFirst({ where: { email }, select: { id: true } }),
    cnpj
      ? prisma.organization.findFirst({ where: { cnpj }, select: { id: true } })
      : Promise.resolve(null),
  ]);
  if (existingUser || existingOrg) return NextResponse.json({ ok: true });

  // Já em cadência → devolve o link do convite existente, sem duplicar
  const existing = await prisma.outreachSequence.findFirst({
    where: { email, status: "PENDING" },
    select: { signupToken: true },
  });
  if (existing) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";
    return NextResponse.json({
      ok: true,
      convite: existing.signupToken ? `${appUrl}/convite?t=${existing.signupToken}` : undefined,
    });
  }

  // Contexto do CNPJ: razão social + contrato âncora para keywords
  let nomeForn: string | null = null;
  let contratoCacheId: string | null = null;
  if (cnpj) {
    const fmt = `${cnpj.slice(0,2)}.${cnpj.slice(2,5)}.${cnpj.slice(5,8)}/${cnpj.slice(8,12)}-${cnpj.slice(12)}`;
    const contrato = await prisma.pncpContratoCache.findFirst({
      where: { OR: [{ cnpjFornecedor: cnpj }, { cnpjFornecedor: fmt }] },
      select: { id: true, nomeFornecedor: true, nomeFantasiaFornecedor: true },
      orderBy: { dataPublicacao: "desc" },
    });
    nomeForn = contrato?.nomeFantasiaFornecedor || contrato?.nomeFornecedor || null;
    contratoCacheId = contrato?.id ?? null;
  }
  // Lead do feed sem CNPJ: ancora num contrato cujo objeto case com os termos
  if (!contratoCacheId && termos.length > 0) {
    const ancora = await prisma.pncpContratoCache.findFirst({
      where: { objeto: { contains: termos[0], mode: "insensitive" } },
      select: { id: true },
      orderBy: { dataPublicacao: "desc" },
    });
    contratoCacheId = ancora?.id ?? null;
  }

  const convite = await createSignupConviteLink(
    {
      cnpjForn: cnpj,
      emailForn: email,
      nomeForn,
      termos,
      utm_source: origem,
      utm_campaign: RECOVERY_CAMPAIGN,
    },
    { utmSource: origem, utmCampaign: RECOVERY_CAMPAIGN, utmMedium: "email" },
  );

  await prisma.outreachSequence.create({
    data: {
      email,
      cnpjFornecedor: cnpj,
      nomeEmpresa: nomeForn,
      contratoCacheId,
      step: 2, // entra direto no step de entrega — cadência inbound de 3 toques
      status: "PENDING",
      nextStepAt: new Date(Date.now() + FIRST_STEP_DELAY_MS),
      signupToken: tokenFromLink(convite),
      utmSource: origem,
      utmCampaign: RECOVERY_CAMPAIGN,
    },
  });

  return NextResponse.json({ ok: true, convite });
}

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

/**
 * GET /api/phone/stats
 * Status do pipeline de prospecção para o app Android.
 * Auth: header x-phone-key === PHONE_API_KEY.
 */

function authed(req: Request): boolean {
  const key = process.env.PHONE_API_KEY;
  return !!key && req.headers.get("x-phone-key") === key;
}

export async function GET(req: Request) {
  if (!authed(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const [prontos, porTipo, lastVal, optouts24h, enviados24h, estoqueQ, backlogQ] = await Promise.all([
    prisma.$queryRaw<{ tier: string | null; n: bigint }[]>`
      SELECT COALESCE("prospeccaoTier",'?') AS tier, count(*)::int AS n
      FROM "PncpContratoCache" c
      WHERE (NULLIF("emailFornecedor",'') IS NOT NULL OR NULLIF("pdfEmailExtraido",'') IS NOT NULL)
        AND "emailProspeccaoEnviadoEm" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "EmailOptOut" o
           WHERE lower(o.email) = lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor")))
      GROUP BY 1`,
    prisma.$queryRaw<{ tipo: string | null; n: bigint }[]>`
      SELECT COALESCE("tipoContratoNome",'?') AS tipo, count(*)::int AS n
      FROM "PncpContratoCache" c
      WHERE (NULLIF("emailFornecedor",'') IS NOT NULL OR NULLIF("pdfEmailExtraido",'') IS NOT NULL)
        AND "emailProspeccaoEnviadoEm" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "EmailOptOut" o
           WHERE lower(o.email) = lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor")))
      GROUP BY 1`,
    prisma.appSettings.findFirst({
      where: { key: "prospeccao.lastLocalValidation", organizationId: null },
      select: { value: true },
    }),
    prisma.emailOptOut.count({ where: { createdAt: { gte: new Date(Date.now() - 86400e3) } } }),
    prisma.emailSendLog.count({ where: { status: "sent", sentAt: { gte: new Date(Date.now() - 86400e3) } } }).catch(() => 0),
    prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(DISTINCT lower(v.email))::int AS n
      FROM "EmailValidado" v
      WHERE v."validadoEm" > now() - interval '30 days'
        AND NOT EXISTS (SELECT 1 FROM "EmailOptOut" o WHERE lower(o.email) = lower(v.email))
        AND EXISTS (SELECT 1 FROM "PncpContratoCache" c
           WHERE lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor")) = lower(v.email)
             AND c."emailProspeccaoEnviadoEm" IS NULL)`.catch(() => [{ n: BigInt(0) }]),
    prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(DISTINCT lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor")))::int AS n
      FROM "PncpContratoCache" c
      WHERE (NULLIF("emailFornecedor",'') IS NOT NULL OR NULLIF("pdfEmailExtraido",'') IS NOT NULL)
        AND "emailProspeccaoEnviadoEm" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "EmailOptOut" o
           WHERE lower(o.email) = lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor")))
        AND NOT EXISTS (SELECT 1 FROM "EmailValidado" v
           WHERE lower(v.email) = lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor"))
             AND v."validadoEm" > now() - interval '30 days')`.catch(() => [{ n: BigInt(0) }]),
  ]);

  let ultimaValidacao: unknown = null;
  try { ultimaValidacao = lastVal?.value ? JSON.parse(lastVal.value) : null; } catch { ultimaValidacao = lastVal?.value ?? null; }

  return NextResponse.json({
    prontos: Object.fromEntries(prontos.map(r => [r.tier ?? "?", Number(r.n)])),
    porTipo: Object.fromEntries(porTipo.map(r => [r.tipo ?? "?", Number(r.n)])),
    totalProntos: prontos.reduce((a, r) => a + Number(r.n), 0),
    ultimaValidacao,
    optouts24h,
    enviados24h,
    estoqueValidado: Number(estoqueQ?.[0]?.n ?? 0),
    backlogValidacao: Number(backlogQ?.[0]?.n ?? 0),
  });
}

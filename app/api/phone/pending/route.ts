import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

/**
 * GET /api/phone/pending?tier=A&limit=100&days=7
 * Lista de emails pendentes de validação — o app Android consome e faz o
 * probe SMTP local (porta 25 existe só na rede de casa).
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

  const u = new URL(req.url);
  const tier = (u.searchParams.get("tier") ?? "A").toUpperCase();
  const limit = Math.min(500, Math.max(1, parseInt(u.searchParams.get("limit") ?? "100", 10) || 100));
  // Janela padrão ampla: o objetivo é drenar o backlog inteiro e formar
  // estoque validado — a frescura do lead quem decide é o disparo, não
  // a validação (mailbox continua existindo independente da data).
  const days = Math.min(365, Math.max(1, parseInt(u.searchParams.get("days") ?? "365", 10) || 365));

  const rows = await prisma.$queryRaw<{ email: string }[]>`
    SELECT DISTINCT lower(COALESCE("pdfEmailExtraido", "emailFornecedor")) AS email
    FROM "PncpContratoCache" c
    WHERE "dataPublicacao" > now() - (${days} || ' days')::interval
      AND (NULLIF("emailFornecedor",'') IS NOT NULL OR NULLIF("pdfEmailExtraido",'') IS NOT NULL)
      AND (${tier} = 'TODOS' OR COALESCE("prospeccaoTier",'') = ${tier})
      AND "emailProspeccaoEnviadoEm" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "EmailOptOut" o
         WHERE lower(o.email) = lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor")))
      AND NOT EXISTS (SELECT 1 FROM "EmailValidado" v
         WHERE lower(v.email) = lower(COALESCE(c."pdfEmailExtraido", c."emailFornecedor"))
           AND v."validadoEm" > now() - interval '30 days')
    LIMIT ${limit}`;

  return NextResponse.json({
    tier,
    count: rows.length,
    emails: rows.map(r => r.email).filter(Boolean),
  });
}

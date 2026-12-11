/**
 * POST /api/licitantes/validar-emails
 *
 * Valida emails dos licitantes via Mailthentic (bounce check SMTP real).
 * Marca emails inválidos em EmailOptOut (source="bounce") para não serem
 * usados no envio.
 *
 * Body:
 *   data   — YYYY-MM-DD (padrão: ontem)
 *   tier   — "A" | "B" | "C" | "D" | "todos" (padrão: A)
 *   limit  — máx emails a validar (padrão: 100)
 *
 * Retorna:
 *   { total, validados, validos, invalidos, unknown, marcados, resultados }
 *
 * Requer: MAILTHENTIC_API_KEY no env.
 */
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getYesterdayBrasil } from "@/lib/utils";
import { verifyEmailBatch, type MailthenticResult } from "@/lib/mailthentic";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  if (!process.env.MAILTHENTIC_API_KEY) {
    return NextResponse.json(
      { error: "MAILTHENTIC_API_KEY não configurada. Adicione a API key do Mailthentic nas variáveis de ambiente." },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => ({}));
  const dataStr = body.data ?? getYesterdayBrasil();
  const tier = body.tier ?? "A";
  const limit = Math.max(1, Math.min(200, body.limit ?? 100));

  const dataInicio = new Date(dataStr + "T00:00:00.000Z");
  const dataFim = new Date(dataStr + "T23:59:59.999Z");

  // 1. Busca CNPJs únicos da data (com email)
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: dataInicio, lte: dataFim },
      cnpjFornecedor: { not: null },
      OR: [
        { emailFornecedor: { not: null } },
        { pdfEmailExtraido: { not: null } },
      ],
    },
    select: {
      cnpjFornecedor: true,
      emailFornecedor: true,
      pdfEmailExtraido: true,
    },
    distinct: ["cnpjFornecedor"],
  });

  // Extrai emails únicos (dedup por email normalizado)
  const emailMap = new Map<string, string>(); // email → cnpj
  for (const r of rows) {
    const email = (r.emailFornecedor || r.pdfEmailExtraido || "").toLowerCase().trim();
    if (email && !emailMap.has(email)) {
      emailMap.set(email, r.cnpjFornecedor ?? "");
    }
  }

  // Filtra emails já marcados como opt-out/bounce (não precisa revalidar)
  const existingOptOut = await prisma.emailOptOut.findMany({
    where: { email: { in: Array.from(emailMap.keys()) } },
    select: { email: true },
  });
  const alreadyOut = new Set(existingOptOut.map((o) => o.email.toLowerCase()));

  let emailsToValidate = Array.from(emailMap.keys()).filter((e) => !alreadyOut.has(e));

  // Se tier !== "todos", filtra pelo tier (score sobre histórico completo)
  if (tier !== "todos") {
    const cnpjsToCheck = new Set<string>();
    for (const [email, cnpj] of emailMap) {
      if (emailsToValidate.includes(email) && cnpj) cnpjsToCheck.add(cnpj);
    }

    // Busca histórico completo dos CNPJs
    const historico = await prisma.pncpContratoCache.findMany({
      where: { cnpjFornecedor: { in: Array.from(cnpjsToCheck) } },
      select: { cnpjFornecedor: true, valorGlobal: true, dataPublicacao: true, ufOrgao: true },
    });

    // Agrupa por CNPJ
    const grupos = new Map<string, { totalContratos: number; valorTotal: number; ultimaData: Date | null; ufs: Set<string> }>();
    for (const h of historico) {
      const cnpj = h.cnpjFornecedor;
      if (!cnpj) continue;
      if (!grupos.has(cnpj)) {
        grupos.set(cnpj, { totalContratos: 0, valorTotal: 0, ultimaData: null, ufs: new Set() });
      }
      const g = grupos.get(cnpj)!;
      g.totalContratos++;
      g.valorTotal += h.valorGlobal ?? 0;
      if (h.dataPublicacao && (!g.ultimaData || h.dataPublicacao > g.ultimaData)) g.ultimaData = h.dataPublicacao;
      if (h.ufOrgao) g.ufs.add(h.ufOrgao);
    }

    // Calcula score e filtra pelo tier
    const { calculateScore } = await import("@/lib/lead-scoring/score");
    const cnpjsDoTier = new Set<string>();
    for (const [cnpj, g] of grupos) {
      const result = calculateScore({
        totalContratos: g.totalContratos,
        valorTotal: g.valorTotal,
        ultimoContrato: g.ultimaData?.toISOString() ?? null,
        ufsAtuacao: Array.from(g.ufs),
      });
      if (result.tier === tier) cnpjsDoTier.add(cnpj);
    }

    emailsToValidate = emailsToValidate.filter((email) => {
      const cnpj = emailMap.get(email);
      return cnpj && cnpjsDoTier.has(cnpj);
    });
  }

  // Limita
  emailsToValidate = emailsToValidate.slice(0, limit);

  if (emailsToValidate.length === 0) {
    return NextResponse.json({
      total: 0,
      validados: 0,
      validos: 0,
      invalidos: 0,
      unknown: 0,
      marcados: 0,
      msg: "Nenhum email para validar (todos já verificados ou sem email)",
    });
  }

  // 2. Valida via Mailthentic (batch com concorrência 3)
  const resultados: MailthenticResult[] = [];
  let validos = 0;
  let invalidos = 0;
  let unknown = 0;

  await verifyEmailBatch(emailsToValidate, 3, (done, total, result) => {
    resultados.push(result);
    if (result.status === "valid") validos++;
    else if (result.status === "invalid") invalidos++;
    else unknown++;
  });

  // 3. Marca emails inválidos em EmailOptOut (source="bounce")
  const invalidEmails = resultados
    .filter((r) => r.status === "invalid")
    .map((r) => ({ email: r.email.toLowerCase().trim(), reason: r.reason ?? "invalid" }));

  let marcados = 0;
  if (invalidEmails.length > 0) {
    // Upsert em lote
    for (const { email, reason } of invalidEmails) {
      await prisma.emailOptOut.upsert({
        where: { email },
        create: { email, source: "bounce", reason: `mailthentic: ${reason}` },
        update: { source: "bounce", reason: `mailthentic: ${reason}` },
      });
      marcados++;
    }
  }

  return NextResponse.json({
    total: emailsToValidate.length,
    validados: resultados.length,
    validos,
    invalidos,
    unknown,
    marcados,
    resultados: resultados.map((r) => ({
      email: r.email,
      status: r.status,
      reason: r.reason,
      smtp_code: r.smtp_code,
      confidence: r.confidence,
      is_disposable: r.is_disposable,
      is_role_based: r.is_role_based,
      is_catch_all: r.is_catch_all,
    })),
  });
}

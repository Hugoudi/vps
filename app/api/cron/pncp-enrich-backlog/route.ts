/**
 * GET /api/cron/pncp-enrich-backlog
 *
 * Processa o backlog de contratos que ainda não foram enriquecidos.
 * Fluxo: PDF primeiro (fonte oficial do contrato) → APIs externas só se o PDF não teve email.
 * Roda a cada 30 minutos durante o dia para garantir 100% de cobertura.
 *
 * Protegido por CRON_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { enrichCnpj, extractPncpPdfData, fetchPncpCompraItens } from "@/lib/enrich-cnpj";
import { ATA_EMPENHO_OR } from "@/lib/ata-empenho";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime     = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const agora = new Date();

  // ── Passo 1: Parseia PDFs (fonte primária — documento oficial do contrato) ──
  const inicioPdf     = Date.now();
  const MAX_PDF_MS    = 180_000; // 3 minutos

  const semPdf = await prisma.pncpContratoCache.findMany({
    where: { pdfParsedAt: null, AND: [{ OR: ATA_EMPENHO_OR }] },
    select: { id: true, numeroControlePNCP: true, cnpjFornecedor: true, numeroControlePncpCompra: true },
    take: 60,
  });

  let pdfParsed    = 0;
  let itemsFetched = 0;

  for (const row of semPdf) {
    if (Date.now() - inicioPdf > MAX_PDF_MS) break;

    if (row.numeroControlePNCP) {
      try {
        const pdf = await extractPncpPdfData(row.numeroControlePNCP, row.cnpjFornecedor);
        await prisma.pncpContratoCache.update({
          where: { id: row.id },
          data: {
            pdfTipoDocumento:   pdf.tipoDocumento,
            pdfEmailExtraido:   pdf.email,
            pdfNumeroDocumento: pdf.numeroDocumento,
            pdfVigenciaInicio:  pdf.vigenciaInicio,
            pdfVigenciaFim:     pdf.vigenciaFim,
            pdfParsedAt:        agora,
            // Grava email do PDF em emailFornecedor se ainda estiver vazio
            ...(pdf.email ? { emailFornecedor: pdf.email } : {}),
          },
        });
        if (pdf.email || pdf.tipoDocumento) pdfParsed++;
      } catch {
        await prisma.pncpContratoCache.update({
          where: { id: row.id },
          data:  { pdfParsedAt: agora },
        }).catch(() => {});
      }
    }

    if (row.numeroControlePncpCompra) {
      try {
        const itens = await fetchPncpCompraItens(row.numeroControlePncpCompra);
        if (itens && itens.length > 0) {
          await prisma.pncpContratoCache.update({
            where: { id: row.id },
            data:  { itensCompra: itens, totalItensCompra: itens.length, itensFetchedAt: agora },
          });
          itemsFetched++;
        }
      } catch { /* silencia */ }
    }
  }

  // ── Passo 2: APIs externas para CNPJs que ainda não têm email após PDF ──
  const inicioEnrich  = Date.now();
  const MAX_ENRICH_MS = 120_000; // 2 minutos
  const umaHoraAtras  = new Date(Date.now() - 60 * 60 * 1000);

  const semEmail = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor:   { not: null },
      emailFornecedor:  null,
      pdfEmailExtraido: null,
      AND: [{ OR: ATA_EMPENHO_OR }], // só docs de ata/empenho (foco da plataforma)
      OR: [
        { enrichedAt: null },
        { enrichedAt: { lt: umaHoraAtras } },
      ],
    },
    select:   { cnpjFornecedor: true },
    distinct: ["cnpjFornecedor"],
    orderBy:  { enrichedAt: { sort: "asc", nulls: "first" } },
    take:     40,
  });

  let enrichidos     = 0;
  let enrichComEmail = 0;

  for (const row of semEmail) {
    if (Date.now() - inicioEnrich > MAX_ENRICH_MS) break;
    const cnpj  = row.cnpjFornecedor!;
    const dados = await enrichCnpj(cnpj);

    const updateData: any = { enrichedAt: agora };
    if (dados?.email)         updateData.emailFornecedor         = dados.email;
    if (dados?.telefone)      updateData.telefoneFornecedor      = dados.telefone;
    if (dados?.nomeFantasia)  updateData.nomeFantasiaFornecedor  = dados.nomeFantasia;
    if (dados?.porte)         updateData.porteFornecedor         = dados.porte;
    if (dados?.cnae)          updateData.cnaeFornecedor          = dados.cnae;
    if (dados?.cnaeDescricao) updateData.cnaeDescricaoFornecedor = dados.cnaeDescricao;

    await prisma.pncpContratoCache.updateMany({
      where: dados?.email
        ? { cnpjFornecedor: cnpj }
        : { cnpjFornecedor: cnpj, emailFornecedor: null },
      data: updateData,
    });

    enrichidos++;
    if (dados?.email) enrichComEmail++;
  }

  // ── Estatísticas ─────────────────────────────────────────────────────────
  const pendentesPdf    = await prisma.pncpContratoCache.count({ where: { pdfParsedAt: null, AND: [{ OR: ATA_EMPENHO_OR }] } });
  const pendentesSemEmail = await prisma.pncpContratoCache.count({
    where: { cnpjFornecedor: { not: null }, emailFornecedor: null, pdfEmailExtraido: null, AND: [{ OR: ATA_EMPENHO_OR }] },
  });

  return NextResponse.json({
    ok:        true,
    timestamp: agora.toISOString(),
    pdf:       { parsed: pdfParsed, itemsFetched, pendentes: pendentesPdf },
    enrich:    { processed: enrichidos, comEmail: enrichComEmail, pendentesSemEmail },
  });
}

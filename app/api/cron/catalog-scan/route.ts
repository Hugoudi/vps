/**
 * app/api/cron/catalog-scan/route.ts
 *
 * Cron de indexação contínua do catálogo central.
 * Roda a cada hora, coleta de um subconjunto de fontes por rodada (round-robin).
 * Escreve no LicitacaoCatalog (global, não por organização).
 *
 * Agenda: a cada hora (0 * * * *)
 * Vercel: maxDuration 300s
 */

import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { getScraper } from "@/lib/scrapers";
import { ingestCatalogBatch, updateExpiredStatus, type CatalogItem } from "@/lib/catalog";
import { ingestPncpToCatalog, ingestPncpByUf } from "@/lib/catalog-pncp";
import { ingestAtasByUf } from "@/lib/catalog-atas";
import { ingestEmpenhosByUf } from "@/lib/catalog-empenhos";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const prisma = new PrismaClient();

// Keywords vazias = coleta tudo (modo catalogação)
const EMPTY_KEYWORDS = [{ keyword: "", uf: null as string | null }];

interface FonteConfig {
  plataforma: string;
  baseUrl: string;
  nome: string;
  uf?: string;
  municipio?: string;
}

// Fontes que o cron de catalogação vai processar
// Round-robin: a cada execução processa um subconjunto para não estourar o tempo
const FONTES_CATALOGO: FonteConfig[] = [
  // Nacionais / agregadores
  { plataforma: "BLL", baseUrl: "https://bllcompras.com/Process/ProcessSearchPublic?param1=0", nome: "BLL Compras" },
  { plataforma: "LICITACOES_E", baseUrl: "https://www.licitacoes-e.com.br", nome: "Licitações-e (BB)" },
  { plataforma: "PORTAL_COMPRAS", baseUrl: "https://www.portaldecompraspublicas.com.br", nome: "Portal de Compras Públicas" },
  { plataforma: "LICITANET", baseUrl: "https://www.licitanet.com.br", nome: "Licitanet" },
  { plataforma: "BBMNET", baseUrl: "https://bbmnet.com.br", nome: "BBMNET" },
  { plataforma: "PORTAL_CAIXA", baseUrl: "https://www.caixa.gov.br/site/Paginas/downloads.aspx?category_id=227", nome: "Portal Caixa" },

  // Estaduais
  { plataforma: "TCE_SP", baseUrl: "https://www.negociospublicos.com.br", nome: "TCE-SP e-Negócios", uf: "SP" },
  { plataforma: "BEC_SP", baseUrl: "https://www.bec.sp.gov.br/BECSP/Home/Home.aspx", nome: "BEC-SP", uf: "SP" },
  { plataforma: "TCE_MG", baseUrl: "https://compras.mg.gov.br", nome: "Compras MG", uf: "MG" },
  { plataforma: "TCE_BA", baseUrl: "https://www.tce.ba.gov.br/servicos/licitacoes", nome: "TCE-BA", uf: "BA" },
  { plataforma: "TCE_GO", baseUrl: "https://portal.tce.go.gov.br/licitacoes/licitacoes", nome: "TCE-GO", uf: "GO" },
  { plataforma: "COMPRASNET_BA", baseUrl: "https://www.comprasnet.ba.gov.br", nome: "Comprasnet BA", uf: "BA" },
  { plataforma: "COMPRAS_RS", baseUrl: "https://www.compras.rs.gov.br/editais/pesquisar", nome: "Compras RS", uf: "RS" },
  { plataforma: "COMPRAS_ES", baseUrl: "https://www.compras.es.gov.br", nome: "Compras ES", uf: "ES" },
  { plataforma: "COMPRAS_GO", baseUrl: "https://www.compras.go.gov.br", nome: "Compras GO", uf: "GO" },
  { plataforma: "SIGA_RJ", baseUrl: "https://www.compras.rj.gov.br", nome: "SIGA-RJ", uf: "RJ" },

  // Federal
  { plataforma: "DOU", baseUrl: "https://www.in.gov.br/consulta/-/busca_avancada", nome: "Diário Oficial da União" },
];

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const t0 = Date.now();
  const workerUrl = process.env.SCRAPER_WORKER_URL;
  const stats = {
    fontesProcessadas: 0,
    itensColetados: 0,
    criados: 0,
    atualizados: 0,
    erros: 0,
    duracaoMs: 0,
    detalhes: [] as Array<{ fonte: string; itens: number; erro?: string; duracaoMs: number }>,
  };

  try {
    // 1. Atualiza status de licitações expiradas
    const expired = await updateExpiredStatus();
    console.log(`[catalog-scan] ${expired} licitações marcadas como ENCERRADA`);

    // 2. Round-robin: processa um subconjunto de fontes por rodada (para caber em 300s)
    // O cursor é persistido em AppSettings — derivar o batch da hora do relógio
    // fazia a agenda diária cair sempre no mesmo batch (03:30 → sempre batch 3,
    // só COMPRAS_RS/ES/GO + SIGA_RJ e 5 das 27 UFs rodavam).
    const cursorRow = await prisma.appSettings.findFirst({
      where: { key: "catalog_scan_cursor", organizationId: null },
      select: { value: true },
    });
    const cursor = parseInt(cursorRow?.value ?? "0", 10) || 0;
    const totalBatches = 5; // 5 batches — cursor avança a cada execução
    const batch = cursor % totalBatches;
    const fontesPorBatch = Math.ceil(FONTES_CATALOGO.length / totalBatches);
    const fontesRound = FONTES_CATALOGO.slice(batch * fontesPorBatch, (batch + 1) * fontesPorBatch);

    console.log(`[catalog-scan] Batch ${batch}/${totalBatches} (cursor ${cursor}) — processando ${fontesRound.length} fontes`);

    // 3. Processa cada fonte
    for (const fonte of fontesRound) {
      const fonteT0 = Date.now();
      const scraper = getScraper(fonte.plataforma);

      if (!scraper) {
        stats.detalhes.push({
          fonte: fonte.plataforma,
          itens: 0,
          erro: "Scraper não encontrado",
          duracaoMs: Date.now() - fonteT0,
        });
        continue;
      }

      try {
        // Cria um portal "virtual" para o scraper
        const portal = {
          id: `catalog-${fonte.plataforma}`,
          plataforma: fonte.plataforma,
          nome: fonte.nome,
          baseUrl: fonte.baseUrl,
          municipio: fonte.municipio ?? null,
          uf: fonte.uf ?? null,
        };

        // Executa scraper com keywords vazias (coleta tudo)
        const result = await scraper.scrape(portal as any, EMPTY_KEYWORDS as any, workerUrl);

        if (!result.success || result.licitacoes.length === 0) {
          stats.detalhes.push({
            fonte: fonte.plataforma,
            itens: 0,
            erro: result.error || "Nenhum item coletado",
            duracaoMs: Date.now() - fonteT0,
          });
          continue;
        }

        // Converte LicitacaoScrapada → CatalogItem
        const catalogItems: CatalogItem[] = result.licitacoes.map((lic) => ({
          externalId: lic.portalExternalId,
          fonte: fonte.plataforma,
          fonteUrl: fonte.baseUrl,
          orgaoNome: lic.orgaoNome,
          uf: fonte.uf ?? lic.tags?.find((t) => t.length === 2) ?? undefined,
          objeto: lic.objeto,
          modalidade: lic.modalidade,
          valorEstimado: lic.valorEstimado,
          dataPublicacao: lic.dataPublicacao,
          dataEncerramentoProposta: lic.dataEncerramentoProposta,
          urlEdital: lic.urlEdital,
          urlPortal: lic.urlPortal ?? fonte.baseUrl,
          itens: lic.itens,
          tags: lic.tags,
          situacao: "ABERTA",
        }));

        // Ingesta no catálogo
        const ingestResult = await ingestCatalogBatch(catalogItems);

        stats.fontesProcessadas++;
        stats.itensColetados += catalogItems.length;
        stats.criados += ingestResult.created;
        stats.atualizados += ingestResult.updated;
        stats.erros += ingestResult.errors;

        stats.detalhes.push({
          fonte: fonte.plataforma,
          itens: catalogItems.length,
          duracaoMs: Date.now() - fonteT0,
        });

        console.log(`[catalog-scan] ${fonte.plataforma}: ${catalogItems.length} itens (${ingestResult.created} novos, ${ingestResult.updated} atualizados)`);
      } catch (err: any) {
        stats.detalhes.push({
          fonte: fonte.plataforma,
          itens: 0,
          erro: err.message,
          duracaoMs: Date.now() - fonteT0,
        });
        console.error(`[catalog-scan] ${fonte.plataforma} erro:`, err.message);
      }

      // Pausa entre fontes para não sobrecarregar
      await new Promise((r) => setTimeout(r, 1000));
    }

    // ─── PNCP: maior fonte do Brasil (federais + estaduais + municipais) ───
    // Round-robin entre 27 UFs — 5 UFs por rodada, cobre tudo em 6 horas
    try {
      const pncpT0 = Date.now();
      console.log("[catalog-scan] Iniciando PNCP (round-robin por UF)...");
      const pncpResult = await ingestPncpByUf(5, cursor); // 5 UFs por rodada, cursor persiste
      stats.fontesProcessadas++;
      stats.itensColetados += pncpResult.coletados;
      stats.criados += pncpResult.criados;
      stats.atualizados += pncpResult.atualizados;
      stats.erros += pncpResult.erros;
      stats.detalhes.push({
        fonte: `PNCP (${pncpResult.ufsProcessadas.join(',')})`,
        itens: pncpResult.coletados,
        duracaoMs: Date.now() - pncpT0,
      });
      console.log(`[catalog-scan] PNCP: ${pncpResult.coletados} itens de UFs ${pncpResult.ufsProcessadas.join(',')} (${pncpResult.criados} novos)`);
    } catch (err: any) {
      stats.detalhes.push({ fonte: "PNCP", itens: 0, erro: err.message, duracaoMs: 0 });
      console.error("[catalog-scan] PNCP erro:", err.message);
    }


    // ─── Atas de Registro de Preços (PNCP) ───
    // Round-robin por UF — cobre todas as ARPs do Brasil
    try {
      const atasT0 = Date.now();
      console.log("[catalog-scan] Iniciando Atas PNCP...");
      const atasResult = await ingestAtasByUf(20, cursor % 6, 30);
      stats.fontesProcessadas++;
      stats.itensColetados += atasResult.coletados;
      stats.criados += atasResult.criados;
      stats.atualizados += atasResult.atualizados;
      stats.erros += atasResult.erros;
      stats.detalhes.push({
        fonte: `PNCP_ATAS (${atasResult.ufsProcessadas.join(',')})`,
        itens: atasResult.coletados,
        duracaoMs: Date.now() - atasT0,
      });
      console.log(`[catalog-scan] Atas: ${atasResult.coletados} itens de UFs ${atasResult.ufsProcessadas.join(',')} (${atasResult.criados} novos)`);
    } catch (err: any) {
      stats.detalhes.push({ fonte: "PNCP_ATAS", itens: 0, erro: err.message, duracaoMs: 0 });
      console.error("[catalog-scan] Atas erro:", err.message);
    }

    // ─── Empenhos/Contratos (PNCP) ───
    // Round-robin por UF — cobre todos os empenhos do Brasil
    try {
      const empT0 = Date.now();
      console.log("[catalog-scan] Iniciando Empenhos PNCP...");
      const empResult = await ingestEmpenhosByUf(20, cursor % 6, 30);
      stats.fontesProcessadas++;
      stats.itensColetados += empResult.coletados;
      stats.criados += empResult.criados;
      stats.atualizados += empResult.atualizados;
      stats.erros += empResult.erros;
      stats.detalhes.push({
        fonte: `PNCP_EMPENHOS (${empResult.ufsProcessadas.join(',')})`,
        itens: empResult.coletados,
        duracaoMs: Date.now() - empT0,
      });
      console.log(`[catalog-scan] Empenhos: ${empResult.coletados} itens de UFs ${empResult.ufsProcessadas.join(',')} (${empResult.criados} novos)`);
    } catch (err: any) {
      stats.detalhes.push({ fonte: "PNCP_EMPENHOS", itens: 0, erro: err.message, duracaoMs: 0 });
      console.error("[catalog-scan] Empenhos erro:", err.message);
    }

    // Avança o cursor só no sucesso — uma rodada quebrada retenta o mesmo batch
    const existing = await prisma.appSettings.findFirst({
      where: { key: "catalog_scan_cursor", organizationId: null },
      select: { id: true },
    });
    if (existing) {
      await prisma.appSettings.update({ where: { id: existing.id }, data: { value: String(cursor + 1) } });
    } else {
      await prisma.appSettings.create({ data: { key: "catalog_scan_cursor", value: String(cursor + 1), organizationId: null } });
    }

    stats.duracaoMs = Date.now() - t0;
    console.log(`[catalog-scan] Concluído em ${stats.duracaoMs}ms — ${stats.criados} novos, ${stats.atualizados} atualizados`);

    return NextResponse.json({ ok: true, stats });
  } catch (err: any) {
    stats.duracaoMs = Date.now() - t0;
    console.error("[catalog-scan] Erro fatal:", err);
    return NextResponse.json({ ok: false, error: err.message, stats }, { status: 500 });
  } finally {
    await prisma.$disconnect();
  }
}

export async function POST(req: NextRequest) { return GET(req); }

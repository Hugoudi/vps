/**
 * POST /api/portais-scan
 * Scan manual de portais para a organização do usuário autenticado.
 * Mesma lógica do cron /api/cron/portais-scan, mas restrito à org do usuário.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getScraper } from "@/lib/scrapers";
import type { ScraperKeyword, ScraperPortal } from "@/lib/scrapers";
import { logger } from "@/lib/logger";
import { acquireSlot, releaseSlot } from "@/lib/concurrency";

export const runtime = "nodejs";
export const maxDuration = 55;   // 55s para dar tempo de varrer mais portais

const PORTAIS_SCAN_KEY = "portais-scan"
const PORTAIS_SCAN_MAX = 15  // máx 15 scans simultâneos — portais bloqueiam IPs com flood

export async function POST(req: NextRequest) {
  let slotOk = false
  try {
    const slot = await acquireSlot(PORTAIS_SCAN_KEY, PORTAIS_SCAN_MAX)
    if (!slot.ok) {
      return NextResponse.json(
        { error: `Muitos scans em andamento (${slot.current}/${slot.max}). Tente em instantes.` },
        { status: 429 },
      )
    }
    slotOk = true
    return await handlePost(req)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    logger.error({ err: e }, "[portais-scan] erro não tratado")
    return NextResponse.json({ error: msg }, { status: 500 })
  } finally {
    if (slotOk) await releaseSlot(PORTAIS_SCAN_KEY)
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timeout (${ms}ms)`)), ms)
    ),
  ]);
}

async function handlePost(req: NextRequest) {
  // Timeout geral de 45 segundos para evitar Vercel timeout
  const timeoutPromise = new Promise<NextResponse>((_, reject) => {
    setTimeout(() => reject(new Error("Scan timeout - tente novamente")), 45_000);
  });
  
  const scanPromise = (async () => {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 });
  }

  const workerUrl = process.env.SCRAPER_WORKER_URL ?? null;

  // Keywords ativas da organização
  const kwRows = await prisma.pncpKeyword.findMany({
    where: { organizationId: user.organizationId, isActive: true },
    select: { keyword: true, uf: true, valorMaximo: true },
  });

  // Se body contiver { all: true }, ignora keywords e busca tudo
  let forceAll = false;
  try {
    const body = await req.json();
    forceAll = body?.all === true;
  } catch {
    // body vazio ou não-JSON — ignora
  }

  const keywords: ScraperKeyword[] = forceAll
    ? [{ keyword: "", uf: null, valorMaximo: undefined }]
    : kwRows.length
      ? kwRows.map((k) => ({
          keyword:     k.keyword,
          uf:          k.uf,
          valorMaximo: k.valorMaximo ?? undefined,
        }))
      : [{ keyword: "", uf: null, valorMaximo: undefined }];

  // Portais ativos com scrapers suportados
  const portais = await prisma.portalScraperConfig.findMany({
    where: { 
      isActive: true,
      plataforma: { not: "LICITANET" } // Remove Licitanet que causa timeout
    },
    take: 30, // Processa até 30 portais por request (inclui DOU, Comprasnet BA, etc.)
  });

  interface PortalJobResult {
    portais: number;
    licitacoes: number;
    inserted: number;
    skipped: number;
    errors: string[];
  }

  // Processa portais em paralelo com timeout individual (25s cada)
  const portalJobs = portais.map(async (portal): Promise<PortalJobResult> => {
    const scraper = getScraper(portal.plataforma);
    if (!scraper) {
      return { portais: 0, licitacoes: 0, inserted: 0, skipped: 1, errors: [] };
    }

    const jobResult: PortalJobResult = {
      portais: 1,
      licitacoes: 0,
      inserted: 0,
      skipped: 0,
      errors: [],
    };

    const scraperPortal: ScraperPortal = {
      id:         portal.id,
      plataforma: portal.plataforma,
      nome:       portal.nome,
      baseUrl:    portal.baseUrl,
      municipio:  portal.municipio,
      uf:         portal.uf,
    };

    try {
      const result = await withTimeout(
        scraper.scrape(scraperPortal, keywords, workerUrl ?? undefined),
        20_000,
        portal.nome
      );
      jobResult.licitacoes = result.licitacoes.length;

      for (const lic of result.licitacoes) {
        try {
          await prisma.portalAlerta.create({
            data: {
              organizationId:           user.organizationId!,
              portalId:                 portal.id,
              portalExternalId:         lic.portalExternalId,
              keyword:                  lic.matchedKeyword,
              orgaoNome:                lic.orgaoNome,
              objeto:                   lic.objeto,
              modalidade:               lic.modalidade,
              valorEstimado:            lic.valorEstimado,
              dataPublicacao:           lic.dataPublicacao ? new Date(lic.dataPublicacao) : null,
              dataEncerramentoProposta: lic.dataEncerramentoProposta ? new Date(lic.dataEncerramentoProposta) : null,
              urlEdital:                lic.urlEdital,
              urlPortal:                lic.urlPortal,
              score:                    lic.score,
              tags:                     lic.tags,
              itens:                    lic.itens ?? undefined,
            },
          });
          jobResult.inserted++;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (!msg.includes("Unique constraint")) {
            logger.warn({ err: e }, "[portais-scan-manual] erro ao criar alerta");
          }
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      jobResult.errors.push(`${portal.nome}: ${msg.slice(0, 120)}`);
      logger.warn({ err: e, portal: portal.nome }, "[portais-scan-manual] erro no scraper");
    }

    return jobResult;
  });

  const results = await Promise.allSettled(portalJobs);
  const stats = results.reduce(
    (acc, r) => {
      if (r.status === "fulfilled") {
        acc.portais += r.value.portais;
        acc.licitacoes += r.value.licitacoes;
        acc.inserted += r.value.inserted;
        acc.skipped += r.value.skipped;
        acc.errors.push(...r.value.errors);
      }
      return acc;
    },
    { portais: 0, licitacoes: 0, inserted: 0, skipped: 0, errors: [] as string[] }
  );

  logger.info({ orgId: user.organizationId, ...stats }, "[portais-scan-manual] concluído");

  return NextResponse.json({ ok: true, ...stats });
  })();
  
  return await Promise.race([scanPromise, timeoutPromise]);
}

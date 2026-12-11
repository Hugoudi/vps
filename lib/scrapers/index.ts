/**
 * lib/scrapers/index.ts
 *
 * Registry central de scrapers.
 * Exporta a função `getScraper(plataforma)` para obter o scraper correto.
 */

import { BllScraper } from "./bll";
import { LicitanetScraper } from "./licitanet";
import { BethaScraper } from "./betha";
import { LicitarDigitalScraper } from "./licitar-digital";
import { ComprasNetScraper } from "./comprasnet";
import { TceSPScraper } from "./tce-sp";
import { TceMGScraper } from "./tce-mg";
import { TceBAScraper } from "./tce-ba";
import { TceGOScraper } from "./tce-go";
import { TceRJScraper } from "./tce-rj";
import { TcePRScraper } from "./tce-pr";
import { TceSCScraper } from "./tce-sc";
import { TceRSScraper } from "./tce-rs";
import { TcePEScraper } from "./tce-pe";
import { LicitacoesEScraper } from "./licitacoes-e";
import { GenericPortalScraper } from "./generic";
import { DouScraper } from "./dou";
import { ComprasnetBAScraper } from "./comprasnet-ba";
import { TransparenciaMunicipalScraper } from "./transparencia-municipal";
import { BecSpScraper } from "./bec-sp";
import { ComprasRsScraper } from "./compras-rs";
import { BbmnetScraper } from "./bbmnet";
import { ComprasEsScraper } from "./compras-es";
import { ComprasGoScraper } from "./compras-go";
import { PortalCaixaScraper } from "./portal-caixa";
import { SigaRjScraper } from "./siga-rj";
import { TransparenciaPortaisScraper } from "./transparencia-portais";
import { PortalTransparenciaScraper } from "./portal-transparencia";
import { BncScraper } from "./bnc";
import { HttpPortalScraper } from "./http-portal";
import { PortalComprasScraper } from "./portal-compras";

import type { IPortalScraper } from "./types";

export * from "./types";

// Scrapers operacionais
// COMPRASNET/ComprasGov: coberto pelo PNCP (lib/pncp.ts) — não precisa scraper separado
const SCRAPERS: Record<string, IPortalScraper> = {
  BLL: new BllScraper(),              // ✅ HTML server-rendered, funciona sem worker
  LICITANET: new LicitanetScraper(),  // ⚠️  precisa de SCRAPER_WORKER_URL para funcionar
  LICITAR_DIGITAL: new LicitarDigitalScraper(), // ⚠️  tenta API REST, pode funcionar sem worker
  LICITACOES_E: new LicitacoesEScraper(),       // ⚠️  tenta API REST
  BETHA: new BethaScraper(),          // ⚠️  precisa de SCRAPER_WORKER_URL
  TCE_SP: new TceSPScraper(),
  TCE_MG: new TceMGScraper(),
  TCE_BA: new TceBAScraper(),
  TCE_GO: new TceGOScraper(),
  TCE_RJ: new TceRJScraper(),
  TCE_PR: new TcePRScraper(),
  TCE_SC: new TceSCScraper(),
  TCE_RS: new TceRSScraper(),
  TCE_PE: new TcePEScraper(),
  // ─── Novos scrapers (cobertura não-PNCP, equivalente ao ALERTA do Licitante Prime) ───
  DOU: new DouScraper(),                          // ✅ Diário Oficial da União (in.gov.br)
  COMPRASNET_BA: new ComprasnetBAScraper(),       // ✅ Comprasnet Bahia (comprasnet3.ba.gov.br)
  TRANSPARENCIA_MUN: new TransparenciaMunicipalScraper(), // ✅ Portais de transparência municipais
  // ─── Portais estaduais e plataformas nacionais ───
  BEC_SP: new BecSpScraper(),                     // ✅ Bolsa Eletrônica de Compras SP
  COMPRAS_RS: new ComprasRsScraper(),             // ✅ Compras Eletrônicas RS
  BBMNET: new BbmnetScraper(),                    // ✅ BBMNET (plataforma de licitações)
  COMPRAS_ES: new ComprasEsScraper(),             // ✅ Portal de Compras ES
  COMPRAS_GO: new ComprasGoScraper(),             // ✅ Portal de Compras GO
  PORTAL_CAIXA: new PortalCaixaScraper(),         // ✅ Portal de Licitações da Caixa
  SIGA_RJ: new SigaRjScraper(),                   // ✅ SIGA-RJ (Governo do RJ)
  TRANSPARENCIA_PORTAIS: new TransparenciaPortaisScraper(), // ✅ Genérico para portais de transparência
  PORTAL_TRANSPARENCIA: new PortalTransparenciaScraper(),   // ✅ Portal da Transparência (API)
  // ─── Plataformas do Licitante Prime (cobertura competitiva) ───
  BNC: new BncScraper(),                            // ? Bolsa Nacional de Compras (HTML, 100+ lic)
  PORTAL_COMPRAS: new PortalComprasScraper(),       // Portal de Compras Publicas (SSR, nacional)
  COMPRAS_MG: new HttpPortalScraper("COMPRAS_MG"),  // ✅ Compras MG (HTTP/HTML)
  PROCERGS: new HttpPortalScraper("PROCERGS"),      // ✅ PROCERGS (HTTP/HTML)
  FIORILLI: new HttpPortalScraper("FIORILLI"),      // ✅ Fiorilli (HTTP/HTML)
  LICITA_MAIS_BRASIL: new HttpPortalScraper("LICITA_MAIS_BRASIL"), // ⚠️ SPA - precisa worker
};

export function getScraper(plataforma: string): IPortalScraper | null {
  return SCRAPERS[plataforma] ?? null;
}

export {
  BllScraper, LicitanetScraper, BethaScraper, LicitarDigitalScraper,
  ComprasNetScraper, TceSPScraper, TceMGScraper, TceBAScraper, TceGOScraper,
  TceRJScraper, TcePRScraper, TceSCScraper, TceRSScraper, TcePEScraper,
  LicitacoesEScraper, GenericPortalScraper,
  DouScraper, ComprasnetBAScraper, TransparenciaMunicipalScraper,
  BecSpScraper, ComprasRsScraper, BbmnetScraper, ComprasEsScraper,
  ComprasGoScraper, PortalCaixaScraper, SigaRjScraper, TransparenciaPortaisScraper,
  PortalTransparenciaScraper,
  BncScraper, HttpPortalScraper,
  PortalComprasScraper,
};

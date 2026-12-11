/**
 * Teste completo de todos os scrapers do registry.
 * Testa cada scraper contra o portal real e conta quantas licitacoes encontra.
 */
import { getScraper } from "../lib/scrapers";
import type { ScraperPortal, ScraperKeyword } from "../lib/scrapers/types";

// Lista de plataformas para testar (do registry + seed)
const TESTES: Array<{ plataforma: string; nome: string; baseUrl: string }> = [
  { plataforma: "BLL", nome: "BLL Compras", baseUrl: "https://bllcompras.com" },
  { plataforma: "LICITANET", nome: "Licitanet", baseUrl: "https://www.licitanet.com.br" },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital", baseUrl: "https://www.licitardigital.com.br" },
  { plataforma: "LICITACOES_E", nome: "Licitações-e BB", baseUrl: "https://licitacoes-e.serpro.gov.br" },
  { plataforma: "BETHA", nome: "Betha", baseUrl: "https://blumenau.e-gov.betha.com.br" },
  { plataforma: "TCE_SP", nome: "TCE-SP", baseUrl: "https://www.negociospublicos.com.br" },
  { plataforma: "TCE_MG", nome: "TCE-MG", baseUrl: "https://licitacao.tce.mg.gov.br" },
  { plataforma: "TCE_BA", nome: "TCE-BA", baseUrl: "https://licon.tce.ba.gov.br" },
  { plataforma: "TCE_GO", nome: "TCE-GO", baseUrl: "https://licitacoes.tce.go.gov.br" },
  { plataforma: "TCE_RJ", nome: "TCE-RJ", baseUrl: "https://www.tce.rj.gov.br" },
  { plataforma: "TCE_PR", nome: "TCE-PR", baseUrl: "https://pncp.tce.pr.gov.br" },
  { plataforma: "TCE_SC", nome: "TCE-SC", baseUrl: "https://www.tce.sc.gov.br" },
  { plataforma: "TCE_RS", nome: "TCE-RS", baseUrl: "https://portal.tce.rs.gov.br" },
  { plataforma: "TCE_PE", nome: "TCE-PE", baseUrl: "https://www.tce.pe.gov.br" },
  { plataforma: "DOU", nome: "Diário Oficial da União", baseUrl: "https://www.in.gov.br" },
  { plataforma: "COMPRASNET_BA", nome: "Comprasnet Bahia", baseUrl: "https://comprasnet3.ba.gov.br" },
  { plataforma: "TRANSPARENCIA_MUN", nome: "Transparência Municipal", baseUrl: "https://www.transparencia.municipal.gov.br" },
  { plataforma: "BEC_SP", nome: "BEC-SP", baseUrl: "https://www.bec.sp.gov.br" },
  { plataforma: "COMPRAS_RS", nome: "Compras RS", baseUrl: "https://compras.rs.gov.br" },
  { plataforma: "BBMNET", nome: "BBMNET", baseUrl: "https://www.novobbmnet.com.br" },
  { plataforma: "COMPRAS_ES", nome: "Compras ES", baseUrl: "https://www.compras.es.gov.br" },
  { plataforma: "COMPRAS_GO", nome: "Compras GO", baseUrl: "https://www.compras.go.gov.br" },
  { plataforma: "PORTAL_CAIXA", nome: "Portal Caixa", baseUrl: "https://www.portal.caixa.gov.br" },
  { plataforma: "SIGA_RJ", nome: "SIGA-RJ", baseUrl: "https://www.siga.rj.gov.br" },
  { plataforma: "TRANSPARENCIA_PORTAIS", nome: "Transparência Portais", baseUrl: "https://www.portaldatransparencia.gov.br" },
  { plataforma: "PORTAL_TRANSPARENCIA", nome: "Portal da Transparência", baseUrl: "https://api.portaldatransparencia.gov.br" },
  // Novos (Licitante Prime)
  { plataforma: "BNC", nome: "BNC – Bolsa Nacional", baseUrl: "https://bnccompras.com" },
  { plataforma: "COMPRAS_MG", nome: "Compras MG", baseUrl: "https://www.compras.mg.gov.br" },
  { plataforma: "PROCERGS", nome: "PROCERGS", baseUrl: "https://www.procergs.rs.gov.br" },
  { plataforma: "FIORILLI", nome: "Fiorilli", baseUrl: "https://www.fiorilli.com.br" },
  { plataforma: "LICITA_MAIS_BRASIL", nome: "Licita+Brasil", baseUrl: "https://licitamaisbrasil.com.br" },
];

const KEYWORDS: ScraperKeyword[] = [{ keyword: "", uf: null, valorMaximo: null }];

async function main() {
  console.log(`=== TESTE COMPLETO DE ${TESTES.length} SCRAPERS ===\n`);
  const results: Array<{ plataforma: string; ok: boolean; count: number; error?: string; ms: number }> = [];
  let totalLicitacoes = 0;
  let okCount = 0;
  let comResultados = 0;

  for (const t of TESTES) {
    process.stdout.write(`${t.plataforma.padEnd(25)} `);
    const scraper = getScraper(t.plataforma);
    if (!scraper) {
      console.log("SEM SCRAPER");
      results.push({ plataforma: t.plataforma, ok: false, count: 0, error: "sem scraper", ms: 0 });
      continue;
    }
    const portal: ScraperPortal = {
      id: `test-${t.plataforma}`,
      plataforma: t.plataforma,
      nome: t.nome,
      baseUrl: t.baseUrl,
    };
    try {
      const result = await Promise.race([
        scraper.scrape(portal, KEYWORDS),
        new Promise<any>((_, reject) => setTimeout(() => reject(new Error("Timeout 25s")), 25_000)),
      ]);
      const ok = result.success;
      const count = result.licitacoes?.length ?? 0;
      const err = result.error;
      console.log(`${ok ? "OK" : "FALHOU"} ${count.toString().padStart(4)} lic ${err ? "| " + err.substring(0, 60) : ""} (${result.durationMs}ms)`);
      results.push({ plataforma: t.plataforma, ok, count, error: err, ms: result.durationMs });
      if (ok) okCount++;
      if (count > 0) { comResultados++; totalLicitacoes += count; }
      if (count > 0 && result.licitacoes[0]) {
        const l = result.licitacoes[0];
        console.log(`  -> ${l.orgaoNome?.substring(0, 40)} | ${l.objeto?.substring(0, 60)}...`);
      }
    } catch (err: any) {
      console.log(`ERRO  ${err.message.substring(0, 70)}`);
      results.push({ plataforma: t.plataforma, ok: false, count: 0, error: err.message, ms: 0 });
    }
  }

  console.log(`\n=== RESUMO ===`);
  console.log(`${okCount}/${TESTES.length} scrapers executaram sem erro`);
  console.log(`${comResultados}/${TESTES.length} encontraram licitacoes`);
  console.log(`Total: ${totalLicitacoes} licitacoes coletadas`);
  console.log(`\n=== DETALHES ===`);
  for (const r of results) {
    const status = r.ok ? (r.count > 0 ? "[OK]" : "[VAZIO]") : "[ERRO]";
    console.log(`  ${status} ${r.plataforma.padEnd(25)} ${r.count.toString().padStart(4)} lic ${r.error ? "| " + r.error.substring(0, 50) : ""}`);
  }
}

main().catch(console.error);

// Benchmark do fetchPncpOpenProposals — mede onde o tempo vai.
// Uso: node scripts/tmp-benchmark-pncp.cjs [UF] [maxPages]
// Ex: node scripts/tmp-benchmark-pncp.cjs SC 7
//     node scripts/tmp-benchmark-pncp.cjs "" 7   (nacional)

require("dotenv").config({ path: ".env.local" });

const ufArg = process.argv[2] || "";
const maxPages = parseInt(process.argv[3] || "7", 10);
// "NONE" ou vazio = sem UF (nacional)
const uf = (ufArg.trim().toUpperCase() === "NONE" || ufArg.trim() === "") ? undefined : ufArg.trim().toUpperCase();

const BASE_URL = "https://pncp.gov.br/api/consulta/v1";
const diasFuturos = 90;
const dataFim = new Date(Date.now() + diasFuturos * 24 * 60 * 60 * 1000)
  .toISOString()
  .slice(0, 10)
  .replace(/-/g, "");
const ufParam = uf ? `&uf=${encodeURIComponent(uf)}` : "";
const baseUrl = `${BASE_URL}/contratacoes/proposta?dataFinal=${dataFim}${ufParam}&tamanhoPagina=50`;

console.log(`\n=== BENCHMARK PNCP ===`);
console.log(`UF: ${uf || "TODAS"} | maxPages: ${maxPages} | dataFim: ${dataFim}`);
console.log(`URL base: ${baseUrl}\n`);

const headers = {
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
};

async function timedFetch(url, timeoutMs = 30000) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const elapsed = Date.now() - t0;
    if (!res.ok) {
      return { ok: false, status: res.status, elapsed, data: null, totalPaginas: 0 };
    }
    const json = await res.json().catch(() => null);
    return {
      ok: true,
      status: 200,
      elapsed,
      data: json?.data ?? [],
      totalPaginas: json?.totalPaginas ?? 1,
    };
  } catch (err) {
    return { ok: false, status: 0, elapsed: Date.now() - t0, data: null, totalPaginas: 0, error: `${err.name}: ${err.message}` };
  }
}

async function main() {
  // ── Fase 1: página 1 (descoberta) — até 3 tentativas
  console.log("── Fase 1: descoberta via página 1 ──");
  let firstData = null;
  let firstTotalPaginas = 0;
  for (let attempt = 1; attempt <= 3 && !firstData; attempt++) {
    const r = await timedFetch(`${baseUrl}&pagina=1`);
    console.log(`  tentativa ${attempt}: ok=${r.ok} status=${r.status} elapsed=${r.elapsed}ms itens=${r.data?.length ?? 0} totalPaginas=${r.totalPaginas}`);
    if (r.ok) {
      firstData = r.data;
      firstTotalPaginas = r.totalPaginas;
    } else if (r.status !== 429 && attempt < 3) {
      await new Promise((res) => setTimeout(res, 1000 * attempt));
    }
  }

  if (!firstData) {
    // ── Fase 2a: fallback sequencial (página 1 falhou)
    console.log("\n── Fase 2a: FALLBACK sequencial (página 1 falhou) ──");
    const tentativas = [600, 550, 500, 400, 300, 200, 100, 50, 20, 10, 7, 6, 5, 4, 3, 2, 1];
    const tFallbackStart = Date.now();
    let primeiraComDados = 0;
    for (const p of tentativas) {
      const r = await timedFetch(`${baseUrl}&pagina=${p}`);
      console.log(`  pág ${p}: ok=${r.ok} elapsed=${r.elapsed}ms itens=${r.data?.length ?? 0}`);
      if (r.ok && r.data && r.data.length > 0) {
        primeiraComDados = p;
        break;
      }
    }
    console.log(`  -> fallback descoberta: ${Date.now() - tFallbackStart}ms (primeiraComDados=${primeiraComDados})`);

    if (primeiraComDados > 0) {
      console.log(`  -> buscaria páginas ${primeiraComDados + 1} até ${primeiraComDados + maxPages} (+ anterior)`);
      // Mede só as 3 primeiras páginas posteriores para estimar
      const tPost = Date.now();
      for (let pp = primeiraComDados + 1; pp <= primeiraComDados + 3 && pp <= primeiraComDados + maxPages; pp++) {
        const r = await timedFetch(`${baseUrl}&pagina=${pp}`);
        console.log(`  pág ${pp}: ok=${r.ok} elapsed=${r.elapsed}ms itens=${r.data?.length ?? 0}`);
      }
      console.log(`  -> 3 páginas posteriores: ${Date.now() - tPost}ms`);
    }
    console.log(`\n=== FIM (fallback) ===`);
    return;
  }

  // ── Fase 2b: busca das páginas finais em lotes de 5
  console.log(`\n── Fase 2b: busca páginas (totalPaginas=${firstTotalPaginas}, maxPages=${maxPages}) ──`);
  const ultimaPagina = firstTotalPaginas;
  const primeiraPaginaBuscar = Math.max(1, ultimaPagina - maxPages + 1);
  const pagesToFetch = Array.from(
    { length: ultimaPagina - primeiraPaginaBuscar + 1 },
    (_, i) => primeiraPaginaBuscar + i
  );
  console.log(`  páginas a buscar: ${primeiraPaginaBuscar} até ${ultimaPagina} (${pagesToFetch.length} páginas)`);

  const PAGE_BATCH = 5;
  const tBatchStart = Date.now();
  let totalItens = firstData.length;
  for (let i = 0; i < pagesToFetch.length; i += PAGE_BATCH) {
    const batch = pagesToFetch.slice(i, i + PAGE_BATCH);
    const tBatch = Date.now();
    const results = await Promise.allSettled(
      batch.map((p) => timedFetch(`${baseUrl}&pagina=${p}`))
    );
    const batchElapsed = Date.now() - tBatch;
    const batchItens = results.reduce((s, r) => s + (r.status === "fulfilled" && r.value.ok ? r.value.data.length : 0), 0);
    totalItens += batchItens;
    const perPage = results.map((r, idx) =>
      r.status === "fulfilled" ? `p${batch[idx]}=${r.value.elapsed}ms` : `p${batch[idx]}=ERR`
    ).join(" ");
    console.log(`  lote ${Math.floor(i / PAGE_BATCH) + 1}: ${batchElapsed}ms | ${perPage} | +${batchItens} itens`);
    if (i + PAGE_BATCH < pagesToFetch.length) {
      await new Promise((res) => setTimeout(res, 500));
    }
  }
  console.log(`\n  -> tempo total lotes: ${Date.now() - tBatchStart}ms`);
  console.log(`  -> total de itens amostrados: ${totalItens}`);
  console.log(`\n=== FIM (normal) ===`);
}

main().catch((e) => {
  console.error("ERRO FATAL:", e);
  process.exit(1);
});

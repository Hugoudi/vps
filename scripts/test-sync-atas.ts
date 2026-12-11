/**
 * Teste local do pipeline de sync-atas (sem auth).
 * Replica a logica do endpoint sync-atas/route.ts:
 *   1. Busca atas por data no PNCP
 *   2. Para cada ata, busca itens da compra vinculada
 *   3. Para cada item com resultado, busca fornecedor vencedor
 *   4. Verifica que extraiu fornecedores (CNPJ + nome + valor)
 *
 * Rodar: npx tsx scripts/test-sync-atas.ts
 */

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";
const PNCP_INTERNO  = "https://pncp.gov.br/api/pncp/v1";

function toYYYYMMDD(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function parseDate(value: string): Date | undefined {
  if (!value) return undefined;
  if (/^\d{8}$/.test(value)) {
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(4, 6)) - 1;
    const d = Number(value.slice(6, 8));
    return new Date(y, m, d);
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? undefined : d;
}

function parseCompraKey(key: string): { cnpj: string; ano: string; seq: number } | null {
  const m = key.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], ano: m[3], seq: parseInt(m[2], 10) };
}

async function pncpGet(url: string): Promise<any> {
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return null;
    return r.json().catch(() => null);
  } catch {
    return null;
  }
}

async function main() {
  // Usa uma data com atas confirmadas (teste anterior mostrou 499507 atas no range)
  const dataStr = "20260901";
  const pagina = 1;

  console.log("=== TESTE DO PIPELINE SYNC-ATAS ===\n");
  console.log(`Data: ${dataStr}, página: ${pagina}\n`);

  // 1. Busca atas
  const url = `${PNCP_CONSULTA}/atas?dataInicial=${dataStr}&dataFinal=${dataStr}&pagina=${pagina}&tamanhoPagina=10`;
  console.log(`1. Buscando atas: ${url}`);
  const j = await pncpGet(url);
  const items: any[] = j?.data ?? [];
  const totalRegistros: number = j?.totalRegistros ?? 0;
  const totalPaginas: number = j?.totalPaginas ?? 1;
  console.log(`   → ${items.length} atas nesta página (total: ${totalRegistros}, páginas: ${totalPaginas})\n`);

  if (items.length === 0) {
    // Tenta range maior se a data exata não tiver atas
    console.log("   Nenhuma ata na data exata. Tentando range de 7 dias...");
    const inicio = "20260825";
    const url2 = `${PNCP_CONSULTA}/atas?dataInicial=${inicio}&dataFinal=${dataStr}&pagina=${pagina}&tamanhoPagina=10`;
    const j2 = await pncpGet(url2);
    items.push(...(j2?.data ?? []));
    console.log(`   → ${items.length} atas no range de 7 dias\n`);
  }

  if (items.length === 0) {
    console.log("ERRO: Nenhuma ata encontrada para teste.");
    process.exit(1);
  }

  // 2. Processa primeiras 3 atas (para teste rápido)
  const atasTeste = items.slice(0, 3);
  let totalFornecedores = 0;
  let atasComFornecedor = 0;

  for (const ata of atasTeste) {
    const numeroControleAta = ata.numeroControlePNCPAta;
    const numeroControleCompra = ata.numeroControlePNCPCompra;
    console.log(`2. Ata: ${numeroControleAta}`);
    console.log(`   Compra vinculada: ${numeroControleCompra}`);
    console.log(`   Orgão: ${ata.nomeOrgao} (${ata.cnpjOrgao})`);
    console.log(`   Objeto: ${(ata.objetoContratacao ?? "").slice(0, 80)}...`);

    if (!numeroControleCompra) {
      console.log("   ⚠ Sem numeroControlePNCPCompra — pulando\n");
      continue;
    }

    const parsed = parseCompraKey(numeroControleCompra);
    if (!parsed) {
      console.log("   ⚠ Não conseguiu fazer parse da compra key — pulando\n");
      continue;
    }

    // 3. Busca itens da compra
    const itensUrl = `${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens`;
    const itensRaw = await pncpGet(itensUrl);
    const itens: any[] = Array.isArray(itensRaw) ? itensRaw : [];
    const itensComResultado = itens.filter((it) => it.temResultado);
    console.log(`   Itens: ${itens.length} total, ${itensComResultado.length} com resultado`);

    if (itensComResultado.length === 0) {
      console.log("   ⚠ Nenhum item com resultado — pulando\n");
      continue;
    }

    // 4. Busca resultados (fornecedores vencedores)
    const fornecedoresMap = new Map<string, { cnpj: string; nome: string; valorTotal: number; itens: number }>();

    for (const it of itensComResultado) {
      const resultadosUrl = `${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens/${it.numeroItem}/resultados`;
      const resultados = await pncpGet(resultadosUrl);
      const lista: any[] = Array.isArray(resultados) ? resultados : [];
      for (const r of lista) {
        if (r.dataCancelamento) continue;
        const cnpj = r.niFornecedor?.replace(/\D/g, "");
        if (!cnpj) continue;
        const nome = r.nomeRazaoSocialFornecedor ?? "Fornecedor";
        const valor = r.valorTotalHomologado ?? 0;
        const existente = fornecedoresMap.get(cnpj);
        if (!existente) {
          fornecedoresMap.set(cnpj, { cnpj, nome, valorTotal: valor, itens: 1 });
        } else {
          existente.valorTotal += valor;
          existente.itens++;
        }
      }
    }

    console.log(`   → ${fornecedoresMap.size} fornecedor(es) extraído(s):`);
    for (const [, f] of fornecedoresMap) {
      console.log(`     • ${f.nome} (CNPJ: ${f.cnpj}) — ${f.itens} item(ns) — R$ ${f.valorTotal.toFixed(2)}`);
    }
    console.log("");

    if (fornecedoresMap.size > 0) {
      atasComFornecedor++;
      totalFornecedores += fornecedoresMap.size;
    }
  }

  // Resumo
  console.log("=== RESUMO ===");
  console.log(`Atas testadas: ${atasTeste.length}`);
  console.log(`Atas com fornecedor extraído: ${atasComFornecedor}`);
  console.log(`Total de fornecedores extraídos: ${totalFornecedores}`);

  const ok = totalFornecedores > 0;
  console.log(`\n${ok ? "TESTE PASSOU — pipeline de atas funciona" : "TESTE FALHOU — nenhum fornecedor extraído"}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error("Erro:", e); process.exit(1); });

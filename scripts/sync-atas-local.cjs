/**
 * Sync local de Atas de Registro de Preços (PNCP) → PncpContratoCache
 * Mesma lógica de /api/licitantes/prospeccao-pncp/sync-atas, sem auth.
 *
 * Uso: node scripts/sync-atas-local.cjs [data] [paginaInicial] [paginaFinal]
 *   data          — YYYY-MM-DD (padrão: ontem)
 *   paginaInicial — default 1
 *   paginaFinal   — default: todas
 *
 * Pipeline por ata:
 *   1. GET /consulta/v1/atas?dataInicial=..&dataFinal=..
 *   2. Parse numeroControlePNCPCompra → cnpj/ano/seq da compra
 *   3. GET itens da compra → itens com temResultado
 *   4. GET resultados por item → fornecedor vencedor
 *   5. Upsert tipoContratoId=99 ("Ata de Registro de Preços")
 */
require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");
const { randomUUID } = require("crypto");
const prisma = new PrismaClient();

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";
const PNCP_INTERNO  = "https://pncp.gov.br/api/pncp/v1";
const ATA_TIPO_ID   = 99;
const ATA_TIPO_NOME = "Ata de Registro de Preços";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseDate(value) {
  if (!value) return undefined;
  if (/^\d{8}$/.test(value)) {
    return new Date(+value.slice(0, 4), +value.slice(4, 6) - 1, +value.slice(6, 8));
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? undefined : d;
}

function parseCompraKey(key) {
  const m = key.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], ano: m[3], seq: parseInt(m[2], 10) };
}

async function pncpGet(url, retries = 3) {
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (r.status === 429 || r.status >= 500) {
        await sleep(2000 * (i + 1));
        continue;
      }
      if (!r.ok) return null;
      return await r.json().catch(() => null);
    } catch {
      if (i < retries) await sleep(2000 * (i + 1));
    }
  }
  return null;
}

async function main() {
  const dataStr = process.argv[2] ?? new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
  const pagIni  = parseInt(process.argv[3] ?? "1", 10);
  const pagFim  = process.argv[4] ? parseInt(process.argv[4], 10) : Infinity;
  const dataFmt = dataStr.replace(/-/g, "");

  console.log(`Sync ATAs | data: ${dataStr} | páginas: ${pagIni}→${pagFim === Infinity ? "fim" : pagFim}`);

  let pagina = pagIni, totalSaved = 0, totalFornec = 0, totalAtas = 0;

  while (pagina <= pagFim) {
    const url = `${PNCP_CONSULTA}/atas?dataInicial=${dataFmt}&dataFinal=${dataFmt}&pagina=${pagina}&tamanhoPagina=50`;
    const j = await pncpGet(url);
    if (!j) { console.log(`pág ${pagina}: PNCP não respondeu (instabilidade) — parando, retomar depois com página ${pagina}`); break; }
    const items = j.data ?? [];
    const totalPaginas = j?.totalPaginas ?? 1;
    const totalRegistros = j?.totalRegistros ?? 0;

    if (pagina === pagIni) console.log(`Total de atas na data: ${totalRegistros} (${totalPaginas} páginas)`);
    if (items.length === 0) break;
    totalAtas += items.length;

    for (const ata of items) {
      const numeroControleAta = ata.numeroControlePNCPAta;
      const numeroControleCompra = ata.numeroControlePNCPCompra;
      if (!numeroControleAta || !numeroControleCompra) continue;
      const parsed = parseCompraKey(numeroControleCompra);
      if (!parsed) continue;

      const itensRaw = await pncpGet(`${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens`);
      const itens = Array.isArray(itensRaw) ? itensRaw : [];
      const itensComResultado = itens.filter((it) => it.temResultado);
      if (itensComResultado.length === 0) continue;

      const fornecedoresMap = new Map();
      // resultados em lotes de 5 (rate limit PNCP)
      for (let k = 0; k < itensComResultado.length; k += 5) {
        await Promise.all(itensComResultado.slice(k, k + 5).map(async (it) => {
          const resultados = await pncpGet(`${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens/${it.numeroItem}/resultados`);
          for (const r of (Array.isArray(resultados) ? resultados : [])) {
            if (r.dataCancelamento) continue;
            const cnpj = r.niFornecedor?.replace(/\D/g, "");
            if (!cnpj) continue;
            const ex = fornecedoresMap.get(cnpj);
            if (!ex) fornecedoresMap.set(cnpj, { cnpj, nome: r.nomeRazaoSocialFornecedor ?? "Fornecedor", valorTotal: r.valorTotalHomologado ?? 0, itens: 1 });
            else { ex.valorTotal += r.valorTotalHomologado ?? 0; ex.itens++; }
          }
        }));
      }

      totalFornec += fornecedoresMap.size;
      const dataPublicacao = parseDate(ata.dataPublicacaoPncp) ?? new Date(dataStr);
      const objetoAta = ata.objetoContratacao ?? ATA_TIPO_NOME;
      const valorTotalAta = ata.valorTotalEstimado ?? ata.valorTotalHomologado ?? 0;

      for (const [, f] of fornecedoresMap) {
        const numeroControlePNCP = `${numeroControleAta}-${f.cnpj}`;
        try {
          await prisma.pncpContratoCache.upsert({
            where: { numeroControlePNCP },
            update: {},
            create: {
              id: randomUUID(),
              numeroControlePNCP,
              dataPublicacao,
              tipoContratoId: ATA_TIPO_ID,
              tipoContratoNome: ATA_TIPO_NOME,
              cnpjFornecedor: f.cnpj,
              nomeFornecedor: f.nome,
              cnpjOrgao: ata.cnpjOrgao ?? null,
              nomeOrgao: ata.nomeOrgao ?? "Órgão",
              objeto: String(objetoAta).slice(0, 2000),
              valorGlobal: f.valorTotal > 0 ? f.valorTotal : valorTotalAta,
              dataVigenciaInicio: ata.vigenciaInicio ? parseDate(ata.vigenciaInicio) : null,
              dataVigenciaFim: ata.vigenciaFim ? parseDate(ata.vigenciaFim) : null,
              numeroControlePncpCompra: numeroControleCompra,
              numeroContratoEmpenho: ata.numeroAtaRegistroPreco ?? null,
              urlContrato: ata.linkSistemaOrigem ?? null,
              payload: { ata, fornecedor: f, origem: "sync-atas-local" },
            },
          });
          totalSaved++;
        } catch { /* duplicata */ }
      }
    }

    console.log(`pág ${pagina}/${totalPaginas} | atas: ${totalAtas} | fornecedores: ${totalFornec} | salvos: ${totalSaved}`);
    if (pagina >= totalPaginas) break;
    pagina++;
    await sleep(300);
  }

  console.log(`\n===== FIM =====\nAtas: ${totalAtas} | fornecedores extraídos: ${totalFornec} | salvos: ${totalSaved}`);
}

main()
  .catch((e) => { console.error("ERRO:", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

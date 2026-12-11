/**
 * Backfill de modalidade e cidade nas notificações PNCP existentes.
 *
 * Estratégia: busca por UF × modalidade no endpoint de publicação.
 * Delay de 2s entre requisições para evitar 429.
 * Range de 30 dias por vez para evitar timeout.
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const BASE_URL = "https://pncp.gov.br/api/consulta/v1";
const PAGE_SIZE = 50;
const DELAY_MS = 2000; // 2s entre requisições
const HEADERS = {
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
};

const MODALIDADES = [1, 2, 3, 4, 5, 6, 7, 8];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function toYYYYMMDD(d) {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function buildPncpId(cnpj, ano, seq) {
  return `${cnpj}-${ano}-${seq}`;
}

async function fetchWithRetry(url, retries = 3) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
      if (res.status === 429) {
        const wait = 8000 * (i + 1);
        console.log(`    429, aguardando ${wait/1000}s...`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      if (i === retries) return null;
      await sleep(3000);
    }
  }
  return null;
}

async function backfillUF(uf, notifMap) {
  const now = new Date();
  const updates = [];
  let totalFound = 0;

  // Busca em janelas de 30 dias (últimos 180 dias = 6 janelas)
  for (let diasAtras = 0; diasAtras < 180 && notifMap.size > 0; diasAtras += 30) {
    const fim = new Date(now.getTime() - diasAtras * 86_400_000);
    const inicio = new Date(now.getTime() - (diasAtras + 30) * 86_400_000);
    const strInicio = toYYYYMMDD(inicio);
    const strFim = toYYYYMMDD(fim);

    for (const mod of MODALIDADES) {
      if (notifMap.size === 0) break;

      for (let pagina = 1; pagina <= 10; pagina++) {
        if (notifMap.size === 0) break;

        const url = `${BASE_URL}/contratacoes/publicacao?dataInicial=${strInicio}&dataFinal=${strFim}&codigoModalidadeContratacao=${mod}&pagina=${pagina}&tamanhoPagina=${PAGE_SIZE}${uf ? `&uf=${uf}` : ""}`;
        const json = await fetchWithRetry(url);
        await sleep(DELAY_MS);

        if (!json) break;
        const list = json?.data ?? [];
        if (!Array.isArray(list) || list.length === 0) break;

        for (const c of list) {
          const pncpId = buildPncpId(c.orgaoEntidade?.cnpj, c.anoCompra, c.sequencialCompra);
          if (notifMap.has(pncpId)) {
            const modalidade = c.modalidadeNome ?? null;
            const cidade = c.unidadeOrgao?.municipioNome ?? null;
            if (modalidade || cidade) {
              updates.push({ pncpId, modalidade, cidade });
              notifMap.delete(pncpId);
            }
          }
        }
        totalFound += list.length;
        if (list.length < PAGE_SIZE) break;
      }
    }
  }

  console.log(`  [${uf || "BR"}] PNCP: ${totalFound} contratações, ${updates.length} matches`);
  return updates;
}

async function applyUpdates(updates) {
  let applied = 0;
  const BATCH = 50;
  for (let i = 0; i < updates.length; i += BATCH) {
    const slice = updates.slice(i, i + BATCH);
    for (const u of slice) {
      const data = {};
      if (u.modalidade) data.modalidade = u.modalidade;
      if (u.cidade) data.cidade = u.cidade;
      try {
        await prisma.pncpNotification.updateMany({
          where: { pncpId: u.pncpId },
          data,
        });
        applied++;
      } catch (e) {}
    }
  }
  return applied;
}

async function main() {
  console.log("=== Backfill de modalidade e cidade ===\n");

  const notifs = await prisma.pncpNotification.findMany({
    where: { modalidade: null },
    select: { pncpId: true, uf: true },
  });
  console.log(`Total notificações sem modalidade: ${notifs.length}`);

  // Agrupa por UF
  const porUf = new Map();
  for (const n of notifs) {
    const uf = n.uf || "";
    if (!porUf.has(uf)) porUf.set(uf, new Map());
    porUf.get(uf).set(n.pncpId, true);
  }

  console.log(`UFs: ${porUf.size}\n`);

  let totalApplied = 0;
  for (const [uf, notifMap] of porUf) {
    if (notifMap.size === 0) continue;
    console.log(`UF: ${uf || "(sem UF)"} — ${notifMap.size} notifs`);
    const updates = await backfillUF(uf, notifMap);
    if (updates.length > 0) {
      const applied = await applyUpdates(updates);
      totalApplied += applied;
      console.log(`  Atualizadas: ${applied}`);
    }
    // Pausa entre UFs
    await sleep(3000);
  }

  console.log(`\n=== Concluído: ${totalApplied} notificações atualizadas ===`);

  const remaining = await prisma.pncpNotification.count({ where: { modalidade: null } });
  const withMod = await prisma.pncpNotification.count({ where: { modalidade: { not: null } } });
  const withCidade = await prisma.pncpNotification.count({ where: { cidade: { not: null } } });
  console.log(`Restam sem modalidade: ${remaining}`);
  console.log(`Com modalidade: ${withMod}`);
  console.log(`Com cidade: ${withCidade}`);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("ERRO:", e.message);
  process.exit(1);
});

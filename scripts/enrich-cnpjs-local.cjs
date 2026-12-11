/**
 * Enriquecimento local de CNPJs — mesma lógica de /api/licitantes/prospeccao-pncp/enrich
 * mas sem limite de 30/execução (roda direto na máquina, fora do Vercel).
 *
 * Uso:
 *   node scripts/enrich-cnpjs-local.cjs [data] [tiers] [limite]
 *
 *   data   — YYYY-MM-DD (padrão: ontem)
 *   tiers  — "B" | "A,B" | "todos" (padrão: todos — email é ativo do banco inteiro)
 *   limite — máx CNPJs (padrão: sem limite)
 *
 * Ordem de processamento: tier B primeiro (alvo de envio), depois A, C, D.
 * Fontes: open.cnpja.com → publica.cnpj.ws → receitaws.com.br (rotacionadas).
 */
require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const DELAY_MS = 1500;
const CONCURRENCY = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchRetry(url, options, retries = 3) {
  for (let i = 0; i < retries; i++) {
    const res = await fetch(url, options);
    if (res.status !== 429) return res;
    await sleep(DELAY_MS * (i + 1) * 2);
  }
  return fetch(url, options);
}

async function tryCnpjA(cnpj) {
  try {
    const res = await fetchRetry(`https://open.cnpja.com/office/${cnpj}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const d = await res.json();
    const phone = d.phones?.[0];
    return {
      email: d.emails?.[0]?.address || null,
      telefone: phone ? `(${phone.area}) ${phone.number}` : null,
      nomeFantasia: d.alias || null,
      porte: d.company?.size?.description || null,
      cnae: d.mainActivity?.id?.toString() || null,
      cnaeDescricao: d.mainActivity?.text || null,
    };
  } catch { return null; }
}

async function tryCnpjWS(cnpj) {
  try {
    const res = await fetchRetry(`https://publica.cnpj.ws/cnpj/${cnpj}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const d = await res.json();
    const est = d.estabelecimento;
    if (!est) return null;
    const ddd = est.ddd1 ?? "", tel = est.telefone1 ?? "";
    return {
      email: est.email || null,
      telefone: ddd && tel ? `(${ddd}) ${tel}` : (tel || null),
      nomeFantasia: est.nome_fantasia || null,
      porte: d.porte?.descricao || null,
      cnae: est.atividade_principal?.id || null,
      cnaeDescricao: est.atividade_principal?.descricao || null,
    };
  } catch { return null; }
}

async function tryReceitaWS(cnpj) {
  try {
    const res = await fetchRetry(`https://receitaws.com.br/v1/cnpj/${cnpj}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const d = await res.json();
    if (d.status === "ERROR") return null;
    return {
      email: d.email || null,
      telefone: d.telefone || null,
      nomeFantasia: d.fantasia || null,
      porte: d.porte || null,
      cnae: d.atividade_principal?.[0]?.code || null,
      cnaeDescricao: d.atividade_principal?.[0]?.text || null,
    };
  } catch { return null; }
}

async function enrichCnpj(cnpj, sourceIndex = 0) {
  const fontes = [tryCnpjA, tryCnpjWS, tryReceitaWS];
  const N = fontes.length;
  const seq = Array.from({ length: N }, (_, i) => (sourceIndex + i) % N);
  const results = [];
  for (let s = 0; s < seq.length; s++) {
    const res = await fontes[seq[s]](cnpj);
    results.push(res);
    if (res?.email) return res;
    if (s < seq.length - 1) await sleep(5000);
  }
  return results.reduce((acc, r) => ({
    email: acc.email ?? r?.email ?? null,
    telefone: acc.telefone ?? r?.telefone ?? null,
    nomeFantasia: acc.nomeFantasia ?? r?.nomeFantasia ?? null,
    porte: acc.porte ?? r?.porte ?? null,
    cnae: acc.cnae ?? r?.cnae ?? null,
    cnaeDescricao: acc.cnaeDescricao ?? r?.cnaeDescricao ?? null,
  }), { email: null, telefone: null, nomeFantasia: null, porte: null, cnae: null, cnaeDescricao: null });
}

// ── Scoring (mesmo de lib/lead-scoring/score.ts) ─────────────────────────────
function calculateTier(g) {
  const n = g.n, v = g.valor, ufs = g.ufs.size;
  const vol = n === 0 ? 0 : n <= 3 ? 5 : n <= 10 ? 15 : n <= 30 ? 25 : 30;
  const vp = v < 50_000 ? 0 : v < 500_000 ? 8 : v < 2_000_000 ? 15 : v < 10_000_000 ? 22 : 25;
  let rec = 0;
  if (g.ultima) {
    const d = (Date.now() - new Date(g.ultima).getTime()) / 86400000;
    rec = d < 30 ? 20 : d < 90 ? 15 : d < 180 ? 10 : d < 365 ? 5 : 0;
  }
  const fr = n < 1 ? 0 : n < 4 ? 5 : n < 10 ? 10 : 15;
  const dv = ufs >= 4 ? 10 : ufs >= 2 ? 5 : 0;
  const bo = n >= 100 ? 5 : n >= 50 ? 3 : 0;
  const s = Math.max(0, Math.min(100, vol + vp + rec + fr + dv + bo));
  return s >= 75 ? "A" : s >= 50 ? "B" : s >= 25 ? "C" : "D";
}

async function main() {
  const dataStr = process.argv[2] ?? new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
  const tiersArg = (process.argv[3] ?? "todos").toUpperCase();
  const tiersAlvo = tiersArg === "TODOS" ? null : new Set(tiersArg.split(","));
  const limite = process.argv[4] ? parseInt(process.argv[4], 10) : Infinity;

  const ini = new Date(dataStr + "T00:00:00.000Z");
  const fim = new Date(dataStr + "T23:59:59.999Z");
  const ha30min = new Date(Date.now() - 30 * 60 * 1000);

  console.log(`Data: ${dataStr} | Tiers: ${tiersArg} | Limite: ${limite === Infinity ? "sem" : limite}`);

  // CNPJs do dia sem email, elegíveis (nunca enriquecidos ou >30min)
  // Recorte: só CNPJs com doc de ATA/EMPENHO no dia (a plataforma gerencia esses).
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: ini, lte: fim },
      cnpjFornecedor: { not: null },
      emailFornecedor: null,
      OR: [{ enrichedAt: null }, { enrichedAt: { lt: ha30min } }],
      AND: [{
        OR: [
          { tipoContratoId: { in: [7, 99, 5] } },
          { objeto: { contains: "registro de pre", mode: "insensitive" } },
          { objeto: { contains: "ata de registro", mode: "insensitive" } },
          { objeto: { contains: "adesão", mode: "insensitive" } },
          { objeto: { contains: "adesao", mode: "insensitive" } },
          { objeto: { contains: "carona", mode: "insensitive" } },
          { tipoContratoNome: { contains: "ades", mode: "insensitive" } },
        ],
      }],
    },
    select: { cnpjFornecedor: true },
  });
  const pendentesSet = new Set(rows.map(r => r.cnpjFornecedor));
  console.log(`CNPJs sem email elegíveis: ${pendentesSet.size}`);

  // Score/tier via histórico
  const historico = await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: { in: [...pendentesSet] } },
    select: { cnpjFornecedor: true, valorGlobal: true, dataPublicacao: true, ufOrgao: true },
  });
  const grupos = new Map();
  for (const h of historico) {
    const c = h.cnpjFornecedor;
    if (!grupos.has(c)) grupos.set(c, { n: 0, valor: 0, ufs: new Set(), ultima: null });
    const g = grupos.get(c);
    g.n++; g.valor += h.valorGlobal ?? 0;
    if (h.dataPublicacao && (!g.ultima || h.dataPublicacao > g.ultima)) g.ultima = h.dataPublicacao;
    if (h.ufOrgao) g.ufs.add(h.ufOrgao);
  }
  const tierPorCnpj = new Map();
  for (const [c, g] of grupos) tierPorCnpj.set(c, calculateTier(g));

  // Ordena: B → A → C → D
  const ordemTier = { B: 0, A: 1, C: 2, D: 3 };
  let pendentes = [...pendentesSet]
    .filter(c => !tiersAlvo || tiersAlvo.has(tierPorCnpj.get(c)))
    .sort((a, b) => (ordemTier[tierPorCnpj.get(a)] ?? 9) - (ordemTier[tierPorCnpj.get(b)] ?? 9))
    .slice(0, limite);

  const dist = {};
  for (const c of pendentes) dist[tierPorCnpj.get(c)] = (dist[tierPorCnpj.get(c)] ?? 0) + 1;
  console.log(`A enriquecer: ${pendentes.length} | por tier: ${JSON.stringify(dist)}`);

  let enriched = 0, comEmail = 0, semEmail = 0, erros = 0;
  const t0 = Date.now();
  const queue = [...pendentes];
  let idx = 0;

  const workers = Array.from({ length: CONCURRENCY }, async (_, w) => {
    while (queue.length > 0) {
      const cnpj = queue.shift();
      if (!cnpj) break;
      const i = idx++;
      try {
        const dados = await enrichCnpj(cnpj, i % 3);
        const update = { enrichedAt: new Date() };
        if (dados?.email) update.emailFornecedor = dados.email;
        if (dados?.telefone) update.telefoneFornecedor = dados.telefone;
        if (dados?.nomeFantasia) update.nomeFantasiaFornecedor = dados.nomeFantasia;
        if (dados?.porte) update.porteFornecedor = dados.porte;
        if (dados?.cnae) update.cnaeFornecedor = dados.cnae;
        if (dados?.cnaeDescricao) update.cnaeDescricaoFornecedor = dados.cnaeDescricao;
        await prisma.pncpContratoCache.updateMany({
          where: dados?.email ? { cnpjFornecedor: cnpj } : { cnpjFornecedor: cnpj, emailFornecedor: null },
          data: update,
        });
        enriched++;
        if (dados?.email) comEmail++; else semEmail++;
      } catch (e) {
        erros++;
      }
      if ((i + 1) % 25 === 0) {
        const min = ((Date.now() - t0) / 60000).toFixed(1);
        console.log(`  ${enriched}/${pendentes.length} | com email: ${comEmail} | ${min}min`);
      }
      await sleep(200);
    }
  });
  await Promise.all(workers);

  console.log("\n===== RESULTADO =====");
  console.log(`Enriquecidos: ${enriched} | Com email: ${comEmail} | Sem email: ${semEmail} | Erros: ${erros}`);
  console.log(`Duração: ${((Date.now() - t0) / 60000).toFixed(1)} min`);
}

main()
  .catch(e => { console.error("ERRO:", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

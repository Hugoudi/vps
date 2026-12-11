import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO", null]; // null = brasil
const NICHOS = ["saude","construcao","ti","mobiliario","limpeza","alimentos","veiculos","papelaria","seguranca","uniformes","educacao","manutencao"];
const abertoWhere = () => ({ OR: [{ dataEncerramentoProposta: { gte: new Date() } }, { dataEncerramentoProposta: null }] });

// ---- cópia fiel do service: cache com coalescing de promise ----
const cache = new Map();
function cached(key, ttlMs, loader) {
  const e = cache.get(key);
  if (e && Date.now() - e.ts <= ttlMs) return e.prom ?? Promise.resolve(e.data);
  const prom = Promise.resolve().then(loader)
    .then((data) => { cache.set(key, { ts: Date.now(), data }); return data; })
    .catch((err) => { cache.delete(key); throw err; });
  cache.set(key, { ts: Date.now(), prom });
  return prom;
}

// sessões — mesmo Map do service, ~1 objeto por usuário ativo
const sess = new Map();

let dbHits = 0;
async function topNichos(uf) {
  return cached(`nichos:${uf || "BR"}`, 15 * 60e3, async () => {
    dbHits++;
    return prisma.pncpNotification.findMany({
      where: { ...(uf ? { uf } : {}), ...abertoWhere() },
      distinct: ["pncpId"], select: { objeto: true }, take: 5000,
    });
  });
}
async function lista(uf, nicho) {
  return cached(`lista:${uf || "BR"}:${nicho}`, 10 * 60e3, async () => {
    dbHits++;
    const where = { ...(uf ? { uf } : {}), ...abertoWhere() };
    const g = await prisma.pncpNotification.groupBy({ by: ["pncpId"], where, orderBy: [{ _max: { dataPublicacao: "desc" } }], take: 5 });
    return g;
  });
}

const MB = () => (process.memoryUsage().rss / 1048576).toFixed(0);

async function run(N, label) {
  dbHits = 0; cache.clear(); sess.clear();
  const t0 = Date.now();
  let ok = 0, fail = 0, primeiroErro = null;
  const jobs = Array.from({ length: N }, (_, i) => (async () => {
    const numero = `5511${String(900000000 + i)}`;
    const uf = UFS[i % UFS.length];
    const nicho = NICHOS[i % NICHOS.length];
    // fluxo completo: nicho ranking → lista → guarda sessão
    await topNichos(uf);
    const notifs = await lista(uf, nicho);
    sess.set(numero, { step: "lista", notifs, ts: Date.now() });
  })());
  await Promise.allSettled(jobs).then((rs) => rs.forEach((r) => {
    if (r.status === "fulfilled") ok++;
    else { fail++; if (!primeiroErro) primeiroErro = r.reason?.code || r.reason?.message; }
  }));
  const ms = Date.now() - t0;
  console.log(`${label}: ${ok} ok / ${fail} falhas${primeiroErro ? ` (${primeiroErro})` : ""} · ${ms}ms · ${dbHits} queries reais · RSS ${MB()}MB · ${cache.size} chaves em cache`);
}

for (const N of [1_000, 10_000, 100_000]) {
  await run(N, `${N.toLocaleString("pt-BR")} usuários`);
  // rajada 2: cache quente — o cenário contínuo real
  dbHits = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: N }, (_, i) => topNichos(UFS[i % UFS.length])));
  console.log(`  ↳ mesma rajada c/ cache quente: ${Date.now() - t0}ms · ${dbHits} queries`);
}
await prisma.$disconnect();

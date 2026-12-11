/**
 * Canoniza `cidade` para o nome oficial IBGE em:
 *   - PncpNotification.cidade  (municipioNome do PNCP vem com grafia inconsistente)
 *   - PncpKeyword.cidade       (texto livre digitado pelo usuário)
 *
 * Match em camadas (mesma lógica de lib/cidades.ts):
 *  1. Exato normalizado            — "Campos do Jordão" ≡ "campos do jordao"
 *  2. Sem sufixo UF                — "Santos/sp" → "santos"
 *  3. Sem conectores (de/do/da/e)  — "Sao Miguel D'oeste" ≡ "sao miguel do oeste"
 *  4. Fuzzy distância ≤1, único candidato na UF — "andreaza" → "andreazza"
 * Não-cidades (secretarias: "Saude", "Educacao") permanecem como estão.
 *
 * Uso:
 *   node scripts/canonicalize-cidades.cjs          # dry-run (só reporta)
 *   node scripts/canonicalize-cidades.cjs --apply  # grava as correções
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env.local") });
const { Client } = require("pg");

const APPLY = process.argv.includes("--apply");

const norm = (s) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();

const CONNECTORS = new Set(["de", "do", "da", "dos", "das", "e", "di", "d"]);
const stripConn = (n) => n.split(" ").filter((t) => t && !CONNECTORS.has(t)).join(" ");

function lev(a, b, max) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  if (Math.abs(m - n) > max) return max + 1;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[n];
}

let INDEX = null;
function buildIndex(cidades) {
  const exact = new Map(), noConn = new Map(), porUf = new Map();
  for (const c of cidades) {
    const uf = c.uf.toUpperCase();
    const n = norm(c.nome);
    const nc = stripConn(n);
    exact.set(`${uf}|${n}`, c.nome);
    const k = `${uf}|${nc}`;
    if (noConn.has(k) && noConn.get(k) !== c.nome) noConn.set(k, null);
    else noConn.set(k, c.nome);
    const l = porUf.get(uf) ?? [];
    l.push({ nome: c.nome, normNoConn: nc });
    porUf.set(uf, l);
  }
  return { exact, noConn, porUf };
}

function canonical(uf, raw) {
  if (!raw || !uf) return raw;
  const ufUp = uf.toUpperCase();
  const ufTok = ufUp.toLowerCase();
  const n0 = norm(raw);
  const variants = [n0];
  if (n0.endsWith(` ${ufTok}`) && n0.length > ufTok.length + 1) {
    variants.unshift(n0.slice(0, -(ufTok.length + 1)));
  }
  for (const v of variants) {
    const hit = INDEX.exact.get(`${ufUp}|${v}`);
    if (hit) return hit;
  }
  for (const v of variants) {
    const hit = INDEX.noConn.get(`${ufUp}|${stripConn(v)}`);
    if (hit) return hit;
  }
  const cands = INDEX.porUf.get(ufUp) ?? [];
  for (const v of variants) {
    const base = stripConn(v);
    if (base.length < 4) continue;
    let best = null, amb = false;
    for (const cand of cands) {
      if (lev(base, cand.normNoConn, 1) <= 1) {
        if (best !== null && best !== cand.nome) { amb = true; break; }
        best = cand.nome;
      }
    }
    if (best && !amb) return best;
  }
  return raw;
}

(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  const { rows: cidades } = await client.query(`SELECT nome, uf FROM "Cidade"`);
  INDEX = buildIndex(cidades);
  console.log(`Cidades IBGE carregadas: ${cidades.length}`);

  const { rows: pares } = await client.query(
    `SELECT uf, cidade, COUNT(*)::int AS n
       FROM "PncpNotification"
      WHERE cidade IS NOT NULL
      GROUP BY uf, cidade`
  );
  console.log(`Pares (uf,cidade) distintos em PncpNotification: ${pares.length}`);

  let corrigidos = 0, linhas = 0, semMatch = 0, jaOk = 0;
  const pendentes = [];
  const semMatchList = [];
  for (const p of pares) {
    const oficial = canonical(p.uf, p.cidade);
    if (oficial !== p.cidade) {
      corrigidos++;
      linhas += p.n;
      pendentes.push({ uf: p.uf, de: p.cidade, para: oficial, n: p.n });
    } else if (p.uf && INDEX.exact.get(`${p.uf}|${norm(p.cidade)}`) === p.cidade) {
      jaOk++;
    } else {
      semMatch++;
      semMatchList.push(p);
    }
  }

  console.log(`\nPncpNotification: ${corrigidos} grafias a corrigir (${linhas} linhas), ${jaOk} já corretas, ${semMatch} sem equivalente IBGE`);
  pendentes.slice(0, 25).forEach((p) => console.log(`  ${p.uf}: "${p.de}" → "${p.para}" (${p.n})`));
  if (pendentes.length > 25) console.log(`  ... e mais ${pendentes.length - 25}`);
  console.log(`\nSem match (não-cidades / fora do IBGE), top 20:`);
  semMatchList.sort((a, b) => b.n - a.n).slice(0, 20)
    .forEach((p) => console.log(`  ${p.uf || "--"}: "${p.cidade}" (${p.n})`));

  const { rows: kws } = await client.query(
    `SELECT id, uf, cidade FROM "PncpKeyword" WHERE cidade IS NOT NULL`
  );
  const kwFix = [];
  for (const k of kws) {
    const oficial = canonical(k.uf, k.cidade);
    if (oficial !== k.cidade) kwFix.push({ id: k.id, de: k.cidade, para: oficial });
  }
  console.log(`\nPncpKeyword: ${kwFix.length} cidades a corrigir de ${kws.length} com cidade`);
  kwFix.forEach((k) => console.log(`  "${k.de}" → "${k.para}"`));

  if (!APPLY) {
    console.log("\n(dry-run — rode com --apply para gravar)");
    await client.end();
    return;
  }

  for (const p of pendentes) {
    await client.query(
      `UPDATE "PncpNotification" SET cidade = $1 WHERE uf = $2 AND cidade = $3`,
      [p.para, p.uf, p.de]
    );
  }
  for (const k of kwFix) {
    await client.query(`UPDATE "PncpKeyword" SET cidade = $1 WHERE id = $2`, [k.para, k.id]);
  }
  console.log(`\n✅ Aplicado: ${pendentes.length} grafias em PncpNotification, ${kwFix.length} em PncpKeyword`);
  await client.end();
})().catch((e) => { console.error(e); process.exit(1); });

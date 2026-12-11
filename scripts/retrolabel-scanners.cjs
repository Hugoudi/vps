/**
 * Rotulagem retroativa de eventos de engajamento de email (scanner vs humano).
 *
 * Regras (mesmas heurísticas de lib/visitor.ts, aplicadas ao histórico):
 *   - gap sent→open/click < 120s   → scanner  (gateway pré-renderiza/prefetch)
 *   - >=3 clicks do mesmo email em janela de 10min → scanner (rajada de links)
 *
 * Uso:
 *   node scripts/retrolabel-scanners.cjs          # dry-run (só mostra contagens)
 *   node scripts/retrolabel-scanners.cjs --apply  # aplica os UPDATEs
 */
const { Pool } = require("pg");
const fs = require("fs");

// Parse manual do .env.local (mesmo padrão dos scripts de auditoria)
const envText = fs.readFileSync(".env.local", "utf8");
const env = {};
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?\s*$/);
  if (m) env[m[1]] = m[2].replace(/\\r$/, "");
}
const pool = new Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const APPLY = process.argv.includes("--apply");
const GAP_S = 120;
const BURST_N = 3;
const BURST_WINDOW_MS = 10 * 60 * 1000;

(async () => {
  // email -> timestamps de envio ordenados
  const sentRes = await pool.query(`
    SELECT email, "createdAt" FROM "FunnelEvent"
    WHERE event='email:sent' AND email IS NOT NULL ORDER BY "createdAt" ASC;
  `);
  const sentByEmail = new Map();
  for (const s of sentRes.rows) {
    const arr = sentByEmail.get(s.email) ?? [];
    arr.push(new Date(s.createdAt).getTime());
    sentByEmail.set(s.email, arr);
  }

  const evRes = await pool.query(`
    SELECT id, email, event, "createdAt", data FROM "FunnelEvent"
    WHERE event IN ('email:opened','email:clicked') ORDER BY "createdAt" ASC;
  `);
  const events = evRes.rows.map((r) => ({
    ...r,
    createdAt: new Date(r.createdAt),
    data: typeof r.data === "string" ? JSON.parse(r.data) : r.data,
  }));
  const unlabeled = events.filter(
    (e) => !e.data || typeof e.data !== "object" || !e.data.visitorKind,
  );

  console.log(`Total: ${events.length} opens/clicks | sem rótulo: ${unlabeled.length}`);

  const labels = new Map(); // id -> reason

  // Regra 1: gap < 120s desde o envio mais recente anterior ao evento
  for (const e of unlabeled) {
    const sents = e.email ? sentByEmail.get(e.email) : null;
    if (!sents || sents.length === 0) continue;
    const prev = [...sents].reverse().find((t) => t <= e.createdAt.getTime());
    if (prev == null) continue;
    const gapS = (e.createdAt.getTime() - prev) / 1000;
    if (gapS < GAP_S) {
      labels.set(e.id, `retro:${e.event === "email:opened" ? "open" : "click"}_gap_lt_${GAP_S}s`);
    }
  }

  // Regra 2: rajada — >=3 cliques em janela de 10min marca TODOS os cliques da rajada
  const clicksByEmail = new Map();
  for (const e of unlabeled) {
    if (e.event !== "email:clicked" || !e.email) continue;
    const arr = clicksByEmail.get(e.email) ?? [];
    arr.push(e);
    clicksByEmail.set(e.email, arr);
  }
  for (const [, clicks] of clicksByEmail) {
    for (let i = 0; i < clicks.length; i++) {
      const win = clicks.filter(
        (c) =>
          c.createdAt.getTime() >= clicks[i].createdAt.getTime() &&
          c.createdAt.getTime() - clicks[i].createdAt.getTime() <= BURST_WINDOW_MS,
      );
      if (win.length >= BURST_N) {
        for (const c of win) labels.set(c.id, "retro:click_burst");
        break;
      }
    }
  }

  console.log(`A rotular como scanner: ${labels.size}`);
  const byReason = {};
  for (const r of labels.values()) byReason[r] = (byReason[r] ?? 0) + 1;
  console.table(byReason);

  if (!APPLY) {
    console.log("Dry-run — rode com --apply para gravar.");
    await pool.end();
    return;
  }

  let n = 0;
  for (const [id, reason] of labels) {
    const ev = unlabeled.find((e) => e.id === id);
    const data = {
      ...(ev?.data && typeof ev.data === "object" ? ev.data : {}),
      visitorKind: "scanner",
      visitor: { ...(ev?.data?.visitor ?? {}), reasons: [reason] },
    };
    await pool.query(`UPDATE "FunnelEvent" SET data = $2::jsonb WHERE id = $1`, [id, JSON.stringify(data)]);
    n++;
  }
  console.log(`Rotulados: ${n}`);
  await pool.end();
})().catch(async (e) => {
  console.error(e);
  try { await pool.end(); } catch {}
  process.exitCode = 1;
});

/**
 * Pipeline contínuo de prospecção — roda no PC em loop.
 *
 * Por ciclo:
 *  1. pncp-enrich-backlog (Vercel) — parseia PDFs pendentes → pdfEmailExtraido
 *  2. enrich-contratos (Vercel)    — CNPJs sem email → emailFornecedor
 *  3. validação SMTP local         — probe real em cada email pendente;
 *     inválido/catch-all/unverifiable vira EmailOptOut → envio sai sem bounce
 *
 * O passo 3 precisa do Neon acessível localmente; se a conexão cair, o
 * loop segue rodando os passos 1-2 e retoma a validação sozinho.
 *
 * Uso: node _pipeline-continuo.cjs        (deixa rodando num terminal)
 *      node _pipeline-continuo.cjs --once (um ciclo só, pra teste)
 */
require("dotenv").config({ path: ".env.vercel-prod" });
const { Pool } = require("pg");
const dns = require("dns").promises;
const crypto = require("crypto");
const { verifyEmail } = require("./lib/email-verifier/verifyEmail.js");
const fs = require("fs");

const APP = "https://www.liciteagora.com.br";
const SECRET = (process.env.CRON_SECRET || "").replace(/^["']|["']$/g, "");
const LOG = "_pipeline-continuo.log";
const LOTE_VALIDACAO = 40;
const ONCE = process.argv.includes("--once");

// Prisma falha local: seu resolver DNS pega um IP CGNAT (100.64/10, Tailscale)
// que aceita TCP mas não é o Neon. pg resolve por Node — filtramos o IP ruim.
async function makePool() {
  const url = new URL(process.env.DATABASE_URL.replace(/^["']|["']$/g, ""));
  const ips = (await dns.resolve4(url.hostname).catch(() => [])).filter(
    (ip) => !ip.startsWith("100.")
  );
  return new Pool({
    host: ips[0] || url.hostname,
    port: 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    ssl: { servername: url.hostname, rejectUnauthorized: false },
    connectionTimeoutMillis: 10000,
    max: 3,
  });
}
const pool = { client: null };
const db = {
  async query(sql, params) {
    if (!pool.client) pool.client = await makePool();
    return pool.client.query(sql, params);
  },
};

const log = (msg) => {
  const line = `[${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}] ${msg}`;
  console.log(line);
  try { fs.appendFileSync(LOG, line + "\n"); } catch {}
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function chamaCron(path) {
  try {
    const r = await fetch(`${APP}${path}`, {
      headers: { Authorization: `Bearer ${SECRET}` },
      signal: AbortSignal.timeout(300_000),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j };
  } catch (e) {
    return { ok: false, j: { erro: e.message.slice(0, 120) } };
  }
}

function classificar(r) {
  const c = r.checks ?? {};
  if (c.disposable) return "disposable";
  if (c.catch_all) return "catchall";
  if (r.valid === false && (c.syntax === false || c.mx_found === false || r.reason === "mailbox_not_found")) return "bounce";
  if (c.mailbox_exists === "unknown" && r.valid) return "unverifiable";
  return null;
}

async function validaLote() {
  // mesma seleção do envio: pendente, com email, faixa de valor — mais novo 1º
  const { rows } = await db.query(
    `SELECT "pdfEmailExtraido", "emailFornecedor" FROM "PncpContratoCache"
     WHERE "emailProspeccaoEnviadoEm" IS NULL AND "cnpjFornecedor" IS NOT NULL
       AND "valorGlobal" >= 5000 AND "valorGlobal" <= 500000
       AND ("emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL)
     ORDER BY "dataPublicacao" DESC LIMIT 400`
  );
  const emails = [...new Set(rows.map((r) => (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase().trim()).filter((e) => e.includes("@")))];
  const opt = new Set((await db.query(`SELECT email FROM "EmailOptOut"`)).rows.map((o) => o.email.toLowerCase()));
  // emails já verificados como bons não revalidam — marca leve em optout não
  // cabe; então pulamos quem já tem sequência (já enviados não revalidamos)
  const seq = new Set((await db.query(`SELECT email FROM "OutreachSequence"`)).rows.map((s) => s.email.toLowerCase()));
  const pend = emails.filter((e) => !opt.has(e) && !seq.has(e)).slice(0, LOTE_VALIDACAO);
  if (!pend.length) return { n: 0, ruins: 0 };

  let ruins = 0;
  for (const e of pend) {
    try {
      const r = await verifyEmail(e);
      const cls = classificar(r);
      if (cls) {
        ruins++;
        await db.query(
          `INSERT INTO "EmailOptOut" (id, email, "createdAt", source, reason)
           VALUES ($1, $2, now(), $3, $4)
           ON CONFLICT (email) DO UPDATE SET source = $3, reason = $4`,
          ["pipe_" + crypto.randomUUID(), e, cls, r.reason ?? cls]
        ).catch(() => {});
        log(`  ❌ ${e} → ${cls} (${r.reason ?? ""})`);
      }
    } catch (err) {
      log(`  ⏳ ${e} erro: ${String(err.message).slice(0, 60)}`);
    }
  }
  return { n: pend.length, ruins };
}

// ─── Envio via Brevo + alerta de IP bloqueado ─────────────────────────────
// A Vercel sorteia um IP de saída a cada execução; quando o Brevo recusa com
// "unrecognised IP address", avisa o dono no WhatsApp (uma vez por IP).
const EVO = "http://localhost:8080";
const EVO_KEY = "3e3a4fa2db5c95ecdc9c8066d3105e303dc7639a1e17e78c";
const DONO_WA = "5534991981085";
const ENVIO_POR_TICK = 5;   // gotejamento: 5/min, sem rajada
const TICK_ENVIO_MS = 60_000;
const ENVIO_MAX_DIA = 280; // folga abaixo do teto free do Brevo (300/dia)
let enviadosHoje = 0;
let diaAtual = new Date().toDateString();
const ipsAlertados = new Set();

async function alertaDono(msg) {
  try {
    await fetch(`${EVO}/message/sendText/liciteagora`, {
      method: "POST",
      headers: { apikey: EVO_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ number: DONO_WA, text: msg }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {}
}

async function enviaBrevo() {
  const hoje = new Date().toDateString();
  if (hoje !== diaAtual) { diaAtual = hoje; enviadosHoje = 0; }
  if (enviadosHoje >= ENVIO_MAX_DIA) return { skip: "teto do dia" };

  // data mais recente com candidato livre (optout/sequência já descontados)
  const { rows } = await db.query(
    `SELECT "dataPublicacao"::date d, count(*)::int n
     FROM "PncpContratoCache" c
     WHERE "emailProspeccaoEnviadoEm" IS NULL AND "cnpjFornecedor" IS NOT NULL
       AND "valorGlobal" >= 5000 AND "valorGlobal" <= 500000
       AND ("emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM "EmailOptOut" o WHERE o.email = lower(trim(coalesce(c."pdfEmailExtraido", c."emailFornecedor"))))
       AND NOT EXISTS (SELECT 1 FROM "OutreachSequence" s WHERE s.email = lower(trim(coalesce(c."pdfEmailExtraido", c."emailFornecedor"))))
     GROUP BY 1 ORDER BY 1 DESC LIMIT 1`
  );
  if (!rows[0]) return { skip: "fila zerada" };
  const data = rows[0].d.toISOString().slice(0, 10);

  const r = await chamaCron(`/api/cron/prospeccao-diaria?provider=brevo&data=${data}&limite=${ENVIO_POR_TICK}`);
  const txt = JSON.stringify(r.j ?? {});
  const m = txt.match(/unrecognised IP address[:\s]*([\d.]+)/i);
  if (m) {
    if (!ipsAlertados.has(m[1])) {
      ipsAlertados.add(m[1]);
      log(`  🚫 Brevo bloqueou IP ${m[1]} — alertando o dono`);
      await alertaDono(`⚠️ LiciteAgora: o Brevo bloqueou o envio de novo — IP ${m[1]} não autorizado. IPs da Vercel rotacionam, então precisa DESLIGAR a restrição de IP em app.brevo.com → Security → Authorized IP addresses.`);
    } else {
      log(`  🚫 Brevo ainda bloqueado (IP ${m[1]} já alertado)`);
    }
    return { blocked: m[1] };
  }
  const enviados = r.j?.enviados ?? 0;
  enviadosHoje += enviados;
  return { data, enviados, falhas: r.j?.falhas ?? 0, pendente: r.j?.totalPendente ?? "?", dia: enviadosHoje };
}

(async () => {
  log("═══ pipeline contínuo iniciado ═══");

  // ticker de envio independente do ciclo pesado: 5/min via Brevo
  const envioLoop = (async () => {
    while (!ONCE) {
      try {
        const s = await enviaBrevo();
        if (s.skip) log(`envio: ${s.skip}`);
        else if (s.blocked) { /* já logado/alertado */ }
        else if (s.enviados || s.falhas) log(`envio brevo ${s.data}: +${s.enviados} (${s.falhas} falhas, pend ${s.pendente}) — hoje: ${s.dia}/${ENVIO_MAX_DIA}`);
      } catch (e) { log(`envio pulado (${e.message.slice(0, 60)})`); }
      await sleep(TICK_ENVIO_MS);
    }
  })();

  do {
    const t0 = Date.now();
    const [a, b, ab, bf] = [await chamaCron("/api/cron/pncp-enrich-backlog"), await chamaCron("/api/cron/enrich-contratos"), await chamaCron("/api/cron/checkout-abandono"), await chamaCron("/api/cron/pncp-backfill-historico")];
    log(`enrich: pdf=${a.j?.pdf?.parsed ?? "?"} parsed (pend ${a.j?.pdf?.pendentes ?? "?"}) | cnpj=${b.j?.enriched ?? "?"} (restam ${b.j?.remaining ?? "?"})`);
    log(`backfill: ${(bf.j?.status ?? "") + " " + (bf.j?.data ?? "")} ${bf.j?.inseridos != null ? "+" + bf.j.inseridos + " contratos" : ""}`.trim());
    if (ab.j?.alertas || ab.j?.abandonos) log(`checkout-abandono: ${JSON.stringify(ab.j).slice(0, 160)}`);

    let v = { n: 0, ruins: 0 };
    try { v = await validaLote(); }
    catch (e) { log(`validação pulada — banco inalcançável (${e.message.slice(0, 60)})`); }
    if (v.n) log(`validação: ${v.n} testados, ${v.ruins} suprimidos`);

    const ciclo = Math.round((Date.now() - t0) / 1000);
    if (!ONCE) { log(`ciclo ${ciclo}s — dormindo 60s`); await sleep(60_000); }
  } while (!ONCE);
  await envioLoop;
})().finally(() => pool.client?.end());

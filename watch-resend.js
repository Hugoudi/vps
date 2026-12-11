// Watcher Resend — monitora eventos de email em tempo real.
// Uso: node watch-resend.js
// Imprime delta a cada 5min: novos opens/clicks/bounces/fora-de-janela.

const fs = require("fs");
const KEY = fs.readFileSync(".env.vercel-prod", "utf8").match(/RESEND_API_KEY=(\S+)/)[1].replace(/^["']|["']$/g, "");
const POLL_MS = 5 * 60 * 1000;
const SCANNER_WINDOW_MIN = 3; // open/click < 3min pós-envio = provável scanner

const last = new Map(); // id -> last_event
let firstRun = true;

function ts() { return new Date().toLocaleTimeString("pt-BR", { hour12: false }); }

async function poll() {
  try {
    const j = await fetch("https://api.resend.com/emails?limit=100", {
      headers: { Authorization: `Bearer ${KEY}` },
    }).then((r) => r.json());
    const rows = (j.data || []).filter((e) => e.created_at >= "2026-09-30");

    const tally = {};
    const novos = [];
    for (const e of rows) {
      tally[e.last_event] = (tally[e.last_event] || 0) + 1;
      const prev = last.get(e.id);
      if (prev !== undefined && prev !== e.last_event) {
        const ageMin = (Date.now() - new Date(e.created_at).getTime()) / 60000;
        novos.push({
          to: e.to[0],
          de: prev,
          para: e.last_event,
          minDesdeEnvio: Math.round(ageMin),
          humanoProvavel: ageMin > SCANNER_WINDOW_MIN && ["opened", "clicked"].includes(e.last_event),
        });
      }
      last.set(e.id, e.last_event);
    }

    console.log(`\n[${ts()}] ${rows.length} emails hoje — ${JSON.stringify(tally)}`);
    for (const n of novos) {
      const flag = n.humanoProvavel ? " 🧑 HUMANO?" : " 🤖 scanner?";
      console.log(`  Δ ${n.de} → ${n.para} | ${n.to} | ${n.minDesdeEnvio}min pós-envio${flag}`);
    }
    if (firstRun) {
      console.log("  (baseline carregada — próximas mudanças aparecem acima)");
      firstRun = false;
    }
  } catch (e) {
    console.log(`[${ts()}] erro: ${e.message}`);
  }
}

console.log(`[${ts()}] watcher iniciado — poll a cada ${POLL_MS / 60000}min`);
poll();
setInterval(poll, POLL_MS);

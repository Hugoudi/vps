import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
const KEY = process.env.BREVO_API_KEY?.replace(/"/g, "");
let ultimo = null;
async function tick() {
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/statistics/aggregatedReport?startDate=2026-11-20&endDate=2026-11-20", { headers: { "api-key": KEY } });
    const d = await r.json();
    const agora = new Date().toISOString().slice(11, 19);
    const delta = ultimo === null ? 0 : d.requests - ultimo;
    console.log(`${agora}Z  enviados:${d.requests} (${delta >= 0 ? "+" + delta : delta}/min)  entregues:${d.delivered}  bounce:${d.hardBounces + d.softBounces}  opens:${d.uniqueOpens}  clicks:${d.uniqueClicks}`);
    ultimo = d.requests;
  } catch (e) { console.log("erro:", e.message.slice(0, 80)); }
}
console.log("monitor Brevo a cada 60s — Ctrl+C pra parar");
setInterval(tick, 60000); tick();

/**
 * Sobe o serviço do Gabriel (scripts/wa-evo-service.mjs) com workaround de DNS.
 *
 * O PC não tem rota IPv6, mas o DNS do Neon devolve AAAA primeiro — o resolver
 * Rust do Prisma trava aí. Este launcher:
 *  1. resolve o host do Neon via DNS e pega um IPv4 literal
 *  2. monta DATABASE_URL com host=IPv4 + options=endpoint=<id> (o pooler
 *     roteia pelo endpoint name, já que IP literal não carrega SNI)
 *  3. spawna o serviço com essa URL — o resto do env vem dos .env do serviço
 *
 * Uso: node _subir-gabriel.cjs
 */
require("dotenv").config({ path: ".env.vercel-prod" });
const dns = require("dns").promises;
const { spawn } = require("child_process");

async function esperaEvoAberta(timeoutMs = 240_000) {
  // Sobe no boot junto com o Docker: a Evolution responde HTTP antes da
  // instância reconectar a sessão. Sem isso o serviço morre no primeiro check.
  const evo = (process.env.EVO_API_URL || "http://localhost:8080").replace(/\/$/, "");
  const inst = process.env.EVO_INSTANCE || "liciteagora";
  const key = process.env.EVO_API_KEY || "3e3a4fa2db5c95ecdc9c8066d3105e303dc7639a1e17e78c";
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`${evo}/instance/connectionState/${inst}`, {
        headers: { apikey: key },
        signal: AbortSignal.timeout(5000),
      });
      const j = await r.json();
      const st = j?.instance?.state;
      console.log(`[launcher] evolution state: ${st}`);
      if (st === "open") return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 8000));
  }
  console.log("[launcher] timeout esperando instância abrir — subindo mesmo assim");
  return false;
}

(async () => {
  await esperaEvoAberta();
  const raw = (process.env.DATABASE_URL || "").replace(/^["']|["']$/g, "");
  const u = new URL(raw);
  const all = await dns.resolve4(u.hostname);
  const ips = all.filter((i) => !i.startsWith("100."));
  const ip = ips[0] || all[0];
  if (!ip) throw new Error("DNS sem IPv4 para " + u.hostname);
  // endpoint id = subdomínio sem o sufixo -pooler
  const endpointId = u.hostname.split(".")[0].replace(/-pooler$/, "");
  const db =
    `postgresql://${u.username}:${u.password}@${ip}${u.pathname}` +
    `?sslmode=require&options=endpoint%3D${endpointId}`;
  console.log(`[launcher] Neon via ${ip} (endpoint ${endpointId})`);

  const child = spawn(process.execPath, ["scripts/wa-evo-service.mjs"], {
    env: { ...process.env, DATABASE_URL: db },
    stdio: "inherit",
    cwd: process.cwd(),
  });
  child.on("exit", (code) => process.exit(code ?? 1));
})().catch((e) => {
  console.error("[launcher] falhou:", e.message);
  process.exit(1);
});

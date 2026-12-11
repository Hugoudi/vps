import fs from "node:fs";
for (const line of fs.readFileSync("wa-evolution/.env", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const API = "http://localhost:8080";
const KEY = process.env.EVO_API_KEY;

for (let i = 0; i < 30; i++) {
  const st = await fetch(`${API}/instance/connectionState/liciteagora`, { headers: { apikey: KEY } })
    .then(r => r.json()).catch(() => null);
  const state = st?.instance?.state || st?.state;
  console.log(`[${i}] estado: ${state || "?"}`);
  if (state === "open") { console.log("CONECTADO!"); break; }

  const d = await fetch(`${API}/instance/connect/liciteagora`, { headers: { apikey: KEY } })
    .then(r => r.json()).catch(() => null);
  if (d?.pairingCode) console.log(`  pairingCode: ${d.pairingCode}`);
  if (d?.base64) {
    fs.writeFileSync("wa-evolution/qr.png", Buffer.from(d.base64.replace(/^data:image\/\w+;base64,/, ""), "base64"));
    console.log("  qr.png atualizado");
  }
  await new Promise(r => setTimeout(r, 20000));
}

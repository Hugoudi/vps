import qrcode from "qrcode-terminal";
import fs from "node:fs";
for (const line of fs.readFileSync("wa-evolution/.env", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const API = "http://localhost:8080";
const KEY = process.env.EVO_API_KEY;

const d = await fetch(`${API}/instance/connect/liciteagora`, { headers: { apikey: KEY } })
  .then(r => r.json());
if (!d.code) { console.log("sem QR:", JSON.stringify(d).slice(0, 300)); process.exit(1); }
let out = "";
qrcode.generate(d.code, { small: true }, (s) => { out = s; });
// qrcode-terminal small: '█'=módulo claro, ' '=escuro (invertido p/ terminal escuro)
// pra tela clara: inverte → ' ' vira '█' e vice-versa; '▀'/'▄' trocam
out = out.replace(/./g, (c) => ({ "█": " ", " ": "█", "▀": "▄", "▄": "▀" }[c] ?? c));
console.log(out);

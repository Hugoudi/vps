import fs from "node:fs";
for (const line of fs.readFileSync("wa-evolution/.env", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const r = await fetch("http://localhost:8080/instance/connect/liciteagora?number=556981097833", {
  headers: { apikey: process.env.EVO_API_KEY },
});
const d = await r.json();
if (d.pairingCode) {
  console.log("CODIGO DE PAREAMENTO:", d.pairingCode);
} else {
  console.log("sem código — tentando QR...");
}
if (d.base64) {
  const b64 = d.base64.replace(/^data:image\/\w+;base64,/, "");
  fs.writeFileSync("wa-evolution/qr.png", Buffer.from(b64, "base64"));
  console.log("QR salvo em wa-evolution/qr.png");
}
console.log("status:", JSON.stringify(d).slice(0, 200));

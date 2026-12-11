const fs = require("fs");
const seed = fs.readFileSync("prisma/seed.ts", "utf8");

// Extrai blocos de portais
const matches = [...seed.matchAll(/plataforma:\s*"(\w+)"[\s\S]*?isActive:\s*(true|false)/g)];
const por_plataforma = {};
matches.forEach(m => {
  const p = m[1]; const a = m[2] === "true";
  if (!por_plataforma[p]) por_plataforma[p] = { ativos: 0, inativos: 0 };
  if (a) por_plataforma[p].ativos++; else por_plataforma[p].inativos++;
});

console.log("Plataforma           | Ativos | Inativos | Total | Scraper OK?");
console.log("-".repeat(65));

const scraperOk = { BLL: true, PNCP: "cron próprio" };
let totalA = 0, totalI = 0;
Object.entries(por_plataforma)
  .sort((a, b) => b[1].ativos - a[1].ativos)
  .forEach(([p, v]) => {
    const ok = scraperOk[p] ? (scraperOk[p] === true ? "✅" : "🔵 " + scraperOk[p]) : "❌ 403/404";
    console.log(p.padEnd(21) + "| " + String(v.ativos).padEnd(7) + "| " + String(v.inativos).padEnd(9) + "| " + String(v.ativos + v.inativos).padEnd(6) + "| " + ok);
    totalA += v.ativos; totalI += v.inativos;
  });

console.log("-".repeat(65));
console.log("TOTAL".padEnd(21) + "| " + String(totalA).padEnd(7) + "| " + String(totalI).padEnd(9) + "| " + (totalA + totalI));
console.log("");
console.log("NOTA: PNCP cobre entidades federais + estaduais (cron separado, não conta aqui)");
console.log("NOTA: BLL tem 1 URL global — todas as entradas BLL resultam na mesma req HTTP");

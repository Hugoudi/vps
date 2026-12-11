// Vigia do funil — loga eventos novos (email:opened/clicked, signup, checkout,
// payment) dos leads quentes suspended + dos prospects do disparo de hoje.
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

let cursor = new Date();
const QUENTES = ["NEW COMPANY INFORMATICA LTDA", "MIRIAM SUZANA MORETTI", "K. M. DE OLIVEIRA MALINI COMERCIO DE ARTIGOS DE PA", "DIOMA PRODUTOS MEDICOS HOSPITALARES LTDA", "ALFA SERVICOS EMPRESARIAIS LTDA", "FLAVIO WESLEY OLIVEIRA CALIXTO", "GLL SOLUCOES LTDA"];

async function tick() {
  try {
    const rows = await p.funnelEvent.findMany({
      where: { createdAt: { gt: cursor } },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    if (rows.length) cursor = rows[rows.length - 1].createdAt;
    for (const e of rows) {
      let quem = e.email || "";
      if (e.organizationId) {
        const o = await p.organization.findUnique({ where: { id: e.organizationId }, select: { name: true, status: true } }).catch(() => null);
        quem = `${o?.name || e.organizationId}${o?.status ? ` [${o.status}]` : ""}`;
        if (QUENTES.includes(o?.name)) quem = "🔥 " + quem;
      }
      console.log(`${e.createdAt.toISOString().slice(11, 19)} ${quem.padEnd(45).slice(0, 45)} ${e.event}${e.data?.visitorKind && e.data.visitorKind !== "human" ? " [" + e.data.visitorKind + "]" : ""}`);
    }
  } catch (err) { console.log("tick erro:", err.message.slice(0, 80)); }
}

console.log(`vigia ligado a partir de ${cursor.toISOString().slice(0, 16)} — Ctrl+C pra parar`);
setInterval(tick, 30_000);
tick();

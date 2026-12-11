import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { createSalesAgent } from "./scripts/wa-sales-agent.mjs";

for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const STATE = "_sales-live-state.json";
const real = new PrismaClient();
const store = {
  lead: fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")).lead : null,
  save() { fs.writeFileSync(STATE, JSON.stringify({ lead: this.lead }, null, 0)); },
};
const prisma = new Proxy(real, {
  get(t, k) {
    if (k === "waSalesLead") return {
      upsert: async ({ create }) => (store.lead ??= { id: "live", stage: "CONEXAO", temperatura: "FRIO", score: 0, bant: {}, dores: [], objecoes: [], history: [], aiCount: 0, ...create }),
      update: async ({ data }) => (store.lead = { ...store.lead, ...data }),
    };
    if (k === "funnelEvent") return { create: async ({ data }) => console.log(`[funil] ${data.event}`) };
    return t[k];
  },
});
const agent = createSalesAgent({
  prisma, openaiKey: process.env.OPENAI_API_KEY || process.env.OPENAI_KEY,
  ntfy: async (txt, title) => console.log(`\n[ntfy ${title}]\n${txt}\n`),
});

const journey = await real.whatsJourney.findFirst({ where: { organization: { status: "TRIAL" } }, orderBy: { createdAt: "desc" }, include: { organization: true } });
const org = journey.organization;
const user = { id: null, name: "Hugo" };

const arg = process.argv[2];
if (arg === "--reset") { fs.existsSync(STATE) && fs.unlinkSync(STATE); console.log("estado limpo"); process.exit(0); }
if (arg === "--abertura") {
  const editais = await real.pncpNotification.count({ where: { organizationId: org.id, OR: [{ dataEncerramentoProposta: { gte: new Date(new Date().setHours(0,0,0,0)) } }, { dataEncerramentoProposta: null }] } });
  const abertura = `Oi! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste — o radar já tem *${editais} editais abertos* agora. Como você acompanha os editais hoje — PNCP direto, outra ferramenta?`;
  store.lead = { id: "live", stage: "CONEXAO", temperatura: "FRIO", score: 0, bant: {}, dores: [], objecoes: [], history: [{ r: "a", t: abertura, at: Date.now() }], aiCount: 0 };
  store.save();
  console.log(`AGENTE [abertura]: ${abertura}`);
} else if (arg) {
  if (arg === "--estado") { console.log(JSON.stringify({ stage: store.lead?.stage, temp: store.lead?.temperatura, score: store.lead?.score, bant: store.lead?.bant, dores: store.lead?.dores, objecoes: store.lead?.objecoes, resumo: store.lead?.resumo }, null, 1)); process.exit(0); }
  if (arg === "--retomada") {
    if (!store.lead) { console.log("sem lead — rode --abertura antes"); process.exit(0); }
    const msg = await agent.retomadaMsg({ lead: store.lead, org, user, journey });
    console.log(`RETOMADA (${respondeu(store.lead)}): ${msg}`);
    await real.$disconnect();
    process.exit(0);
  }
  function respondeu(l) { return (l.history || []).some((h) => h.r === "u") ? "já respondeu" : "nunca respondeu"; }
  const r = await agent.reply({ org, user, journey, numero: "5500000000000", texto: arg }).catch((e) => ({ err: e.message }));
  store.save();
  console.log(`AGENTE [${store.lead.stage} · ${store.lead.temperatura} ${store.lead.score}]: ${r?.text ?? JSON.stringify(r)}`);
}
await real.$disconnect();

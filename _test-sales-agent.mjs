import fs from "node:fs";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { createSalesAgent, calcScore, temperaturaDe, proximoStage } from "./scripts/wa-sales-agent.mjs";

for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

// ---- determinístico ----
assert.equal(proximoStage("CONEXAO", "FECHAMENTO", { need: "x" }), "DIAGNOSTICO"); // um passo por turno
assert.equal(proximoStage("OBJECAO", "FECHAMENTO", {}), "DIAGNOSTICO"); // sem dor não fecha
assert.equal(proximoStage("OBJECAO", "FECHAMENTO", { need: "x" }), "FECHAMENTO");
assert.equal(proximoStage("VALOR", "DIAGNOSTICO", {}), "DIAGNOSTICO"); // pode voltar
assert.equal(proximoStage("VALOR", "LIXO", {}), "VALOR");
assert.equal(proximoStage("CONEXAO", "OBJECAO", {}), "OBJECAO"); // objeção a qualquer momento
assert.equal(temperaturaDe(calcScore({}, {})), "FRIO");
assert.equal(temperaturaDe(calcScore({ need: "x", authority: "decisor" }, { viuEdital: true })), "MORNO");
assert.equal(temperaturaDe(calcScore({ need: "x", authority: "decisor", timeline: "agora", budget: "ok" }, { usouIa: true })), "QUENTE");
console.log("determinístico: ok\n");

// ---- conversa simulada: leituras reais, gravações em memória ----
const real = new PrismaClient();
let lead = null;
const avisos = [];
const prisma = new Proxy(real, {
  get(t, k) {
    if (k === "waSalesLead") return {
      upsert: async ({ create }) => (lead ??= { id: "t", stage: "CONEXAO", temperatura: "FRIO", score: 0, bant: {}, dores: [], objecoes: [], history: [], aiCount: 0, ...create }),
      update: async ({ data }) => (lead = { ...lead, ...data }),
    };
    if (k === "funnelEvent") return { create: async ({ data }) => avisos.push(`[funil] ${data.event} ${JSON.stringify(data.data)}`) };
    return t[k];
  },
});
const agent = createSalesAgent({
  prisma, openaiKey: process.env.OPENAI_API_KEY || process.env.OPENAI_KEY,
  ntfy: async (txt, title) => avisos.push(`[ntfy ${title}]\n${txt}`),
});

const journey = await real.whatsJourney.findFirst({ where: { organization: { status: "TRIAL" } }, orderBy: { createdAt: "desc" }, include: { organization: true } });
const org = journey.organization;
const user = { id: null, name: "Carlos Teste" };
console.log(`conta usada só para leitura: trial com ${org.trialEndsAt ? Math.ceil((new Date(org.trialEndsAt) - Date.now()) / 864e5) : "?"}d\n`);

const falas = [
  "oi, quem é?",
  "a gente participa de uns 4 pregões por mês, eu mesmo procuro no pncp de manhã",
  "o que mais pega é ler o edital inteiro, semana passada perdi um prazo por causa disso",
  "sou o dono, eu que decido. mas você é um robô?",
  "197 por mês tá meio salgado pra mim",
  "faz sentido. e como eu vejo isso funcionando?",
  "gostei. quero assinar, como pago?",
  "e aí, alguém?",
];
for (const f of falas) {
  const r = await agent.reply({ org, user, journey, numero: "5500000000000", texto: f });
  console.log(`CLIENTE: ${f}`);
  console.log(`AGENTE [${lead.stage} · ${lead.temperatura} ${lead.score}]: ${r?.text ?? JSON.stringify(r)}\n`);
}
console.log("BANT:", JSON.stringify(lead.bant), "\nDores:", lead.dores, "\nObjeções:", lead.objecoes, "\n");
console.log(avisos.join("\n"));
await real.$disconnect();

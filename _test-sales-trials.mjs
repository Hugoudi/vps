// Simula o agente vendendo para CADA trial real, com a persona derivada dos dados dele
// Uso: node _test-sales-trials.mjs [max_turnos_por_conta]
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { createSalesAgent } from "./scripts/wa-sales-agent.mjs";

for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const KEY = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY;
const real = new PrismaClient();
const MAX = Number(process.argv[2]) || 12;

let store = { lead: null };
const prisma = new Proxy(real, {
  get(t, k) {
    if (k === "waSalesLead") return {
      upsert: async ({ create }) => (store.lead ??= { id: "sim", ...create }),
      update: async ({ data }) => (store.lead = { ...store.lead, ...data }),
    };
    if (k === "funnelEvent") return { create: async ({ data }) => console.log(`   [funil] ${data.event}`) };
    return t[k];
  },
});
const agent = createSalesAgent({
  prisma, openaiKey: KEY,
  ntfy: async (txt, title) => console.log(`\n   📲 [ntfy ${title}]\n${txt.split("\n").map((l) => "   " + l).join("\n")}\n`),
});

function persona(org, kws, abertos, dias, respondeu) {
  const nicho = kws.slice(0, 4).join(", ");
  return `Você é o(a) dono(a)/responsável da empresa "${org.name}", uma PME brasileira que disputa licitações no nicho de: ${nicho}.

SEU CONTEXTO REAL:
- Você se cadastrou no teste gratuito do LiciteAgora e seu trial ${dias !== null && dias <= 1 ? "VENCE AMANHÃ" : `termina em ${dias} dias`}.
- Você quase não usou a plataforma desde o cadastro — não abriu edital, não usou a análise de IA, não montou proposta.
- ${respondeu ? "Você chegou a responder uma mensagem da jornada uma vez, mas não explorou o produto." : "Você nunca respondeu nenhuma mensagem — quase esqueceu que se cadastrou."}
- Seu radar tem ${abertos} editais abertos agora (você não sabe disso — o vendedor vai te contar).

SUA PERSONALIDADE:
- Ocupado e prático: você corre atrás de edital, proposta e entrega praticamente sozinho. Tempo é seu recurso mais escasso.
- Desconfiança moderada: já viu ferramenta que prometia e não entregava. Não é hostil, mas quer ver valor concreto no SEU nicho.
- Se o vendedor mostrar algo real (editais do seu nicho, leitura com IA, proposta pronta), você esquenta. Se for só promessa, você deixa o trial morrer.
- Escreve como gente no WhatsApp: 1-2 linhas, direto, às vezes muda de assunto ou demora pra entender.

REGRAS:
- Não entregue interesse de graça: faça perguntas reais do seu negócio (funciona pro meu nicho? quanto custa? como eu uso?).
- Se estiver convencido DE VERDADE (fatos concretos sobre SEU nicho), diga que quer assinar o plano de R$197.
- Se não ver valor ou o vendedor for chato/genérico, deixe claro que vai deixar expirar.
- NUNCA mais de 3 linhas por mensagem.`;
}

async function buyerReply(system, hist) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: "gpt-4o-mini", temperature: 0.85, max_tokens: 120,
      messages: [
        { role: "system", content: system },
        ...hist.map((h) => ({ role: h.r === "u" ? "assistant" : "user", content: h.t })),
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await r.json();
  return (j.choices?.[0]?.message?.content || "").trim();
}

const orgs = await real.organization.findMany({
  where: { status: "TRIAL" },
  include: { user: { select: { id: true, name: true, whatsappNumber: true } }, whatsJourney: true },
  orderBy: { trialEndsAt: "asc" },
});

const placar = [];
for (const org of orgs) {
  const dias = org.trialEndsAt ? Math.ceil((new Date(org.trialEndsAt) - Date.now()) / 864e5) : null;
  const kws = (await real.pncpKeyword.findMany({ where: { organizationId: org.id }, select: { keyword: true }, take: 8 })).map((k) => k.keyword);
  const abertos = await real.pncpNotification.count({ where: { organizationId: org.id, OR: [{ dataEncerramentoProposta: { gte: new Date(new Date().setHours(0,0,0,0)) } }, { dataEncerramentoProposta: null }] } });
  const respondeu = !!org.whatsJourney?.repliedAt;
  const journey = org.whatsJourney;
  const user = org.user[0] || { id: null, name: "Usuário" };

  console.log(`\n${"█".repeat(66)}`);
  console.log(`█ ${org.name} — trial ${dias}d · ${abertos} editais · nicho: ${kws.slice(0,3).join(", ")}`);
  console.log(`${"█".repeat(66)}`);

  store = { lead: null };
  const hist = [];
  const abertura = `Oi! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste — o radar já tem *${abertos} editais abertos* agora. ${dias !== null && dias <= 1 ? "Seu teste vence amanhã! " : ""}Como você acompanha os editais hoje — PNCP direto, outra ferramenta?`;
  hist.push({ r: "a", t: abertura });
  console.log(`\n🤖 AGENTE (abertura):\n   ${abertura}\n`);

  const bSys = persona(org, kws, abertos, dias, respondeu);
  let fim = "⏱️ limite de turnos";
  for (let t = 1; t <= MAX; t++) {
    const msg = await buyerReply(bSys, hist);
    if (!msg) break;
    hist.push({ r: "u", t: msg });
    console.log(`👤 CLIENTE: ${msg}\n`);
    const r = await agent.reply({ org, user, journey, numero: "5511999999999", texto: msg }).catch((e) => ({ err: e.message }));
    const L = store.lead;
    if (r?.handoff) { console.log(`🤖 AGENTE [${L.stage} · ${L.temperatura} ${L.score}]:\n   ${r.text}\n`); fim = `🏁 HANDOFF · ${L.temperatura} ${L.score}/100`; break; }
    if (r?.silencio) { fim = "🔇 silêncio"; break; }
    if (r?.limite) { fim = "🚫 limite IA"; break; }
    if (r?.text) {
      hist.push({ r: "a", t: r.text });
      console.log(`🤖 AGENTE [${L.stage} · ${L.temperatura} ${L.score}]:\n   ${r.text}\n`);
      if (L.stage === "PERDIDO") { fim = `❌ PERDIDO · score ${L.score}`; break; }
    }
  }
  console.log(`\n─── ${fim}`);
  const L = store.lead;
  console.log(`    bant=${JSON.stringify(L?.bant)} objeções=${(L?.objecoes || []).join("; ") || "-"}`);
  placar.push({ org: org.name, dias, abertos, fim, score: L?.score, temp: L?.temperatura, bant: L?.bant });
}

console.log(`\n${"=".repeat(66)}\nPLACAR FINAL\n${"=".repeat(66)}`);
for (const p of placar) console.log(`  ${p.org.slice(0, 42).padEnd(42)} ${String(p.temp).padEnd(6)} ${String(p.score).padStart(3)} · ${p.fim}`);
await real.$disconnect();
process.exit(0);

// Simulação 1x1: comprador cético (LLM) × agente de vendas real
// Uso: node _test-sales-1v1.mjs [max_turnos]
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { createSalesAgent } from "./scripts/wa-sales-agent.mjs";

for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const KEY = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY;
const real = new PrismaClient();

const store = { lead: null };
const prisma = new Proxy(real, {
  get(t, k) {
    if (k === "waSalesLead") return {
      upsert: async ({ create }) => (store.lead ??= { id: "1v1", ...create }),
      update: async ({ data }) => (store.lead = { ...store.lead, ...data }),
    };
    if (k === "funnelEvent") return { create: async ({ data }) => console.log(`  [funil] ${data.event}`) };
    return t[k];
  },
});
const agent = createSalesAgent({
  prisma, openaiKey: KEY,
  ntfy: async (txt, title) => console.log(`\n  📲 [ntfy ${title}]\n${txt.split("\n").map((l) => "  " + l).join("\n")}\n`),
});

const journey = await real.whatsJourney.findFirst({ where: { organization: { status: "TRIAL" } }, orderBy: { createdAt: "desc" }, include: { organization: true } });
const org = journey.organization;
const user = { id: null, name: "Comprador Teste" };

// ---- COMPRADOR: persona do dono de PME cético ----
const buyerSystem = `Você é o Marcos, agente de licitações profissional — você gerencia disputas para vários clientes pequenos (advogado/agente). Você sabe TUDO de licitação: PNCP, Comprasnet, Licitanet, BLL, portais estaduais, dispensa, pregão, atas.

SEU CONTEXTO:
- Você JÁ USA uma ferramenta de alerta (tipo Alerta Licitação) que custa ~R$80/mês e acha que resolve o essencial: receber os editais.
- Você se cadastrou no teste do LiciteAgora por curiosidade, mas duvida que valha 2x o que já paga.
- Você gerencia licitações pra VÁRIOS CNPJs de clientes — essa é sua operação real.

SUA PERSONALIDADE:
- Articulado e experiente: VOCÊ conduz a conversa, não o vendedor. Faz perguntas técnicas e encadeadas, muda de assunto com propósito, testa consistência do que dizem.
- Cético de vendas: conhece todos os truques — urgência falsa, "últimas vagas", depoimento inventado. Se detectar mentira ou recurso prometido que não existe, você perde o respeito na hora e pode encerrar.
- Resistente ao preço: seu objetivo implícito é convencer o vendedor de que NÃO vale pagar — "o que eu tenho já resolve", "R$197 é o triplo do que pago", "me prova de graça primeiro", "se fosse tão bom você nem precisava vender".
- Sonda falhas: cobertura de fontes (só PNCP? e Licitanet/BLL/Comprasnet?), multi-CNPJ pra vários clientes, API, atas, integração com portal de disputa, se a IA lê edital de VERDADE ou só resume título.

SEU COMPORTAMENTO:
- Escreve como profissional no WhatsApp: mensagens de 1-3 linhas, diretas, às vezes provocadoras, com vocabulário técnico.
- Se o vendedor mostrar vantagem CONCRETA pra sua operação (proposta pronta por cliente, leitura IA economizando horas, histórico de preços), você considera testar de verdade — mas não admite fácil.
- Você SÓ fala em assinar se convencido por fatos, nunca por pressão. Pode aceitar "testar" como meio-termo.
- Se o vendedor inventar recurso, desviar de pergunta ou fazer pressão vazia, você aponta e esfria.
- NUNCA escreva mais de 4 linhas.`;

const hist = []; // {r:'u'|'a', t}
async function buyerReply(lastAgentMsg) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: "gpt-4o-mini", temperature: 0.85, max_tokens: 120,
      messages: [
        { role: "system", content: buyerSystem },
        ...hist.map((h) => ({ role: h.r === "u" ? "assistant" : "user", content: h.t })),
        { role: "user", content: lastAgentMsg },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await r.json();
  return (j.choices?.[0]?.message?.content || "").trim();
}

// ---- ABERTURA real (mesmo texto da wa-abertura) ----
const editais = await real.pncpNotification.count({ where: { organizationId: org.id, OR: [{ dataEncerramentoProposta: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } }, { dataEncerramentoProposta: null }] } });
const abertura = `Oi! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste — o radar já tem *${editais} editais abertos* agora. Como você acompanha os editais hoje — PNCP direto, outra ferramenta?`;
hist.push({ r: "a", t: abertura });
console.log(`\n🤖 VENDEDOR (abertura):\n   ${abertura}\n`);

const MAX = Number(process.argv[2]) || 15;
let fim = null;

for (let turno = 1; turno <= MAX; turno++) {
  const msgCliente = await buyerReply(hist[hist.length - 1].t);
  if (!msgCliente) { console.log("  (comprador não respondeu — fim)"); break; }
  hist.push({ r: "u", t: msgCliente });
  console.log(`👤 MARCOS: ${msgCliente}\n`);

  const r = await agent.reply({ org, user, journey, numero: "5511999999999", texto: msgCliente }).catch((e) => ({ err: e.message }));
  const L = store.lead;
  if (r?.handoff) {
    console.log(`🤖 VENDEDOR [${L.stage} · ${L.temperatura} ${L.score}/100]:\n   ${r.text}\n`);
    fim = `🏁 HANDOFF — o dono assume. Estágio ${L.stage} · ${L.temperatura} ${L.score}/100`;
    break;
  }
  if (r?.silencio) { fim = "🔇 vendedor em silêncio (handoff anterior)"; break; }
  if (r?.limite) { fim = "🚫 limite diário de respostas"; break; }
  if (r?.text) {
    hist.push({ r: "a", t: r.text });
    console.log(`🤖 VENDEDOR [${L.stage} · ${L.temperatura} ${L.score}/100]:\n   ${r.text}\n`);
    if (L.stage === "PERDIDO") { fim = `❌ LEAD PERDIDO — estágio PERDIDO · score ${L.score}`; break; }
  } else {
    console.log(`🤖 VENDEDOR: (sem resposta — ${JSON.stringify(r)})`);
  }
}

console.log(`\n${"=".repeat(60)}`);
console.log(fim ?? `⏱️ limite de ${MAX} turnos`);
console.log("=".repeat(60));
console.log(JSON.stringify({ stage: store.lead?.stage, temp: store.lead?.temperatura, score: store.lead?.score, bant: store.lead?.bant, dores: store.lead?.dores, objecoes: store.lead?.objecoes, resumo: store.lead?.resumo }, null, 1));
await real.$disconnect();
process.exit(0);

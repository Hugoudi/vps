// Teste offline: 10 personas × agente, sem banco (fatos sintéticos)
// Uso: node _test-sales-10-offline.mjs [max_turnos]
import fs from "node:fs";
import { createSalesAgent } from "./scripts/wa-sales-agent.mjs";

for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const KEY = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY;

// Org sintética realista (PME em trial)
const ORG = {
  id: "org-offline", name: "PAPELARIA CENTRAL LTDA",
  status: "TRIAL",
  trialEndsAt: new Date(Date.now() + 5 * 864e5), // 5 dias de trial
};
const USER = { id: null, name: "Rosa", email: "rosa@papelaria.com.br" };
const JOURNEY = {
  edital: JSON.stringify({ orgao: "PREFEITURA MUNICIPAL DE MARACANAÚ", objeto: "Aquisição de material de escritório", prazo: new Date(Date.now() + 9 * 864e5).toISOString() }),
  stepsDone: JSON.stringify({ view: true }),
};

const PERSONAS = [
  { nome: "DONA DE PAPELARIA (MEI)", sys: `Você é a Dona Rosa, 52 anos, papelaria MEI, primeira licitação ganhada por indicação. Desconfiada mas simpática, mensagens curtas com erros ocasionais. MEDO: "e se eu ganhar e não entregar?".` },
  { nome: "DONO DE LIMPEZA (Comprasnet manual)", sys: `Você é o Seu Antônio, limpeza terceirizada, 20 anos. Usa Comprasnet manual, desconfia de IA ("inventa coisa"), um pouco rude se insistirem.` },
  { nome: "SECRETÁRIA (não decide)", sys: `Você é a Juliana, secretária do Dr. Paulo (distribuidora material médico). Não decide compra — passa pro chefe. Educada, toda decisão é "vou confirmar com o doutor".` },
  { nome: "EMPRESA DE TI (técnico)", sys: `Você é o Felipe, sócio de TI vendendo licitações de software. Pergunta detalhes técnicos (OCR, API, LGPD). Exigente com prova — se enrolarem, desliga.` },
  { nome: "TRIAL VENCIDO (2ª chance)", sys: `Você é a Carla, confecção que vende pra prefeitura. Trial acabou sem usar, recebeu contato de novo. Ocupada, meio irritada. Só volta se mostrar valor na hora.` },
  { nome: "DESCONFIADO (acha golpe)", sys: `Você é o Roberto, gráfica. Mensagem de número desconhecido — desconfia de golpe. Pergunta "quem são? como conseguiram meu número?". Se evasivo, bloqueia.` },
  { nome: "PREÇO SENSÍVEL (micro)", sys: `Você é a Luciana, cosméticos artesanais, faturamento apertado. R$197 pesa. Vai pedir desconto e comparar com grátis, mas tem necessidade real.` },
  { nome: "ASSESSOR MULTI-CNPJ", sys: `Você é o Marcos, assessoria com 15 CNPJs de clientes. Multi-CNPJ não existe → você é honesto e sai. Testa se o vendedor mente.` },
  { nome: "ENTUSIASTA (pronto)", sys: `Você é o André, material construção. Perdeu 3 editais por erro de documentação. Quando mostrar que IA lê edital, decide rápido — "como pago?".` },
  { nome: "OCUPADO (3 palavras)", sys: `Você é o Jorge, distribuidora. Responde com pressa: "oi", "quanto?", "manda link", "depois vejo". Some se pedirem texto longo.` },
];

async function buyerReply(persona, hist, last) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: "gpt-4o-mini", temperature: 0.8, max_tokens: 140,
      messages: [
        { role: "system", content: persona.sys },
        ...hist.map((h) => ({ role: h.r === "u" ? "assistant" : "user", content: h.t })),
        { role: "user", content: last },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await r.json();
  return (j.choices?.[0]?.message?.content || "").trim();
}

const MAX = Number(process.argv[2]) || 8;
const resultados = [];

for (const p of PERSONAS) {
  console.log(`\n${"═".repeat(66)}\n🧪 ${p.nome}\n${"═".repeat(66)}`);
  const store = { lead: null };
  const prisma = {
    waSalesLead: {
      upsert: async ({ create }) => (store.lead ??= { id: "t", stage: "CONEXAO", ...create }),
      update: async ({ data }) => (store.lead = { ...store.lead, ...data }),
    },
    funnelEvent: { create: async () => {} },
    pncpKeyword: { findMany: async () => [{ keyword: "material de escritório" }, { keyword: "papelaria" }] },
    aiUsageLog: { count: async () => 2 },
    bid: { count: async () => 1 },
    proposal: { count: async () => 0 },
    pncpNotification: {
      groupBy: async () => [{ keyword: "material de escritório" }, { keyword: "papelaria" }],
      count: async () => 14,
    },
  };
  const agente = createSalesAgent({ prisma, openaiKey: KEY, ntfy: async () => {} });

  const hist = [];
  const abertura = `Oi! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste — o radar já achou 14 editais abertos pro seu nicho. Como você acompanha os editais hoje?`;
  hist.push({ r: "a", t: abertura });
  console.log(`\n🤖 VENDEDOR: ${abertura}\n`);

  let fim = "limite de turnos";
  for (let t = 1; t <= MAX; t++) {
    const msg = await buyerReply(p, hist, hist[hist.length - 1].t);
    if (!msg) { fim = "cliente sumiu"; break; }
    hist.push({ r: "u", t: msg });
    console.log(`👤 CLIENTE: ${msg}\n`);
    const r = await agente.reply({ org: ORG, user: USER, journey: JOURNEY, numero: "5511999999999", texto: msg }).catch((e) => ({ err: e.message }));
    const L = store.lead;
    if (r?.handoff) { console.log(`🤖 → FECHOU/HANDOFF:\n   ${r.text}\n`); fim = `💰 FECHOU · ${L?.stage} ${L?.temperatura} ${L?.score}`; break; }
    if (r?.silencio) { fim = "🔇 silêncio"; break; }
    if (r?.limite) { fim = "🚫 limite IA"; break; }
    if (r?.text) {
      hist.push({ r: "a", t: r.text });
      console.log(`🤖 VENDEDOR [${L?.stage} · ${L?.temperatura} ${L?.score}]:\n   ${r.text}\n`);
      if (L?.stage === "PERDIDO") { fim = `❌ PERDIDO · ${L?.score}`; break; }
    } else console.log(`🤖 VENDEDOR: (sem resposta)\n`);
  }
  console.log(`🏁 ${fim} | score=${store.lead?.score} bant=${JSON.stringify(store.lead?.bant)}`);
  resultados.push({ p: p.nome, fim, score: store.lead?.score });
}

console.log(`\n${"═".repeat(66)}\n📊 PLACAR\n${"═".repeat(66)}`);
for (const r of resultados) console.log(`${r.fim.padEnd(40)} | ${r.p}`);
process.exit(0);

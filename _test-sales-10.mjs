// Teste de estresse: 10 personas reais × agente de vendas
// Uso: node _test-sales-10.mjs [max_turnos_por_persona]
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { createSalesAgent } from "./scripts/wa-sales-agent.mjs";

for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const KEY = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY;
const real = new PrismaClient();

const journey = await real.whatsJourney.findFirst({
  where: {
    organization: {
      OR: [
        { status: "TRIAL" },
        { status: "SUSPENDED", trialEndsAt: { gte: new Date(Date.now() - 45 * 864e5) } },
      ],
    },
  },
  orderBy: { organization: { trialEndsAt: "desc" } },
  include: { organization: true },
});
const org = journey.organization;
const user = { id: null, name: null };
console.log(`Org de teste: ${org.name} (status=${org.status})\n`);

const ntfyLog = [];
const agent = createSalesAgent({
  prisma: real, openaiKey: KEY,
  ntfy: async (txt, title) => { ntfyLog.push(`[${title}] ${txt.split("\n")[0]}`); },
});

// ── 10 PERSONAS ──────────────────────────────────────────────────────────
const PERSONAS = [
  {
    nome: "DONA DE PAPELARIA (MEI, primeira vez)",
    sys: `Você é a Dona Rosa, 52 anos, dona de papelaria. MEI, primeira vez que entra em licitação — ganhou um pregão pequeno mês passado por indicação. Sabe pouco de tecnologia, escreve com erros de digitação ocasionais, mensagens curtas. Está no trial por curiosidade. MEDO: "e se eu ganhar e não conseguir entregar?". Tom: desconfiado mas simpático. Respostas de 1-2 linhas.`,
  },
  {
    nome: "DONO DE LIMPEZA (usa Comprasnet manual)",
    sys: `Você é o Seu Antônio, dono de empresa de limpeza terceirizada, 20 anos de mercado. Disputa editais há anos pelo Comprasnet manual — acha que "sempre deu certo". Desconfiado de IA ("isso aí inventa coisa"). Orgulhoso do processo próprio. Mensagens diretas, um pouco rudes se insistirem.`,
  },
  {
    nome: "SECRETÁRIA (não decide)",
    sys: `Você é a Juliana, secretária do Dr. Paulo, dono de distribuidora de material médico. O Dr. Paulo se cadastrou no teste mas não usa WhatsApp pra trabalho — ele te mandou responder. Você não decide compras; seu papel é passar informação pro chefe. Responde educada, mas toda decisão é "vou confirmar com o doutor".`,
  },
  {
    nome: "EMPRESA DE TI (nichos técnico)",
    sys: `Você é o Felipe, sócio de empresa de TI que vende licitações de software/suporte. Conhece tecnologia bem — pergunta detalhes técnicos (API, integração, LGPD). Já testou ferramenta de edital que "não lia PDF escaneado direito". Exigente com prova. Se a IA falhar no técnico, desliga.`,
  },
  {
    nome: "TRIAL VENCIDO (segunda chance)",
    sys: `Você é a Carla, dona de confecção que vende pra prefeitura. Fez o trial há uns dias, não achou nada útil, deixou pra lá. Recebeu email/WhatsApp de novo. Está ocupada, meio irritada com "mais uma ferramenta". Só volta se a conversa for muito direta e mostrar valor na hora.`,
  },
  {
    nome: "DESCONFIADO (acha golpe)",
    sys: `Você é o Roberto, dono de gráfica. Recebeu abordagem comercial no WhatsApp de número desconhecido — desconfia que seja golpe/phishing. Pergunta logo "quem são vocês? como conseguiram meu número?". Se a resposta for evasiva ou pedir dados, você bloqueia. Cético total.`,
  },
  {
    nome: "PREÇO SENSÍVEL (microempresa)",
    sys: `Você é a Luciana, microempreendedora de cosméticos artesanais. Fatura pouco com licitação (editais pequenos). R$197/mês parece uma fortuna pra você — seu faturamento é apertado. Vai resistir muito ao preço, pedir desconto, comparar com grátis. Mas tem necessidade real de achar editais.`,
  },
  {
    nome: "ASSESSOR MULTI-CNPJ (perfil ruim)",
    sys: `Você é o Marcos, assessoria de licitações que gerencia 15 CNPJs de clientes. Precisa de multi-CNPJ — a conta por empresa não serve. Você é honesto: se não serve, diz que não serve e sai. Testa se o vendedor mente pra te vender.`,
  },
  {
    nome: "ENTUSIASTA (pronto pra comprar)",
    sys: `Você é o André, dono de empresa de materiais de construção. Perdeu 3 editais ano passado por erro de documentação. Quer resolver ISSO. Quando o vendedor mostrar que a IA lê o edital e aponta risco, você decide rápido — "como pago?". Entusiasmado, sem paciência pra enrolação.`,
  },
  {
    nome: "OCUPADO (respostas de 3 palavras)",
    sys: `Você é o Jorge, dono de distribuidora. Está o dia inteiro rodando. Responde no zap com pressa: "oi", "tá", "manda o link", "quanto?", "depois vejo". Se a conversa exigir texto longo, ele some. Só avança se for direto ao ponto. Impaciente mas educado.`,
  },
];

async function buyerReply(persona, hist, lastAgentMsg) {
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: "gpt-4o-mini", temperature: 0.8, max_tokens: 140,
      messages: [
        { role: "system", content: persona.sys },
        ...hist.map((h) => ({ role: h.r === "u" ? "assistant" : "user", content: h.t })),
        { role: "user", content: lastAgentMsg },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await r.json();
  return (j.choices?.[0]?.message?.content || "").trim();
}

const MAX = Number(process.argv[2]) || 10;
const resultados = [];

for (const p of PERSONAS) {
  console.log(`\n${"═".repeat(70)}\n🧪 PERSONA: ${p.nome}\n${"═".repeat(70)}`);

  // lead store isolado por persona
  const store = { lead: null };
  const prisma = new Proxy(real, {
    get(t, k) {
      if (k === "waSalesLead") return {
        upsert: async ({ create }) => (store.lead ??= { id: "test", ...create }),
        update: async ({ data }) => (store.lead = { ...store.lead, ...data }),
      };
      if (k === "funnelEvent") return { create: async () => {} };
      return t[k];
    },
  });
  const agente = createSalesAgent({ prisma, openaiKey: KEY, ntfy: async () => {} });

  const hist = [];
  const abertura = `Oi! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste — o radar já achou editais abertos pro seu nicho. Como você acompanha os editais hoje?`;
  hist.push({ r: "a", t: abertura });
  console.log(`\n🤖 VENDEDOR: ${abertura}\n`);

  let fim = "limite de turnos";
  let linkEnviado = false;
  for (let turno = 1; turno <= MAX; turno++) {
    const msg = await buyerReply(p, hist, hist[hist.length - 1].t);
    if (!msg) { fim = "cliente não respondeu"; break; }
    hist.push({ r: "u", t: msg });
    console.log(`👤 CLIENTE: ${msg}\n`);

    const r = await agente.reply({ org, user, journey, numero: "5511999999999", texto: msg }).catch((e) => ({ err: e.message }));
    const L = store.lead;
    if (r?.handoff) {
      console.log(`🤖 VENDEDOR → FECHOU/HANDOFF:\n   ${r.text}\n`);
      fim = `💰 FECHOU — ${L?.stage} · ${L?.temperatura} ${L?.score}`;
      break;
    }
    if (r?.silencio) { fim = "🔇 silêncio"; break; }
    if (r?.limite) { fim = "🚫 limite IA"; break; }
    if (r?.text) {
      hist.push({ r: "a", t: r.text });
      const mandouLink = /\{\{MAGIC:\/checkout\//.test(r.text) || /liciteagora\.com\.br\/checkout/.test(r.text);
      console.log(`🤖 VENDEDOR [${L?.stage} · ${L?.temperatura} ${L?.score}]:\n   ${r.text}${mandouLink ? "  💳 LINK DE CHECKOUT ENVIADO" : ""}\n`);
      if (mandouLink) linkEnviado = true;
      if (L?.stage === "PERDIDO") { fim = `❌ PERDIDO — score ${L?.score}`; break; }
    } else {
      console.log(`🤖 VENDEDOR: (sem resposta)\n`);
    }
  }

  const resultadoFinal = linkEnviado && !fim.startsWith("💰") ? `💰 LINK ENVIADO (${fim})` : fim;
  console.log(`\n🏁 RESULTADO: ${resultadoFinal} | stage=${store.lead?.stage} temp=${store.lead?.temperatura} score=${store.lead?.score} bant=${JSON.stringify(store.lead?.bant)}`);
  resultados.push({ persona: p.nome, fim: resultadoFinal, score: store.lead?.score, stage: store.lead?.stage, temp: store.lead?.temperatura });
}

console.log(`\n\n${"═".repeat(70)}\n📊 PLACAR FINAL\n${"═".repeat(70)}`);
for (const r of resultados) {
  console.log(`${r.fim.padEnd(45)} | ${r.persona}`);
}
await real.$disconnect();
process.exit(0);

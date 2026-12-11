// Simulação: usuário que ENTROU na plataforma, não entendeu nada e travou.
// O agente de vendas o procura; ele precisa ser GUIADO até o valor.
// Console respeitado: se o comprador digitar comando (*editais*, *ler*...),
// o console assume a resposta (como em produção), não o agente.
// Uso: node _test-sales-perdido.mjs <org1> <org2> [max_turnos]
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { createSalesAgent } from "./scripts/wa-sales-agent.mjs";

for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const KEY = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY;
const real = new PrismaClient();
const MAX = Number(process.argv[4]) || 14;

let store = { lead: null };
const prisma = new Proxy(real, {
  get(t, k) {
    if (k === "waSalesLead") return {
      upsert: async ({ create }) => (store.lead ??= { id: "perdido", ...create }),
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

function persona(org, kws, abertos, dias) {
  const nicho = kws.slice(0, 4).join(", ");
  return `Você é o responsável pela empresa "${org.name}", PME que disputa licitações no nicho: ${nicho}.

O QUE ACONTECEU COM VOCÊ:
- Recebeu email de divulgação do LiciteAgora, abriu várias vezes, clicou em "começar" e entrou na plataforma.
- Viu um monte de menus e telas, não entendeu o que fazer, e SAIU sem fazer nada. Hoje você não lembra direito o que a plataforma faz.
- Seu trial ${dias !== null && dias <= 1 ? "VENCE AMANHÃ" : dias !== null && dias <= 0 ? "JÁ EXPIROU" : `termina em ${dias} dias`}.
- Você não é resistente a pagar — você só está TRAVADO. Se alguém te guiar passo a passo e mostrar resultado real, você segue.

SUA PERSONALIDADE:
- Confuso e sem paciência pra ferramenta complicada: quando alguém fala "configura o radar", você trava.
- Escreve no WhatsApp curto e direto (1-2 linhas), às vezes pergunta o óbvio ("onde eu clico?", "o que é isso?").
- Se o agente de vendas te mandar digitar um comando (*editais*, *ler*...), você digita — e aí VOCÊ VÊ o resultado real da plataforma (o console responde, não o vendedor).
- Se a plataforma mostrar coisa útil pro seu nicho, você esquenta e pode querer assinar o plano de R$197.
- NUNCA mais de 3 linhas por mensagem.`;
}

// resposta simulada do console quando o comprador digita comando real
function consoleStub(msg) {
  const n = msg.toLowerCase().trim().replace(/\*/g, "").replace(/\s+/g, " ");
  if (/^editais/.test(n)) return "📋 *Editais abertos* — escolha o estado:\n1️⃣ São Paulo\n2️⃣ Goiás\n3️⃣ Rondônia\n... (27 UFs)\nDepois o nicho e o edital.";
  if (/^(ler|ler edital|analisar)/.test(n)) return "🤖 Análise IA do edital: resumo executivo, exigências, riscos de desclassificação e itens extraídos. (demo — no real leva ~30s)";
  if (/^itens/.test(n)) return "📦 Itens do edital: quantidades e valores unitários por item.";
  if (/^(baixar|pdf)/.test(n)) return "📄 Baixando o PDF do edital...";
  if (/^(proposta|montar)/.test(n)) return "📝 Proposta montada em PDF a partir do edital.";
  if (/^(menu|voltar|inicio|sair)/.test(n)) return "🏠 Menu principal: *editais* · *conta* · *ajuda*";
  return null;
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

const alvos = process.argv.slice(2, 4);
const orgs = await real.organization.findMany({
  where: { status: { in: ["TRIAL", "SUSPENDED"] } },
  include: { user: { select: { id: true, name: true, whatsappNumber: true } }, whatsJourney: true },
  orderBy: { trialEndsAt: "asc" },
});
const escolhidos = alvos.length ? orgs.filter((o) => alvos.some((a) => o.name.toLowerCase().includes(a.toLowerCase()))) : orgs.slice(0, 2);

const placar = [];
for (const org of escolhidos) {
  const dias = org.trialEndsAt ? Math.ceil((new Date(org.trialEndsAt) - Date.now()) / 864e5) : null;
  const kws = (await real.pncpKeyword.findMany({ where: { organizationId: org.id }, select: { keyword: true }, take: 8 })).map((k) => k.keyword);
  const journey = org.whatsJourney;
  const user = org.user[0] || { id: null, name: "Usuário" };

  console.log(`\n${"█".repeat(66)}`);
  console.log(`█ ${org.name} — trial ${dias}d · nicho: ${kws.slice(0, 3).join(", ")}`);
  console.log(`${"█".repeat(66)}`);

  store = { lead: null };
  const hist = [];
  const abertura = `Oi! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste esses dias — o radar já tem editais abertos pro seu nicho. Sei que a plataforma pode parecer confusa no começo — me conta, o que você tentou fazer por lá?`;
  hist.push({ r: "a", t: abertura });
  console.log(`\n🤖 AGENTE (abertura):\n   ${abertura}\n`);

  const bSys = persona(org, kws, 0, dias);
  let fim = "⏱️ limite de turnos";
  for (let t = 1; t <= MAX; t++) {
    const msg = await buyerReply(bSys, hist);
    if (!msg) break;
    hist.push({ r: "u", t: msg });
    console.log(`👤 CLIENTE: ${msg}\n`);

    // se digitou comando do console → o console responde (produção real)
    const stub = consoleStub(msg);
    if (stub) {
      hist.push({ r: "a", t: stub });
      console.log(`⚙️  CONSOLE: ${stub.split("\n")[0]}\n`);
      continue;
    }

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
  placar.push({ org: org.name, fim, score: L?.score, temp: L?.temperatura });
}

console.log(`\n${"=".repeat(66)}\nPLACAR\n${"=".repeat(66)}`);
for (const p of placar) console.log(`  ${p.org.slice(0, 42).padEnd(42)} ${String(p.temp).padEnd(6)} ${p.fim}`);
await real.$disconnect();
process.exit(0);

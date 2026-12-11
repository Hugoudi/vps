#!/usr/bin/env node
/**
 * Spear (Receita Previsível) — abertura de conversa do agente de vendas com
 * trials que têm WhatsApp cadastrado. Estilo Cold Calling 2.0: mensagem curta,
 * um fato real da conta, uma pergunta. A conversa continua com o agente
 * (wa-sales-agent.mjs) quando o cliente responde.
 *
 *   node scripts/wa-abertura.mjs          # envia de verdade (jitter 30-90s)
 *   node scripts/wa-abertura.mjs --dry    # só mostra o que mandaria
 */
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";

for (const f of [".env.vercel-prod", ".env", "wa-evolution/.env"]) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const EVO = (process.env.EVO_API_URL || "http://localhost:8080").replace(/\/$/, "");
const KEY = process.env.EVO_API_KEY || "";
const INST = process.env.EVO_INSTANCE || "liciteagora";
const DRY = process.argv.includes("--dry");
const prisma = new PrismaClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Número que a gente FALA tem que ser verificável: só edital com prazo de
// proposta aberto. null = sem data registrada — não dá pra afirmar que está
// aberto (boa parte é empenho/aviso, não disputa). Listar tudo é ok, afirmar não.
const abertoWhere = () => ({ dataEncerramentoProposta: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } });

const semAcento = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
const GENERICOS = new Set(["usuario", "user", "teste", "admin"]);
const nomeOk = (n) => { const p = (n || "").trim().split(" ")[0]; return GENERICOS.has(semAcento(p).toLowerCase()) ? "" : p; };
const titulo = (s) => (s || "").toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, p, c) => p + c.toUpperCase()).replace(/\b(De|Da|Do|E|Com|Em)\b/g, (c) => c.toLowerCase());
// mesma regra do normalizeWaNumber do service — número que não casa é pulado
const numeroEvo = (raw) => {
  const d = (raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  const local = d.startsWith("55") ? d.slice(2) : d;
  if (local.length === 11 && local[2] === "9") return "55" + local;
  if (local.length === 10 && /[6-9]/.test(local[2])) return "55" + local;
  return null;
};

const msgAbertura = ({ nome, org, editais, diasTrial }) => {
  const empresa = titulo(org.name);
  const fato = editais > 0
    ? `o radar da ${empresa} já tem *${editais} editais abertos* agora`
    : `o radar da ${empresa} já está configurado`;
  // Trial expirado: abordagem de segunda chance — o radar não parou de captar
  if (diasTrial !== null && diasTrial <= 0) {
    if (editais === 0) {
      return `Oi${nome ? ` ${nome}` : ""}! Aqui é da equipe LiciteAgora 👋 Seu teste terminou faz uns dias. O radar continuou captando, mas quase nada bateu com o seu nicho — provavelmente as palavras-chave precisam de ajuste. Se quiser, eu ajusto com você por aqui e a gente vê a melhor forma de reativar sua conta.`;
    }
    return `Oi${nome ? ` ${nome}` : ""}! Aqui é da equipe LiciteAgora 👋 Seu teste terminou faz uns dias, mas o radar não parou: o radar da ${empresa} tem *${editais} editais abertos* no seu nicho agora. Se quiser voltar a acompanhar, me diz — a gente vê a melhor forma de reativar sua conta.`;
  }
  const prazo = diasTrial !== null && diasTrial > 0 ? ` Seu teste tem mais ${diasTrial} dia${diasTrial > 1 ? "s" : ""}.` : "";
  if (editais === 0) {
    return `Oi${nome ? ` ${nome}` : ""}! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste. O radar está configurado, mas quase nada está batendo com o seu nicho — acho que dá pra ajustar melhor as palavras-chave. Posso te ajudar com isso por aqui?`;
  }
  // Eles já disputam — vieram da prospecção por empenhos/atas. Pergunta de
  // Situação (SPIN): como acompanha hoje, não SE acompanha.
  return `Oi${nome ? ` ${nome}` : ""}! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste — ${fato}.${prazo} Como você acompanha os editais hoje — PNCP direto, outra ferramenta?`;
};

async function main() {
  const orgs = await prisma.organization.findMany({
    where: {
      OR: [
        { status: "TRIAL" },
        // segunda chance: trial expirado há até 45 dias
        { status: "SUSPENDED", trialEndsAt: { gte: new Date(Date.now() - 45 * 864e5) } },
      ],
    },
    select: {
      id: true, name: true, status: true, trialEndsAt: true,
      user: { select: { name: true, whatsappNumber: true } },
      whatsJourney: { select: { status: true } },
    },
  });
  const alvos = orgs
    .map((org) => ({ org, u: org.user.find((x) => x.whatsappNumber) }))
    .filter(({ org, u }) => u && org.whatsJourney?.status !== "closed");

  console.log(`${orgs.length} orgs elegíveis (TRIAL + SUSPENDED ≤45d) · ${alvos.length} com WhatsApp\n`);
  if (!alvos.length) { await prisma.$disconnect(); return; }

  for (const { org, u } of alvos) {
    const numero = numeroEvo(u.whatsappNumber);
    if (!numero) {
      console.log(`· ${org.name}: número "${u.whatsappNumber}" não é celular válido — pulando`);
      continue;
    }
    // já conversou com o agente? não reabre
    const lead = await prisma.waSalesLead.findUnique({ where: { organizationId: org.id } });
    if (lead?.history?.length || lead?.stage === "HANDOFF") {
      console.log(`· ${org.name}: já tem conversa (${lead.stage}) — pulando`);
      continue;
    }
    // conta só o que casa com keywords ATIVAS — matches de keywords desativadas
    // (lixo antigo tipo "serviços"/"para") não são "editais do nicho dela"
    const ativas = (await prisma.pncpKeyword.findMany({ where: { organizationId: org.id, isActive: true }, select: { keyword: true } }))
      .map((k) => semAcento(k.keyword.toLowerCase()));
    const distintas = (await prisma.pncpNotification.groupBy({ by: ["keyword"], where: { organizationId: org.id } }))
      .map((g) => g.keyword).filter(Boolean);
    const casam = distintas.filter((k) => ativas.includes(semAcento(k.toLowerCase())));
    const editais = casam.length
      ? await prisma.pncpNotification.count({ where: { organizationId: org.id, keyword: { in: casam }, ...abertoWhere() } })
      : 0;
    const diasTrial = org.trialEndsAt ? Math.ceil((new Date(org.trialEndsAt) - Date.now()) / 864e5) : null;
    const texto = msgAbertura({ nome: nomeOk(u.name), org, editais, diasTrial });
    console.log(`→ ${org.name} (${numero}):\n${texto}\n`);
    if (DRY) continue;

    const res = await fetch(`${EVO}/message/sendText/${INST}`, {
      method: "POST",
      headers: { apikey: KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ number: numero, text: texto, delay: 1200 }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.log(`  ✗ Evolution: ${res.status} ${(await res.text().catch(() => "")).slice(0, 120)}`);
      continue;
    }
    // a abertura entra no histórico — o agente continua de onde ela parou
    await prisma.waSalesLead.upsert({
      where: { organizationId: org.id },
      create: { organizationId: org.id, numero, history: [{ r: "a", t: texto, at: Date.now() }] },
      update: { numero, history: [{ r: "a", t: texto, at: Date.now() }] },
    });
    console.log("  ✓ enviada\n");
    await sleep(30_000 + Math.random() * 60_000); // jitter humano
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e.message); process.exit(1); });

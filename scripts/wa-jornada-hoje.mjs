#!/usr/bin/env node
/**
 * Lote diário da jornada WhatsApp.
 *
 *   node scripts/wa-jornada-hoje.mjs            → lista mensagens pendentes
 *                                                 com link wa.me pronto
 *   node scripts/wa-jornada-hoje.mjs --done     → marca todas as pendentes
 *                                                 como enviadas (após clicar)
 *   node scripts/wa-jornada-hoje.mjs --mark <busca> <resultado>
 *       resultado: enviou | nao_enviou | checkout_retomada
 *       → registra resposta, encerra/encaminha a jornada e gera a
 *         mensagem de follow-up (checkout ou pergunta de atendente)
 *
 * <busca> casa com nome da empresa, email ou telefone do usuário.
 */
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";

// env: .env.vercel-prod primeiro, .env como fallback
for (const f of [".env.vercel-prod", ".env"]) {
  if (!fs.existsSync(f)) continue;
  for (const l of fs.readFileSync(f, "utf8").split("\n")) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"\n]+)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const fmtData = (d) => d?.toLocaleDateString?.("pt-BR") ?? "—";

async function lote() {
  const msgs = await prisma.whatsJourneyMessage.findMany({
    where: { sentAt: null },
    orderBy: { createdAt: "asc" },
    include: {
      journey: {
        include: {
          organization: {
            include: { user: { orderBy: { createdAt: "asc" }, take: 1 } },
          },
        },
      },
    },
  });
  if (!msgs.length) {
    console.log("Nenhuma mensagem pendente — cron ainda não gerou ou tudo enviado.");
    return msgs;
  }
  console.log(`\n════ JORNADA WA — ${msgs.length} mensagens pendentes ════\n`);
  msgs.forEach((m, i) => {
    const o = m.journey.organization;
    const u = o.user[0];
    const ed = m.journey.edital ? JSON.parse(m.journey.edital) : null;
    console.log(`[${i + 1}] ${o.name} · passo ${m.step} (${m.kind})`);
    console.log(`    usuário: ${u?.name ?? "—"} · ${u?.whatsappNumber ?? "sem zap"} · trial até ${fmtData(o.trialEndsAt)}`);
    if (ed) console.log(`    edital: ${ed.orgao} · prazo ${ed.prazo ? new Date(ed.prazo).toLocaleDateString("pt-BR") : "—"} · ${ed.portal}`);
    console.log(`    LINK: ${m.waLink ?? "(sem número válido)"}`);
    console.log(`    MSG: ${m.text.replace(/\n/g, " ")}`);
    console.log("");
  });
  return msgs;
}

async function done() {
  const msgs = await lote();
  if (!msgs.length) return;
  const ids = msgs.map((m) => m.id);
  const r = await prisma.whatsJourneyMessage.updateMany({
    where: { id: { in: ids } },
    data: { sentAt: new Date() },
  });
  console.log(`✔ ${r.count} mensagens marcadas como enviadas.`);
}

async function mark(busca, outcome) {
  if (!busca || !outcome) {
    console.log("Uso: --mark <empresa|email|telefone> <enviou|nao_enviou|checkout_retomada>");
    process.exit(1);
  }
  const j = await prisma.whatsJourney.findFirst({
    where: {
      status: { in: ["active", "attendant"] },
      OR: [
        { organization: { name: { contains: busca, mode: "insensitive" } } },
        { organization: { user: { some: { email: { contains: busca, mode: "insensitive" } } } } },
        { organization: { user: { some: { whatsappNumber: { contains: busca.replace(/\D/g, "") } } } } },
      ],
    },
    include: { organization: { include: { user: { orderBy: { createdAt: "asc" }, take: 1 } } } },
  });
  if (!j) {
    console.log(`Jornada não encontrada para "${busca}".`);
    process.exit(1);
  }
  const u = j.organization.user[0];
  const ed = j.edital ? JSON.parse(j.edital) : null;
  const ctx = { nome: u?.name ?? j.organization.name, ed, trialEndsAt: j.organization.trialEndsAt, faixa: null };

  // script roda em node puro — mesmos textos de lib/wa-journey.ts buildOutcomeMessage
  const checkout = "https://liciteagora.com.br/checkout/professional";
  const trialTxt = ctx.trialEndsAt ? ` termina dia ${ctx.trialEndsAt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}` : " está perto do fim";
  const rawNome = (ctx.nome ?? "").trim();
  const primeiro = /^usu[aá]rio$/i.test(rawNome) ? "" : rawNome.split(/\s+/)[0] || "";
  const voc = primeiro ? `, ${primeiro}` : "";
  const text =
    outcome === "enviou"
      ? `Ótimo${voc}! 🎉 Agora é esperar o resultado. Enquanto isso, seu acesso${trialTxt} — quer continuar recebendo os editais do seu nicho? Te libero por R$197/mês: ${checkout}`
      : outcome === "checkout_retomada"
        ? `${primeiro ? primeiro + ", " : ""}vi que você começou a assinatura e não finalizou — travou em alguma coisa? Se foi o pagamento, te passo o link direto: ${checkout}`
        : `Sem problema${voc} — me conta o que faltou? Tempo, documento, ou travou em alguma tela?`;

  const novoStatus = outcome === "nao_enviou" ? "attendant" : outcome === "enviou" || outcome === "checkout_retomada" ? "active" : j.status;
  await prisma.whatsJourney.update({
    where: { id: j.id },
    data: { outcome, status: novoStatus, repliedAt: new Date() },
  });
  const link = u?.whatsappNumber
    ? `https://wa.me/${u.whatsappNumber.replace(/\D/g, "").replace(/^(?!55)/, "55")}?text=${encodeURIComponent(text)}`
    : null;
  await prisma.whatsJourneyMessage.create({
    data: { journeyId: j.id, step: 9, kind: `reply_${outcome}`, text, waLink: link },
  });
  console.log(`\n✔ ${j.organization.name}: resposta "${outcome}" registrada.`);
  console.log(`   status → ${novoStatus}`);
  console.log(`   ENVIAR FOLLOW-UP: ${link ?? "(sem número)"}`);
  console.log(`   MSG: ${text}\n`);
}

const main = args[0] === "--done" ? done : args[0] === "--mark" ? () => mark(args[1], args[2]) : lote;
await main();
await prisma.$disconnect();

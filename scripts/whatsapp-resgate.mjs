/**
 * Lista de resgate WhatsApp — gera links wa.me prontos pra clicar.
 *
 * Puxa usuários SUSPENDED com whatsappNumber, exclui quem está em
 * EmailOptOut (qualquer source — opt-out é lei global), e imprime os
 * links com a mensagem de resgate personalizada por contato.
 *
 *   node scripts/whatsapp-resgate.mjs           # lista no terminal
 *   node scripts/whatsapp-resgate.mjs --md      # saída em markdown (p/ colar)
 *   node scripts/whatsapp-resgate.mjs --fixos   # inclui fixos (só ligação)
 *
 * Mensagem: variante "win-back" com oferta de +7 dias de acesso.
 * O reativar-7-dias acontece depois do "topo" — via script separado.
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const MD = process.argv.includes("--md");
const FIXOS = process.argv.includes("--fixos");

/** Normaliza número BR pra wa.me. Retorna {wa, fixo, aviso} */
function normalizar(raw) {
  // Alguns cadastros trazem "(42) 9949-9010 / (0000) 0000-0000" — fica o 1º
  const primeiro = (raw ?? "").split("/")[0];
  const d = primeiro.replace(/\D/g, "");
  if (!d || d.length < 10) return { wa: null, fixo: false, aviso: "sem número" };
  const local = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
  const ddd = local.slice(0, 2);
  const num = local.slice(2);
  if (num.length === 9) return { wa: `55${ddd}${num}`, fixo: false, aviso: null };
  if (num.length === 8) {
    // 8 dígitos começando com 9/8/7 = celular antigo faltando o 9 inicial
    if (/^[987]/.test(num)) return { wa: `55${ddd}9${num}`, fixo: false, aviso: "provável celular — se inválido, tire o 9" };
    return { wa: `55${ddd}${num}`, fixo: true, aviso: "fixo — só ligação" };
  }
  return { wa: `55${local}`, fixo: false, aviso: "formato duvidoso — conferir" };
}

function mensagemResgate(nome, empresa) {
  const primeiro = (nome || "").trim().split(/\s+/)[0];
  const nomeF = primeiro && primeiro.toLowerCase() !== "usuário" ? primeiro : null;
  return [
    `Oi${nomeF ? ` ${nomeF}` : ""}, tudo bem? Aqui é da equipe LiciteAgora.`,
    "",
    `Vi que a ${empresa} se cadastrou com a gente faz uns dias. Passando só pra saber se deu tudo certo 🙂`,
    "",
    "Teve alguma dúvida na plataforma ou algum problema na hora de ativar? Se travou em alguma parte, me fala que eu resolvo com você agora.",
  ].join("\n");
}

const run = async () => {
  const optouts = new Set(
    (await prisma.emailOptOut.findMany({ select: { email: true } })).map((o) => o.email.toLowerCase()),
  );

  const users = await prisma.user.findMany({
    where: {
      whatsappNumber: { not: null },
      organization: { status: "SUSPENDED" },
    },
    select: {
      name: true,
      email: true,
      whatsappNumber: true,
      createdAt: true,
      organization: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const lista = [];
  const fixos = [];
  const pulados = [];

  for (const u of users) {
    if (optouts.has(u.email.toLowerCase())) { pulados.push(u); continue; }
    const { wa, fixo, aviso } = normalizar(u.whatsappNumber);
    const empresa = u.organization?.name ?? "sua empresa";
    const msg = mensagemResgate(u.name, empresa);
    const link = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(msg)}` : null;
    if (fixo || !wa) fixos.push({ ...u, empresa, aviso });
    else lista.push({ ...u, empresa, link, aviso });
  }

  let i = 0;
  for (const c of lista) {
    i++;
    if (MD) {
      console.log(`**${i}. ${c.empresa}** — ${c.whatsappNumber}${c.aviso ? ` ⚠️ ${c.aviso}` : ""}`);
      console.log(`👉 [Abrir conversa](${c.link})\n`);
    } else {
      console.log(`${String(i).padStart(2)}. ${c.empresa} | ${c.name} | ${c.whatsappNumber}${c.aviso ? ` (${c.aviso})` : ""}`);
      console.log(`    ${c.link}`);
    }
  }

  console.log(`\n═══ ${lista.length} contatos clicáveis ═══`);
  if (pulados.length) console.log(`Opt-out (NÃO contatar): ${pulados.map((u) => u.email).join(", ")}`);
  if (FIXOS && fixos.length) {
    console.log(`\n── Fixos (só ligação) ──`);
    fixos.forEach((c) => console.log(`   ${c.whatsappNumber} | ${c.empresa}`));
  }
  if (!MD) console.log(`\n--md  → saída em markdown   ·   --fixos → mostra fixos`);
};

run().finally(() => prisma.$disconnect());

// Disparo BF R$97 — um por vez, com magic link pro checkout Empresarial.
// Uso: node _disparo-bf.cjs [--dry] [--only=email@x.com]
const { PrismaClient } = require("@prisma/client");
const { randomBytes, createHash } = require("crypto");
require("dotenv").config({ path: ".env.vercel-prod" });

const EVO = "http://localhost:8080";
const KEY = "3e3a4fa2db5c95ecdc9c8066d3105e303dc7639a1e17e78c";
const INST = "liciteagora";
const APP = "https://www.liciteagora.com.br";
const DRY = process.argv.includes("--dry");
const ONLY = (process.argv.find(a => a.startsWith("--only=")) || "").split("=")[1];

const p = new PrismaClient();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function normalizePhone(raw) {
  let d = (raw || "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  // celular antigo sem o 9: (DD) 9xxxxxxx (10 dígitos, 3º dígito 9) → insere 9
  if (d.length === 10 && d[2] === "9") d = d.slice(0, 2) + "9" + d.slice(2);
  if (d.length === 11) return "55" + d;
  if (d.length === 10) return "55" + d; // fixo — vai falhar no WhatsApp
  return null;
}

async function magic(email, next) {
  try {
    const u = await p.user.findFirst({ where: { email: email.toLowerCase().trim(), isActive: true }, select: { id: true } });
    if (!u) return `${APP}${next}`;
    const token = randomBytes(32).toString("hex");
    await p.signupToken.create({ data: {
      token: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 7 * 864e5),
      data: { kind: "magic", userId: u.id, email: email.toLowerCase().trim() },
    }});
    const url = new URL(`${APP}/api/auth/magic`);
    url.searchParams.set("token", token);
    url.searchParams.set("e", email.toLowerCase().trim());
    url.searchParams.set("next", next);
    return url.toString();
  } catch { return `${APP}${next}`; }
}

async function send(number, text) {
  const r = await fetch(`${EVO}/message/sendText/${INST}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: KEY },
    body: JSON.stringify({ number, text }),
  });
  return r.json();
}

(async () => {
  const users = await p.user.findMany({
    where: { whatsappNumber: { not: null }, ...(ONLY ? { email: ONLY } : {}) },
    select: { name: true, email: true, whatsappNumber: true, organization: { select: { name: true, status: true } } },
  });
  console.log(`destinatários: ${users.length}${DRY ? " (DRY RUN)" : ""}`);
  let ok = 0, fail = 0;
  for (const [i, u] of users.entries()) {
    const num = normalizePhone(u.whatsappNumber);
    const nome = (u.name || "").split(" ")[0] || "tudo bem";
    const link = await magic(u.email, "/checkout/empresarial");
    const msg = `Oi ${nome}! 🔥

A Black Friday do LiciteAgora tá no ar até 30/11:

*Plano completo* (atas, empenhos, contratos, financeiro — tudo do Empresarial) por *R$97/mês* ou *R$780/ano*.

Seu acesso direto (sem senha):
${link}

Válido só até dia 30. Qualquer dúvida é só responder aqui — Gabriel.`;
    if (!num) { console.log(`[${i + 1}/${users.length}] ${u.email} → número inválido (${u.whatsappNumber})`); fail++; continue; }
    if (DRY) { console.log(`[${i + 1}/${users.length}] ${num} ${u.organization?.status} ${nome}`); continue; }
    try {
      const res = await send(num, msg);
      const okSend = !!(res?.key?.id);
      okSend ? ok++ : fail++;
      console.log(`[${i + 1}/${users.length}] ${num} ${u.organization?.status ?? "?"} → ${okSend ? "OK" : "FALHOU " + JSON.stringify(res).slice(0, 120)}`);
    } catch (e) { fail++; console.log(`[${i + 1}/${users.length}] ${num} → ERRO ${e.message}`); }
    await sleep(20000 + Math.random() * 20000); // 20-40s entre envios
  }
  console.log(`\nFIM: ${ok} enviados · ${fail} falhas`);
  await p.$disconnect();
})();

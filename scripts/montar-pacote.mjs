/**
 * Monta pacote de emails validados por SMTP real, prontos pra disparo.
 *
 *   node scripts/montar-pacote.mjs [--meta=250]
 *
 * Seleção espelha runProspeccaoEnvio: tiers A/B/C, R$1k-500k, sem envio
 * prévio, sem optout, sem CNPJ já em cadência, dedup por email+CNPJ,
 * ordem: Ata > Adesão > Carta > Empenho > Contrato > resto por valor.
 *
 * Cada candidato passa por probe SMTP real (mailbox_exists===true).
 * Saída: scripts/pacote-validado.json com os confirmados.
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { writeFileSync } from "fs";
import { createRequire } from "module";

const req = createRequire(process.cwd() + "/lib/x.js");
const { verifyEmail } = req("./email-verifier/verifyEmail.js");

// Transporte padrão do script: WebSocket 443 (imune a IPv6/5432 quebrado).
// PRISMA_TRANSPORT=tcp força o caminho antigo.
const prisma = process.env.PRISMA_TRANSPORT === "tcp"
  ? new PrismaClient()
  : new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });
const META = parseInt(process.argv.find(a => a.startsWith("--meta="))?.split("=")[1] ?? "250", 10);
const CONC = 6; // probes paralelos — Gmail fecha conexão se abusar
// Ordem provada nos dados (sem 05-09/10): Empenho abre 20,5% e lidera
// cadastros em volume; Contrato converte 14,3% dos opens. Ata abre
// pouco (4,9%) — vira fill, não prioridade.
const TIPO_PRIO = ["Empenho","Contrato (termo inicial)","Termo de Adesão","Carta Contrato","Ata de Registro de Preços"];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function probe(email) {
  try {
    const r = await verifyEmail(email);
    const c = r?.checks ?? {};
    if (c.disposable) return "disposable";
    if (c.catch_all) return "catchall";
    if (c.mailbox_exists === true || c.mailbox_exists === "true") return "ok";
    if (c.mailbox_exists === false || c.mailbox_exists === "false") return "bounce";
    if (!c.mx_found || !c.smtp_connectable) return "bounce";
    return "transient";
  } catch { return "transient"; }
}

async function main() {
  console.log(`═══ PACOTE VALIDADO — meta ${META} confirmados ═══`);

  const [optouts, seqs, jaContatados] = await Promise.all([
    prisma.emailOptOut.findMany({ select: { email: true } }),
    prisma.outreachSequence.findMany({ select: { cnpjFornecedor: true } }),
    // CNPJ já contatado em QUALQUER linha do cache (espelha runProspeccaoEnvio)
    prisma.pncpContratoCache.findMany({
      where: { emailProspeccaoEnviadoEm: { not: null }, cnpjFornecedor: { not: null } },
      select: { cnpjFornecedor: true },
      distinct: ["cnpjFornecedor"],
    }),
  ]);
  const sup = new Set(optouts.map(o => o.email.toLowerCase()));
  const cadencia = new Set([
    ...seqs.map(s => (s.cnpjFornecedor ?? "").replace(/\D/g, "")),
    ...jaContatados.map(s => (s.cnpjFornecedor ?? "").replace(/\D/g, "")),
  ].filter(Boolean));

  // Filtros de qualidade espelhados de runProspeccaoEnvio — sem isso o
  // pacote inclui linhas que o envio pularia (alienação, aditivo etc.)
  const EXCLUIR_OBJETO = ["aliena","comodato","arrendamento","concess","cessão de uso","doação","leilão","termo aditivo","apostila","rescis","prorrog","reajuste","aditamento","locação de imóvel","aluguel de imóvel","locação imóvel"];
  const EXCLUIR_TIPO   = ["aliena","comodato","arrendamento","concess","cess","doação"];

  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: { not: null },
      emailProspeccaoEnviadoEm: null,
      valorGlobal: { gte: 5000, lte: 2000000 },
      OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
      NOT: [
        ...EXCLUIR_OBJETO.map(t => ({ objeto:           { contains: t, mode: "insensitive" } })),
        ...EXCLUIR_TIPO.map(t   => ({ tipoContratoNome: { contains: t, mode: "insensitive" } })),
      ],
    },
    orderBy: { valorGlobal: "desc" },
    select: {
      numeroControlePNCP: true, emailFornecedor: true, pdfEmailExtraido: true,
      cnpjFornecedor: true, nomeFornecedor: true, valorGlobal: true, tipoContratoNome: true,
      objeto: true,
    },
  });
  console.log(`candidatas no cache: ${rows.length}`);

  // dedup por email + por CNPJ (espelha o pipeline)
  const vistoEmail = new Set(), vistoCnpj = new Set();
  const cand = [];
  for (const r of rows) {
    const dest = (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase().trim();
    const cnpj = (r.cnpjFornecedor ?? "").replace(/\D/g, "");
    if (!dest || vistoEmail.has(dest) || sup.has(dest)) continue;
    if (cnpj && (vistoCnpj.has(cnpj) || cadencia.has(cnpj))) continue;
    vistoEmail.add(dest); if (cnpj) vistoCnpj.add(cnpj);
    cand.push({ ...r, _dest: dest });
  }
  // ordem do pipeline: tipo prioritário, depois valor desc
  cand.sort((a, b) => {
    const ia = TIPO_PRIO.indexOf(a.tipoContratoNome), ib = TIPO_PRIO.indexOf(b.tipoContratoNome);
    const pa = ia < 0 ? 99 : ia, pb = ib < 0 ? 99 : ib;
    return pa - pb || (b.valorGlobal ?? 0) - (a.valorGlobal ?? 0);
  });
  console.log(`candidatos únicos p/ probe: ${cand.length}`);

  const pacote = [];
  const stats = { ok: 0, bounce: 0, catchall: 0, disposable: 0, transient: 0 };
  let i = 0;
  const workers = Array.from({ length: CONC }, async () => {
    while (i < cand.length && pacote.length < META) {
      const c = cand[i++];
      const res = await probe(c._dest);
      stats[res] = (stats[res] ?? 0) + 1;
      if (res === "ok") {
        pacote.push({
          numeroControlePNCP: c.numeroControlePNCP,
          email: c._dest, nome: c.nomeFornecedor,
          valor: c.valorGlobal, tipo: c.tipoContratoNome,
        });
        if (pacote.length % 25 === 0) console.log(`   ${pacote.length}/${META} confirmados...`);
      } else if (res === "bounce" || res === "catchall" || res === "disposable") {
        await prisma.emailOptOut.upsert({
          where: { email: c._dest },
          create: { email: c._dest, source: res === "bounce" ? "bounce" : res, reason: `smtp_${res}` },
          update: { source: res === "bounce" ? "bounce" : res, reason: `smtp_${res}` },
        }).catch(() => {});
      }
      await sleep(150); // respiro entre probes no mesmo worker
    }
  });
  await Promise.all(workers);

  writeFileSync("scripts/pacote-validado.json", JSON.stringify(pacote, null, 1));
  console.log(`\n═══ PACOTE: ${pacote.length} confirmados ═══`);
  console.log(`probe: ${stats.ok} ok · ${stats.bounce ?? 0} bounce · ${stats.catchall ?? 0} catchall · ${stats.disposable ?? 0} disposable · ${stats.transient ?? 0} transient`);
  await prisma.$disconnect();
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });

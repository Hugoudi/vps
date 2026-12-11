/**
 * Enriquecimento do pool FORA do PncpContratoCache:
 * CNPJs que só existem em PncpContractDetail (sem linha no cache).
 * Resultado gravado em ProspectEmail (tabela nova — estoque, não envia).
 *
 *   npx tsx scripts/enriquecer-contractdetail.ts [--meta=20000] [--max-cnpjs=30000]
 *                 [--minutos=2880] [--conc=3]
 *
 * Pula: CNPJs já com email no ContratoCache, já em ProspectEmail,
 * já contatados (cadência) e já tentados na última hora.
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { enrichCnpj, extractPncpPdfData } from "../lib/enrich-cnpj";

const prisma = process.env.PRISMA_TRANSPORT === "tcp"
  ? new PrismaClient()
  : new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

const argNum = (k: string, d: number) =>
  parseInt(process.argv.find(a => a.startsWith(`--${k}=`))?.split("=")[1] ?? String(d), 10);
const META      = argNum("meta", 20000);
const MAX_CNPJS = argNum("max-cnpjs", 30000);
const CONC      = argNum("conc", 3);
const MINUTOS   = argNum("minutos", 2880);
const LIMITE_MS = MINUTOS * 60 * 1000;
const TENTATIVA_MS = 3600_000; // não retenta CNPJ falho na última hora

async function main() {
  const t0 = Date.now();
  console.log(`═══ ENRICH CONTRACTDETAIL — meta ${META} · até ${MAX_CNPJS} CNPJs · ${CONC} workers ═══`);

  const digits = (s?: string | null) => (s ?? "").replace(/\D/g, "");

  // Exclusões: já tem email no cache, já está no ProspectEmail, já contatado
  const [comEmail, prospect, contatados, seqs, falharam] = await Promise.all([
    prisma.pncpContratoCache.findMany({
      where: { cnpjFornecedor: { not: null }, OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }] },
      select: { cnpjFornecedor: true }, distinct: ["cnpjFornecedor"], take: 300000,
    }),
    prisma.prospectEmail.findMany({ where: { email: { not: "" } }, select: { cnpj: true } }),
    prisma.pncpContratoCache.findMany({
      where: { emailProspeccaoEnviadoEm: { not: null }, cnpjFornecedor: { not: null } },
      select: { cnpjFornecedor: true }, distinct: ["cnpjFornecedor"], take: 300000,
    }),
    prisma.outreachSequence.findMany({ select: { cnpjFornecedor: true } }),
    prisma.prospectEmail.findMany({
      where: { updatedAt: { gte: new Date(Date.now() - TENTATIVA_MS) } },
      select: { cnpj: true },
    }).catch(() => [] as { cnpj: string }[]),
  ]);

  const excluir = new Set<string>([
    ...comEmail.map(r => digits(r.cnpjFornecedor)),
    ...prospect.map(r => digits(r.cnpj)),
    ...contatados.map(r => digits(r.cnpjFornecedor)),
    ...seqs.map(s => digits(s.cnpjFornecedor)),
    ...falharam.map(r => digits(r.cnpj)),
  ].filter(Boolean));
  console.log(`exclusões (email/cache/prospect/contatado/recente): ${excluir.size}`);

  // Candidatos: um contrato por CNPJ (o mais "rico" — com objeto e órgão)
  const rows = await prisma.pncpContractDetail.findMany({
    where: { cnpjFornecedor: { not: null } },
    orderBy: { dataAssinatura: "desc" },
    select: {
      numeroControle: true, cnpjFornecedor: true, nomeFornecedor: true,
      objeto: true, valor: true, dataAssinatura: true,
    },
    take: 400000,
  });
  const melhor = new Map<string, typeof rows[0]>();
  for (const r of rows) {
    const c = digits(r.cnpjFornecedor);
    if (!c || excluir.has(c) || melhor.has(c)) continue;
    melhor.set(c, r);
  }
  const cand = [...melhor.values()].slice(0, MAX_CNPJS);
  console.log(`CNPJs candidatos: ${cand.length}`);

  let colhidos = 0, tentados = 0, i = 0;
  const stats = { pdf: 0, api: 0, falha: 0 };

  const workers = Array.from({ length: CONC }, async (_, w) => {
    while (i < cand.length && colhidos < META && Date.now() - t0 < LIMITE_MS) {
      const c = cand[i++];
      const cnpj = digits(c.cnpjFornecedor);
      tentados++;
      let email: string | null = null;
      let nome = c.nomeFornecedor ?? null;

      // 1) PDF do documento PNCP (email oficial)
      try {
        const pdf = await extractPncpPdfData(c.numeroControle, c.cnpjFornecedor);
        if (pdf.email) { email = pdf.email.toLowerCase(); stats.pdf++; }
      } catch { /* fallback */ }

      // 2) APIs de CNPJ
      if (!email) {
        try {
          const dados = await enrichCnpj(cnpj, (w + tentados) % 3);
          if (dados?.email) { email = dados.email.toLowerCase(); stats.api++; }
          if (dados?.nomeFantasia && !nome) nome = dados.nomeFantasia;
        } catch { /* segue */ }
      }

      // Grava tentativa (sucesso ou falha) — upsert marca updatedAt p/ retry em 1h
      await prisma.prospectEmail.upsert({
        where: { cnpj },
        create: { cnpj, email: email ?? "", source: "pncp_contract_detail", nomeFornecedor: nome },
        update: { ...(email ? { email } : {}), ...(nome ? { nomeFornecedor: nome } : {}) },
      }).catch(() => {});

      if (email) {
        colhidos++;
        if (colhidos % 25 === 0) {
          const min = ((Date.now() - t0) / 60000).toFixed(0);
          console.log(`   ${colhidos}/${META} colhidos · ${tentados} tentados · ${min}min`);
        }
      } else {
        stats.falha++;
      }
    }
  });
  await Promise.all(workers);

  const min = ((Date.now() - t0) / 60000).toFixed(1);
  console.log(`\n═══ RESULTADO: ${colhidos} emails colhidos ═══`);
  console.log(`tentados: ${tentados} · pdf: ${stats.pdf} · api: ${stats.api} · falha: ${stats.falha} · ${min}min`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error("FATAL:", e); process.exit(1); });

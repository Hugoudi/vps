/**
 * Burst local de enriquecimento: colhe emails para o pacote do dia.
 *
 *   npx tsx scripts/enriquecer-burst.ts [--meta=400] [--max-cnpjs=1500]
 *
 * O cron pncp-enrich-backlog não drena o backlog sozinho — este script
 * faz o mesmo trabalho em rajada local: PDF do PNCP primeiro (email
 * oficial do documento), depois APIs de CNPJ como fallback.
 * Para quando colher META emails ou esgotar o pool.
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
const META       = argNum("meta", 400);       // emails a colher
const MAX_CNPJS  = argNum("max-cnpjs", 1500); // teto de CNPJs tentados
const CONC       = parseInt(process.argv.find(a => a.startsWith("--conc="))?.split("=")[1] ?? "4", 10);
const MINUTOS   = parseInt(process.argv.find(a => a.startsWith("--minutos="))?.split("=")[1] ?? "55", 10);
const LIMITE_MS = MINUTOS * 60 * 1000;         // para depois de N minutos

const VMIN = argNum("vmin", 5000);    // 0 = sem piso de valor
const VMAX = argNum("vmax", 2000000); // 0 = sem teto de valor

const EXCLUIR_OBJETO = ["aliena","comodato","arrendamento","concess","cessão de uso","doação","leilão","termo aditivo","apostila","rescis","prorrog","reajuste","aditamento","locação de imóvel","aluguel de imóvel","locação imóvel"];
const EXCLUIR_TIPO   = ["aliena","comodato","arrendamento","concess","cess","doação"];
const TIPO_PRIO = ["Empenho","Contrato (termo inicial)","Termo de Adesão","Carta Contrato","Ata de Registro de Preços"];

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  const t0 = Date.now();
  console.log(`═══ ENRICH BURST — meta ${META} emails · até ${MAX_CNPJS} CNPJs ═══`);

  const jaContatados = await prisma.pncpContratoCache.findMany({
    where: { emailProspeccaoEnviadoEm: { not: null }, cnpjFornecedor: { not: null } },
    select: { cnpjFornecedor: true },
    distinct: ["cnpjFornecedor"],
  });
  const seqs = await prisma.outreachSequence.findMany({ select: { cnpjFornecedor: true } });
  const cadencia = new Set([
    ...jaContatados.map(r => (r.cnpjFornecedor ?? "").replace(/\D/g, "")),
    ...seqs.map(s => (s.cnpjFornecedor ?? "").replace(/\D/g, "")),
  ].filter(Boolean));
  console.log(`cadência (CNPJs a pular): ${cadencia.size}`);

  // Candidatos: sem email, valor ok, objeto/tipo limpo, recente primeiro.
  // Pula CNPJ enriquecido na última hora (retry imediato desperdiça API).
  const umaHoraAtras = new Date(Date.now() - 3600_000);
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: { not: null },
      emailFornecedor: null,
      pdfEmailExtraido: null,
      ...(VMIN > 0 || VMAX > 0
        ? { valorGlobal: { ...(VMIN > 0 ? { gte: VMIN } : {}), ...(VMAX > 0 ? { lte: VMAX } : {}) } }
        : {}),
      OR: [{ enrichedAt: null }, { enrichedAt: { lt: umaHoraAtras } }],
      NOT: [
        ...EXCLUIR_OBJETO.map(t => ({ objeto:           { contains: t, mode: "insensitive" as const } })),
        ...EXCLUIR_TIPO.map(t   => ({ tipoContratoNome: { contains: t, mode: "insensitive" as const } })),
      ],
    },
    orderBy: { dataPublicacao: "desc" },
    select: {
      numeroControlePNCP: true, cnpjFornecedor: true, valorGlobal: true,
      tipoContratoNome: true, dataPublicacao: true, enrichedAt: true,
    },
    take: 100000,
  });
  console.log(`linhas sem email: ${rows.length}`);

  // Melhor linha por CNPJ (tipo prioritário → mais recente → maior valor)
  const melhor = new Map<string, typeof rows[0]>();
  for (const r of rows) {
    const cnpj = (r.cnpjFornecedor ?? "").replace(/\D/g, "");
    if (!cnpj || cadencia.has(cnpj) || melhor.has(cnpj)) continue;
    melhor.set(cnpj, r);
  }
  const cand = [...melhor.values()].sort((a, b) => {
    const pa = TIPO_PRIO.indexOf(a.tipoContratoNome ?? ""); const pb = TIPO_PRIO.indexOf(b.tipoContratoNome ?? "");
    const ta = pa < 0 ? 99 : pa; const tb = pb < 0 ? 99 : pb;
    return ta - tb || (b.dataPublicacao?.getTime() ?? 0) - (a.dataPublicacao?.getTime() ?? 0);
  }).slice(0, MAX_CNPJS);
  console.log(`CNPJs novos a tentar: ${cand.length}`);

  let colhidos = 0, tentados = 0, i = 0;
  const stats = { pdf: 0, api: 0, falha: 0 };

  const workers = Array.from({ length: CONC }, async (_, w) => {
    while (i < cand.length && colhidos < META && Date.now() - t0 < LIMITE_MS) {
      const c = cand[i++];
      const cnpj = (c.cnpjFornecedor ?? "").replace(/\D/g, "");
      tentados++;
      let email: string | null = null;

      // 1) PDF do documento (email oficial)
      if (c.numeroControlePNCP) {
        try {
          const pdf = await extractPncpPdfData(c.numeroControlePNCP, c.cnpjFornecedor);
          if (pdf.email) { email = pdf.email.toLowerCase(); stats.pdf++; }
        } catch { /* fallback abaixo */ }
      }

      // 2) APIs de CNPJ (rotaciona fonte primária entre workers)
      if (!email) {
        try {
          const dados = await enrichCnpj(cnpj, (w + tentados) % 3);
          if (dados?.email) { email = dados.email.toLowerCase(); stats.api++; }
          if (dados && (dados.telefone || dados.nomeFantasia)) {
            await prisma.pncpContratoCache.updateMany({
              where: { cnpjFornecedor: c.cnpjFornecedor },
              data: {
                enrichedAt: new Date(),
                ...(dados.telefone     ? { telefoneFornecedor: dados.telefone } : {}),
                ...(dados.nomeFantasia ? { nomeFantasiaFornecedor: dados.nomeFantasia } : {}),
                ...(dados.porte        ? { porteFornecedor: dados.porte } : {}),
                ...(dados.cnae         ? { cnaeFornecedor: dados.cnae } : {}),
              },
            }).catch(() => {});
          }
        } catch { /* segue */ }
      }

      if (email) {
        colhidos++;
        await prisma.pncpContratoCache.updateMany({
          where: { cnpjFornecedor: c.cnpjFornecedor, emailFornecedor: null },
          data: { emailFornecedor: email },
        }).catch(() => {});
        if (colhidos % 20 === 0) {
          const min = ((Date.now() - t0) / 60000).toFixed(0);
          console.log(`   ${colhidos}/${META} colhidos · ${tentados} tentados · ${min}min`);
        }
      } else {
        stats.falha++;
        await prisma.pncpContratoCache.updateMany({
          where: { cnpjFornecedor: c.cnpjFornecedor },
          data: { enrichedAt: new Date() },
        }).catch(() => {});
      }
      await sleep(300);
    }
  });
  await Promise.all(workers);

  const min = ((Date.now() - t0) / 60000).toFixed(1);
  console.log(`\n═══ RESULTADO: ${colhidos} emails colhidos ═══`);
  console.log(`tentados: ${tentados} · pdf:${stats.pdf} api:${stats.api} falha:${stats.falha} · ${min}min`);
  await prisma.$disconnect();
}

main().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });

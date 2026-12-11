/**
 * Enrich mirado de um dia: todos os CNPJs homologados na data que ainda
 * não têm email nem telefone — passa pelas 5 fontes públicas de cadastro
 * (cnpja → cnpj.ws → receitaws → minhareceita → brasilapi).
 *
 *   npx tsx pipeline/enrich-dia.ts [data] [concorrencia] [limite]
 *   data         YYYY-MM-DD (padrão: último dia útil)
 *   concorrencia padrão 4 (rate limit por API)
 *   limite       máx CNPJs a tentar (padrão: todos do dia)
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { prisma } from "@/lib/db";
import { enrichCnpj } from "@/lib/enrich-cnpj";
import { getLastBusinessDayBrasil } from "@/lib/utils";

const dataStr = process.argv[2] ?? getLastBusinessDayBrasil();
const CONC = Math.max(1, parseInt(process.argv[3] ?? "4", 10));
const LIM = process.argv[4] ? parseInt(process.argv[4], 10) : Infinity;

const inicio = new Date(dataStr + "T00:00:00.000Z");
const fim = new Date(dataStr + "T23:59:59.999Z");

const run = async () => {
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: inicio, lte: fim },
      cnpjFornecedor: { not: null },
      emailFornecedor: null,
      pdfEmailExtraido: null,
    },
    select: { cnpjFornecedor: true },
    distinct: ["cnpjFornecedor"],
  });
  const cnpjs = [...new Set(rows.map((r) => r.cnpjFornecedor!))].slice(0, LIM === Infinity ? undefined : LIM);
  console.log(`${cnpjs.length} CNPJs sem email em ${dataStr} — concorrência ${CONC}`);

  let ok = 0, tel = 0, vazio = 0, tentados = 0;
  const t0 = Date.now();
  for (let i = 0; i < cnpjs.length; i += CONC) {
    const lote = cnpjs.slice(i, i + CONC);
    await Promise.all(lote.map(async (cnpj, j) => {
      tentados++;
      const d = await enrichCnpj(cnpj, (tentados) % 5).catch(() => null);
      if (!d) { vazio++; return; }
      const data: Record<string, unknown> = { enrichedAt: new Date() };
      if (d.email) { data.emailFornecedor = d.email; ok++; }
      if (d.telefone) { data.telefoneFornecedor = d.telefone; tel++; }
      if (d.porte) data.porteFornecedor = d.porte;
      if (d.cnae) data.cnaeFornecedor = d.cnae;
      if (d.cnaeDescricao) data.cnaeDescricaoFornecedor = d.cnaeDescricao;
      if (d.nomeFantasia) data.nomeFantasiaFornecedor = d.nomeFantasia;
      await prisma.pncpContratoCache.updateMany({
        where: d.email ? { cnpjFornecedor: cnpj } : { cnpjFornecedor: cnpj, emailFornecedor: null },
        data,
      }).catch(() => {});
    }));
    if ((i / CONC) % 10 === 0) {
      const min = (Date.now() - t0) / 60000;
      console.log(`  ${tentados}/${cnpjs.length} · email:+${ok} tel:+${tel} · ${min.toFixed(1)}min`);
    }
  }
  console.log(`\n═══ Fim: ${tentados} tentados · ${ok} com email · ${tel} com telefone · ${vazio} sem resposta ═══`);
};

run().finally(() => prisma.$disconnect());

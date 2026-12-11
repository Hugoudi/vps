/**
 * Enrich do backlog histórico: CNPJs homologados em QUALQUER data que
 * nunca passaram pelo enrich (enrichedAt IS NULL) e não têm email.
 * Prioriza os mais recentes — lead quente vale mais.
 *
 *   npx tsx pipeline/enrich-backlog.ts [limite] [concorrencia] [inicio] [fim]
 *   limite       padrão 5000
 *   concorrencia padrão 4 (rate limit por API)
 *   inicio/fim   YYYY-MM-DD — restringe a CNPJs com doc na janela
 *
 * Retomável: rodar de novo continua de onde parou — enrichedAt marca
 * todo CNPJ tentado (achou ou não).
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { prisma } from "@/lib/db";
import { enrichCnpj } from "@/lib/enrich-cnpj";

const LIM = process.argv[2] ? parseInt(process.argv[2], 10) : 5000;
const CONC = Math.max(1, parseInt(process.argv[3] ?? "4", 10));
const INICIO = process.argv[4] ? new Date(process.argv[4] + "T00:00:00.000Z") : null;
const FIM = process.argv[5] ? new Date(process.argv[5] + "T23:59:59.999Z") : null;

const run = async () => {
  const grupos = await prisma.pncpContratoCache.groupBy({
    by: ["cnpjFornecedor"],
    where: {
      cnpjFornecedor: { not: null },
      emailFornecedor: null,
      pdfEmailExtraido: null,
      enrichedAt: null,
      ...(INICIO || FIM ? { dataPublicacao: { gte: INICIO ?? undefined, lte: FIM ?? undefined } } : {}),
    },
    _max: { dataPublicacao: true },
    orderBy: { _max: { dataPublicacao: "desc" } },
    take: LIM,
  });
  const cnpjs = grupos.map((g) => g.cnpjFornecedor!);
  console.log(`${cnpjs.length} CNPJs pendentes (mais recentes primeiro) — concorrência ${CONC}`);

  let ok = 0, tel = 0, vazio = 0, tentados = 0;
  const t0 = Date.now();
  for (let i = 0; i < cnpjs.length; i += CONC) {
    const lote = cnpjs.slice(i, i + CONC);
    await Promise.all(lote.map(async (cnpj, j) => {
      tentados++;
      const d = await enrichCnpj(cnpj, tentados % 5).catch(() => null);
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
      const eta = tentados > 0 ? (min / tentados) * (cnpjs.length - tentados) : 0;
      console.log(`  ${tentados}/${cnpjs.length} · email:+${ok} tel:+${tel} vazio:${vazio} · ${min.toFixed(1)}min · ETA ${eta.toFixed(0)}min`);
    }
  }
  console.log(`FIM — ${tentados} tentados · +${ok} emails · +${tel} telefones · ${vazio} sem dados · ${((Date.now() - t0) / 60000).toFixed(1)}min`);
  await prisma.$disconnect();
};

run().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });

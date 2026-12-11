import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // Últimos 7 dias de cache disponível
  const sete = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    total,
    comEmail,
    comTelefone,
    enriquecidos,
    semCnpj,
    porTipo,
  ] = await Promise.all([
    prisma.pncpContratoCache.count(),
    prisma.pncpContratoCache.count({ where: { emailFornecedor: { not: null } } }),
    prisma.pncpContratoCache.count({ where: { telefoneFornecedor: { not: null } } }),
    prisma.pncpContratoCache.count({ where: { enrichedAt: { not: null } } }),
    prisma.pncpContratoCache.count({ where: { cnpjFornecedor: null } }),
    prisma.pncpContratoCache.groupBy({
      by: ["tipoContratoId", "tipoContratoNome"],
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
    }),
  ]);

  const pct = (n, d) => d > 0 ? `${Math.round((n / d) * 100)}%` : "—";

  console.log("\n════════════ CACHE PNCP — VISÃO GERAL ════════════");
  console.log(`Total registros    : ${total.toLocaleString("pt-BR")}`);
  console.log(`Enriquecidos       : ${enriquecidos.toLocaleString("pt-BR")} (${pct(enriquecidos, total)})`);
  console.log(`Com e-mail         : ${comEmail.toLocaleString("pt-BR")} (${pct(comEmail, total)})`);
  console.log(`Com telefone       : ${comTelefone.toLocaleString("pt-BR")} (${pct(comTelefone, total)})`);
  console.log(`Sem CNPJ fornecedor: ${semCnpj.toLocaleString("pt-BR")} (${pct(semCnpj, total)})`);

  console.log("\n════════════ BREAKDOWN POR MODALIDADE ════════════");
  const SINAL_REAL = [1, 9]; // Contrato + Empenho
  for (const t of porTipo) {
    const tag = SINAL_REAL.includes(t.tipoContratoId ?? -1) ? " ← SINAL REAL" : "";
    console.log(`  [${String(t.tipoContratoId ?? "?").padStart(2)}] ${(t.tipoContratoNome ?? "Desconhecido").padEnd(35)} ${String(t._count._all).padStart(7)}${tag}`);
  }

  // Enriquecimento por tipo (só sinal real)
  const sinaisReal = porTipo.filter(t => SINAL_REAL.includes(t.tipoContratoId ?? -1));
  const totalSinal = sinaisReal.reduce((a, t) => a + t._count._all, 0);

  const [sinalComEmail] = await Promise.all([
    prisma.pncpContratoCache.count({
      where: { tipoContratoId: { in: SINAL_REAL }, emailFornecedor: { not: null } },
    }),
  ]);

  console.log(`\n════════════ SINAL REAL (Contratos + Empenhos) ════`);
  console.log(`Total sinal real   : ${totalSinal.toLocaleString("pt-BR")} (${pct(totalSinal, total)} do cache)`);
  console.log(`Com e-mail         : ${sinalComEmail.toLocaleString("pt-BR")} (${pct(sinalComEmail, totalSinal)})`);

  // Data mais recente no cache
  const latest = await prisma.pncpContratoCache.findFirst({ orderBy: { dataPublicacao: "desc" }, select: { dataPublicacao: true } });
  const oldest = await prisma.pncpContratoCache.findFirst({ orderBy: { dataPublicacao: "asc" }, select: { dataPublicacao: true } });
  console.log(`\n════════════ JANELA DE DADOS ══════════════════════`);
  console.log(`Data mais recente  : ${latest?.dataPublicacao?.toISOString().slice(0,10) ?? "—"}`);
  console.log(`Data mais antiga   : ${oldest?.dataPublicacao?.toISOString().slice(0,10) ?? "—"}`);
  console.log("");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());

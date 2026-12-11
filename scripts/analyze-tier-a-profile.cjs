/**
 * Análise do perfil real dos fornecedores Tier A — quem é o cliente ideal do LiciteAgora?
 * Roda contra PncpContratoCache (histórico completo de homologações).
 */
require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// Mesma lógica de score do lib/lead-scoring/score.ts (portado pra JS)
function calculateScore(p) {
  const contratos = p.totalContratos ?? 0;
  const valor = p.valorTotal ?? 0;
  const ufs = p.ufsAtuacao ?? [];
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  const volume = contratos === 0 ? 0 : contratos <= 3 ? 5 : contratos <= 10 ? 15 : contratos <= 30 ? 25 : 30;
  const valorPts = valor < 50_000 ? 0 : valor < 500_000 ? 8 : valor < 2_000_000 ? 15 : valor < 10_000_000 ? 22 : 25;
  let recencia = 0;
  if (p.ultimoContrato) {
    const dias = (Date.now() - new Date(p.ultimoContrato).getTime()) / 86400000;
    recencia = dias < 30 ? 20 : dias < 90 ? 15 : dias < 180 ? 10 : dias < 365 ? 5 : 0;
  }
  const frequencia = contratos < 1 ? 0 : contratos < 4 ? 5 : contratos < 10 ? 10 : 15;
  const diversidade = ufs.length >= 4 ? 10 : ufs.length >= 2 ? 5 : 0;
  const bonus = contratos >= 100 ? 5 : contratos >= 50 ? 3 : 0;

  const score = clamp(volume + valorPts + recencia + frequencia + diversidade + bonus, 0, 100);
  const tier = score >= 75 ? "A" : score >= 50 ? "B" : score >= 25 ? "C" : "D";
  return { score, tier };
}

async function main() {
  console.log("=== PERFIL DOS FORNECEDORES TIER A (homologações PNCP) ===\n");

  // 1. Agrega histórico completo por CNPJ
  const historico = await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: { not: null } },
    select: {
      cnpjFornecedor: true, nomeFornecedor: true, valorGlobal: true,
      dataPublicacao: true, ufOrgao: true,
      cnaeDescricaoFornecedor: true, porteFornecedor: true,
      segmento: true, emailFornecedor: true, pdfEmailExtraido: true,
    },
  });

  const grupos = new Map();
  for (const h of historico) {
    const c = h.cnpjFornecedor;
    if (!grupos.has(c)) grupos.set(c, {
      cnpj: c, nome: h.nomeFornecedor, n: 0, valor: 0, ufs: new Set(),
      ultima: null, cnaes: new Map(), portes: new Map(), segmentos: new Map(),
      temEmail: false,
    });
    const g = grupos.get(c);
    g.n++;
    g.valor += h.valorGlobal ?? 0;
    if (h.dataPublicacao && (!g.ultima || h.dataPublicacao > g.ultima)) g.ultima = h.dataPublicacao;
    if (h.ufOrgao) g.ufs.add(h.ufOrgao);
    if (h.cnaeDescricaoFornecedor) g.cnaes.set(h.cnaeDescricaoFornecedor, (g.cnaes.get(h.cnaeDescricaoFornecedor) ?? 0) + 1);
    if (h.porteFornecedor) g.portes.set(h.porteFornecedor, (g.portes.get(h.porteFornecedor) ?? 0) + 1);
    if (h.segmento) g.segmentos.set(h.segmento, (g.segmentos.get(h.segmento) ?? 0) + 1);
    if (h.emailFornecedor || h.pdfEmailExtraido) g.temEmail = true;
  }

  const scored = Array.from(grupos.values()).map(g => ({
    ...g,
    ...calculateScore({ totalContratos: g.n, valorTotal: g.valor, ultimoContrato: g.ultima, ufsAtuacao: Array.from(g.ufs) }),
    valorMedio: g.n > 0 ? g.valor / g.n : 0,
  }));

  const tierA = scored.filter(s => s.tier === "A");
  const tierB = scored.filter(s => s.tier === "B");
  console.log(`Total CNPJs únicos no cache: ${grupos.size}`);
  console.log(`Tier A: ${tierA.length} | Tier B: ${tierB.length} | C: ${scored.filter(s=>s.tier==='C').length} | D: ${scored.filter(s=>s.tier==='D').length}`);
  console.log(`Tier A com email: ${tierA.filter(t=>t.temEmail).length} (${Math.round(100*tierA.filter(t=>t.temEmail).length/Math.max(1,tierA.length))}%)`);

  // 2. Distribuições Tier A
  const dist = (arr, key) => {
    const m = new Map();
    for (const t of arr) { const v = key(t); if (v) m.set(v, (m.get(v) ?? 0) + 1); }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  };
  const top = (arr, n) => arr.slice(0, n).map(([k, v]) => `  ${String(v).padStart(4)}  ${k}`).join("\n");

  // CNAE principal (mais frequente por CNPJ)
  const cnaePrincipal = t => Array.from(t.cnaes.entries()).sort((a,b)=>b[1]-a[1])[0]?.[0];
  const portePrincipal = t => Array.from(t.portes.entries()).sort((a,b)=>b[1]-a[1])[0]?.[0];
  const segPrincipal = t => Array.from(t.segmentos.entries()).sort((a,b)=>b[1]-a[1])[0]?.[0];

  console.log("\n--- TIER A: PORTE ---");
  console.log(top(dist(tierA, portePrincipal), 10));

  console.log("\n--- TIER A: SEGMENTO (objeto das contratações) ---");
  console.log(top(dist(tierA, segPrincipal), 15));

  console.log("\n--- TIER A: CNAE (atividade da empresa) ---");
  console.log(top(dist(tierA, cnaePrincipal), 20));

  console.log("\n--- TIER A: FAIXA DE VALOR MÉDIO POR CONTRATO ---");
  const faixas = t => t.valorMedio < 10_000 ? "< R$10k" : t.valorMedio < 50_000 ? "R$10-50k" : t.valorMedio < 200_000 ? "R$50-200k" : t.valorMedio < 1_000_000 ? "R$200k-1M" : "> R$1M";
  console.log(top(dist(tierA, faixas), 10));

  console.log("\n--- TIER A: CONTRATOS NO HISTÓRICO ---");
  const volFaixa = t => t.n <= 10 ? "até 10" : t.n <= 30 ? "11-30" : t.n <= 100 ? "31-100" : ">100";
  console.log(top(dist(tierA, volFaixa), 10));

  console.log("\n--- TIER A: ALCANCE GEOGRÁFICO ---");
  const geo = t => t.ufs.size === 1 ? "1 UF (local)" : t.ufs.size <= 3 ? "2-3 UFs (regional)" : "4+ UFs (nacional)";
  console.log(top(dist(tierA, geo), 5));

  // 3. Amostra de 15 tier A com nome
  console.log("\n--- AMOSTRA TIER A (top 15 por score) ---");
  tierA.sort((a, b) => b.score - a.score).slice(0, 15).forEach(t => {
    console.log(`  ${t.score}pts | ${(t.nome ?? "").slice(0, 45).padEnd(45)} | ${cnaePrincipal(t)?.slice(0,50) ?? "sem CNAE"} | ${portePrincipal(t) ?? "?"} | R$${Math.round(t.valorMedio).toLocaleString("pt-BR")}/contrato | ${t.ufs.size}UF`);
  });

  // 4. Comparação tier B pra contexto
  console.log("\n--- TIER B: SEGMENTO (comparação) ---");
  console.log(top(dist(tierB, segPrincipal), 10));
  console.log("\n--- TIER B: PORTE ---");
  console.log(top(dist(tierB, portePrincipal), 5));

  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });

/**
 * Teste local da separação por tier (A/B/C/D) com limite de 100 CNPJs.
 * Replica a lógica do componente app/licitantes/page.tsx:
 *   - agrupamento por CNPJ
 *   - calculateScore -> tier
 *   - contagem por tier
 *   - filtro por tier + slice(100)
 *   - getCnpjsByTier (para envio de email)
 *
 * Rodar: npx tsx scripts/test-tier-separation.ts
 */
import { calculateScore, TIER_CONFIG, type Tier } from "../lib/lead-scoring/score";

// ── Mock de homologações (contratos) ──
// Gera N contratos distribuidos em CNPJs ficticios com variacao de valor/volume
function mockDados(qtdContratos: number) {
  const dados: any[] = [];
  // 5 empresas "tier A" (alto volume + valor alto + recente)
  for (let i = 0; i < 5; i++) {
    const cnpj = `11111111000${String(i).padStart(2, "0")}01`;
    for (let c = 0; c < 8; c++) {
      dados.push({
        fornecedor: { cnpj, nome: `Empresa A ${i}`, email: `a${i}@email.com` },
        orgao: { nome: "Orgao X", uf: "SP" },
        valorGlobal: 500_000 + i * 100_000,
        dataPublicacao: new Date(Date.now() - 5 * 86400000).toISOString(),
        numeroControlePNCP: `${cnpj}-1-${c + 1}/2026`,
      });
    }
  }
  // 30 empresas "tier B" (volume medio + valor medio)
  for (let i = 0; i < 30; i++) {
    const cnpj = `22222222000${String(i).padStart(2, "0")}01`;
    for (let c = 0; c < 3; c++) {
      dados.push({
        fornecedor: { cnpj, nome: `Empresa B ${i}`, email: `b${i}@email.com` },
        orgao: { nome: "Orgao Y", uf: "RJ" },
        valorGlobal: 100_000 + i * 10_000,
        dataPublicacao: new Date(Date.now() - 60 * 86400000).toISOString(),
        numeroControlePNCP: `${cnpj}-1-${c + 1}/2026`,
      });
    }
  }
  // 80 empresas "tier C" (poucos contratos + valor baixo)
  for (let i = 0; i < 80; i++) {
    const cnpj = `33333333000${String(i).padStart(2, "0")}01`;
    dados.push({
      fornecedor: { cnpj, nome: `Empresa C ${i}`, email: `c${i}@email.com` },
      orgao: { nome: "Orgao Z", uf: "MG" },
      valorGlobal: 20_000,
      dataPublicacao: new Date(Date.now() - 200 * 86400000).toISOString(),
      numeroControlePNCP: `${cnpj}-1-1/2026`,
    });
  }
  // 150 empresas "tier D" (1 contrato micro)
  for (let i = 0; i < 150; i++) {
    const cnpj = `44444444000${String(i).padStart(2, "0")}01`;
    dados.push({
      fornecedor: { cnpj, nome: `Empresa D ${i}`, email: i % 2 === 0 ? `d${i}@email.com` : undefined },
      orgao: { nome: "Orgao W", uf: "BA" },
      valorGlobal: 2_000,
      dataPublicacao: new Date(Date.now() - 400 * 86400000).toISOString(),
      numeroControlePNCP: `${cnpj}-1-1/2026`,
    });
  }
  return dados;
}

// ── Replica do agrupamento por CNPJ (igual ao componente) ──
function agruparPorCnpj(dados: any[]) {
  const map = new Map<string, any>();
  for (const h of dados) {
    const cnpj = h.fornecedor?.cnpj ?? "sem-cnpj";
    if (!map.has(cnpj)) map.set(cnpj, { fornecedor: h.fornecedor, contratos: [], orgaos: new Set<string>() });
    const g = map.get(cnpj);
    g.contratos.push(h);
    if (h.orgao?.nome) g.orgaos.add(h.orgao.nome);
  }
  return Array.from(map.values()).map((g) => {
    const datas = g.contratos.map((c: any) => c.dataPublicacao).filter(Boolean).sort((a: string, b: string) => new Date(b).getTime() - new Date(a).getTime());
    const ufs = new Set<string>();
    g.contratos.forEach((c: any) => { if (c.orgao?.uf) ufs.add(c.orgao.uf); });
    return {
      ...g,
      totalContratos: g.contratos.length,
      valorTotal: g.contratos.reduce((s: number, c: any) => s + (c.valorGlobal ?? 0), 0),
      ultimoContrato: datas[0] ?? null,
      ufsAtuacao: Array.from(ufs),
      orgaos: Array.from(g.orgaos),
    };
  });
}

// ── Replica do getCnpjsByTier (para envio de email) ──
function getCnpjsByTier(tier: Tier, dados: any[], limite = 100): string[] {
  const grupos = agruparPorCnpj(dados);
  return grupos
    .map((g) => {
      const score = calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao });
      return { cnpj: g.fornecedor?.cnpj, score, temEmail: g.contratos.some((c: any) => c.fornecedor?.email) };
    })
    .filter((g) => g.score.tier === tier && g.temEmail)
    .sort((a, b) => b.score.score - a.score.score)
    .slice(0, limite)
    .map((g) => g.cnpj)
    .filter(Boolean) as string[];
}

// ── TESTE ──
const dados = mockDados(0);
const gruposAll = agruparPorCnpj(dados);

console.log("=== TESTE DE SEPARACAO POR TIER ===\n");
console.log(`Total de contratos (dados): ${dados.length}`);
console.log(`Total de CNPJs unicos (gruposAll): ${gruposAll.length}\n`);

// 1. Contagem por tier
const tierCounts: Record<Tier, number> = { A: 0, B: 0, C: 0, D: 0 };
for (const g of gruposAll) {
  const t = calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao }).tier;
  tierCounts[t]++;
}
console.log("Contagem por tier:");
(["A", "B", "C", "D"] as Tier[]).forEach((t) => {
  console.log(`  ${TIER_CONFIG[t].emoji} Tier ${t}: ${tierCounts[t]} CNPJs  (${TIER_CONFIG[t].description})`);
});

// 2. Filtro por tier + limite 100
console.log("\nFiltro por sub-aba (limite 100 CNPJs):");
let allPass = true;
(["A", "B", "C", "D"] as Tier[]).forEach((tier) => {
  const cnpjsDoTier = gruposAll
    .filter((g) => calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao }).tier === tier)
    .sort((a, b) =>
      calculateScore({ totalContratos: b.totalContratos, valorTotal: b.valorTotal, ultimoContrato: b.ultimoContrato, ufsAtuacao: b.ufsAtuacao }).score -
      calculateScore({ totalContratos: a.totalContratos, valorTotal: a.valorTotal, ultimoContrato: a.ultimoContrato, ufsAtuacao: a.ufsAtuacao }).score
    )
    .slice(0, 100)
    .map((g) => g.fornecedor?.cnpj)
    .filter(Boolean);

  const esperado = Math.min(tierCounts[tier], 100);
  const ok = cnpjsDoTier.length === esperado;
  if (!ok) allPass = false;
  console.log(`  Tier ${tier}: ${cnpjsDoTier.length} CNPJs mostrados (esperado ${esperado}) ${ok ? "OK" : "FALHOU"}`);

  // Verifica que todos os CNPJs sao realmente do tier correto
  const todosDoTier = cnpjsDoTier.every((cnpj) => {
    const g = gruposAll.find((gg) => gg.fornecedor?.cnpj === cnpj);
    return g && calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao }).tier === tier;
  });
  if (!todosDoTier) { allPass = false; console.log(`    FALHOU: CNPJs de outro tier misturados!`); }
});

// 3. Teste getCnpjsByTier (envio de email) - so com email
console.log("\ngetCnpjsByTier (para envio de email, so com email):");
(["A", "B", "C", "D"] as Tier[]).forEach((tier) => {
  const cnpjs = getCnpjsByTier(tier, dados);
  const totalComEmail = gruposAll.filter((g) =>
    calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao }).tier === tier &&
    g.contratos.some((c: any) => c.fornecedor?.email)
  ).length;
  const esperado = Math.min(totalComEmail, 100);
  const ok = cnpjs.length === esperado;
  if (!ok) allPass = false;
  console.log(`  Tier ${tier}: ${cnpjs.length} CNPJs com email (esperado ${esperado}) ${ok ? "OK" : "FALHOU"}`);
});

// 4. Teste de tier vazio
console.log("\nTeste de tier vazio:");
const dadosSoD = dados.filter((d) => d.fornecedor?.cnpj?.startsWith("4444"));
const gruposSoD = agruparPorCnpj(dadosSoD);
const temTierA = gruposSoD.some((g) => calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao }).tier === "A");
console.log(`  Dados so com tier D -> tem tier A? ${temTierA ? "SIM (ERRADO)" : "NAO"} ${!temTierA ? "OK" : "FALHOU"}`);
if (temTierA) allPass = false;

// 5. Limite de 100 respeitado
console.log("\nTeste de limite 100:");
const tierC = gruposAll
  .filter((g) => calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao }).tier === "C")
  .slice(0, 100);
console.log(`  Tier C tem ${tierCounts.C} total, slice(100) = ${tierC.length} ${tierC.length <= 100 ? "OK" : "FALHOU"}`);
if (tierC.length > 100) allPass = false;

console.log(`\n${allPass ? "TODOS OS TESTES PASSARAM" : "ALGUM TESTE FALHOU"}`);
process.exit(allPass ? 0 : 1);

require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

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
  return { score, tier: score >= 75 ? "A" : score >= 50 ? "B" : score >= 25 ? "C" : "D" };
}

const norm = s => (s ?? "").toUpperCase().replace(/\s+/g, " ").trim();
const isPme = p => { const n = norm(p); return n.includes("MICRO") || n.includes("PEQUENO PORTE") || n === "ME" || n === "EPP"; };

async function main() {
  const historico = await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: { not: null } },
    select: {
      cnpjFornecedor: true, valorGlobal: true, dataPublicacao: true, ufOrgao: true,
      porteFornecedor: true, segmento: true, emailFornecedor: true, pdfEmailExtraido: true,
      cnaeDescricaoFornecedor: true,
    },
  });

  const grupos = new Map();
  for (const h of historico) {
    const c = h.cnpjFornecedor;
    if (!grupos.has(c)) grupos.set(c, { n: 0, valor: 0, ufs: new Set(), ultima: null, portes: new Map(), segs: new Map(), temEmail: false, cnaes: new Map() });
    const g = grupos.get(c);
    g.n++; g.valor += h.valorGlobal ?? 0;
    if (h.dataPublicacao && (!g.ultima || h.dataPublicacao > g.ultima)) g.ultima = h.dataPublicacao;
    if (h.ufOrgao) g.ufs.add(h.ufOrgao);
    if (h.porteFornecedor) g.portes.set(norm(h.porteFornecedor), (g.portes.get(norm(h.porteFornecedor)) ?? 0) + 1);
    if (h.segmento) g.segs.set(h.segmento, (g.segs.get(h.segmento) ?? 0) + 1);
    if (h.cnaeDescricaoFornecedor) g.cnaes.set(h.cnaeDescricaoFornecedor, (g.cnaes.get(h.cnaeDescricaoFornecedor) ?? 0) + 1);
    if (h.emailFornecedor || h.pdfEmailExtraido) g.temEmail = true;
  }

  const scored = Array.from(grupos.values()).map(g => ({
    ...g,
    ...calculateScore({ totalContratos: g.n, valorTotal: g.valor, ultimoContrato: g.ultima, ufsAtuacao: [...g.ufs] }),
    porte: [...g.portes.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0] ?? null,
    pme: isPme([...g.portes.keys()][0]),
  }));

  for (const tier of ["A", "B", "C"]) {
    const t = scored.filter(s => s.tier === tier);
    const comEmail = t.filter(s => s.temEmail);
    const pmes = t.filter(s => s.pme);
    const pmeEmail = t.filter(s => s.pme && s.temEmail);
    const recentes30 = t.filter(s => s.ultima && (Date.now() - s.ultima.getTime()) / 86400000 < 30);
    const pmeRecente = t.filter(s => s.pme && s.ultima && (Date.now() - s.ultima.getTime()) / 86400000 < 30);
    const pmeRecenteEmail = pmeRecente.filter(s => s.temEmail);

    console.log(`\n===== TIER ${tier} (${t.length} CNPJs) =====`);
    console.log(`  com email:          ${comEmail.length} (${Math.round(100*comEmail.length/t.length)}%)`);
    console.log(`  ME/EPP:             ${pmes.length} (${Math.round(100*pmes.length/t.length)}%)`);
    console.log(`  ME/EPP + email:     ${pmeEmail.length}`);
    console.log(`  ativo <30d:         ${recentes30.length}`);
    console.log(`  ME/EPP + <30d:      ${pmeRecente.length}`);
    console.log(`  ME/EPP + <30d + email: ${pmeRecenteEmail.length}  ← alvo real de envio`);

    // valor médio por contrato
    const valorMedio = t.reduce((s, x) => s + x.valor, 0) / Math.max(1, t.reduce((s, x) => s + x.n, 0));
    console.log(`  valor médio/contrato: R$${Math.round(valorMedio).toLocaleString("pt-BR")}`);

    // top segmentos
    const segs = new Map();
    for (const s of t) { const k = [...s.segs.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]; if (k) segs.set(k, (segs.get(k)??0)+1); }
    console.log(`  top segmentos: ${[...segs.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>`${k}(${v})`).join(", ")}`);
  }

  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });

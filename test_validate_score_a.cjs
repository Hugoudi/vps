// Validação: verifica se os 100 CNPJs top tier A realmente têm score >= 75
// Replica exatamente a lógica do endpoint by-tier + calculateScore

const fs = require('fs');
const path = require('path');
const envPath = path.join(__dirname, '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) process.env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
}

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// Réplica exata de calculateScore (lib/lead-scoring/score.ts)
function calculateScore(p) {
  const contratos = p.totalContratos ?? 0;
  const valor = p.valorTotal ?? 0;
  const ufs = p.ufsAtuacao ?? [];

  const volume =
    contratos === 0 ? 0 :
    contratos <= 3 ? 5 :
    contratos <= 10 ? 15 :
    contratos <= 30 ? 25 : 30;

  const valorPts =
    valor < 50000 ? 0 :
    valor < 500000 ? 8 :
    valor < 2000000 ? 15 :
    valor < 10000000 ? 22 : 25;

  let recencia = 0;
  if (p.ultimoContrato) {
    const dataUlt = new Date(p.ultimoContrato);
    if (!isNaN(dataUlt.getTime())) {
      const dias = (Date.now() - dataUlt.getTime()) / 86400000;
      recencia =
        dias < 30 ? 20 :
        dias < 90 ? 15 :
        dias < 180 ? 10 :
        dias < 365 ? 5 : 0;
    }
  }

  let frequencia = 0;
  if (p.dataAbertura) {
    const dataAb = new Date(p.dataAbertura);
    if (!isNaN(dataAb.getTime())) {
      const anos = Math.max(0.5, (Date.now() - dataAb.getTime()) / (365 * 86400000));
      const porAno = contratos / anos;
      frequencia = porAno < 1 ? 0 : porAno < 3 ? 5 : porAno < 10 ? 10 : 15;
    }
  } else {
    frequencia =
      contratos < 1 ? 0 :
      contratos < 4 ? 5 :
      contratos < 10 ? 10 : 15;
  }

  const diversidade =
    ufs.length >= 4 ? 10 :
    ufs.length >= 2 ? 5 : 0;

  const bonusVolume =
    contratos >= 100 ? 5 :
    contratos >= 50 ? 3 : 0;

  const score = Math.max(0, Math.min(100, volume + valorPts + recencia + frequencia + diversidade + bonusVolume));
  const tier = score >= 75 ? 'A' : score >= 50 ? 'B' : score >= 25 ? 'C' : 'D';

  return { score, tier, breakdown: { volume, valor: valorPts, recencia, frequencia, diversidade, bonusVolume } };
}

async function main() {
  const dataStr = process.argv[2] || '2026-09-08';
  console.log('=== VALIDAÇÃO TIER A ===');
  console.log('Data testada:', dataStr);
  console.log('Critério: score >= 75 = tier A');
  console.log('');

  const dataInicio = new Date(dataStr + 'T00:00:00.000Z');
  const dataFim = new Date(dataStr + 'T23:59:59.999Z');

  // Filtros de qualidade (mesmos do endpoint)
  const EXCLUIR_OBJETO_TERMOS = [
    'aliena', 'comodato', 'arrendamento', 'concess', 'cessão de uso',
    'doação', 'leilão', 'termo aditivo', 'apostila', 'rescis',
    'prorrog', 'reajuste', 'aditamento', 'locação de imóvel',
    'aluguel de imóvel', 'locação imóvel',
  ];
  const EXCLUIR_TIPO_TERMOS = [
    'aliena', 'comodato', 'arrendamento', 'concess', 'cess', 'doação',
  ];
  const filtroObjeto = EXCLUIR_OBJETO_TERMOS.map((t) => ({ objeto: { contains: t, mode: 'insensitive' } }));
  const filtroTipo = EXCLUIR_TIPO_TERMOS.map((t) => ({ tipoContratoNome: { contains: t, mode: 'insensitive' } }));

  // 1. CNPJs únicos da data
  const whereData = {
    dataPublicacao: { gte: dataInicio, lte: dataFim },
    cnpjFornecedor: { not: null },
    NOT: [...filtroObjeto, ...filtroTipo],
  };

  const cnpjsDaData = await prisma.pncpContratoCache.findMany({
    where: whereData,
    select: { cnpjFornecedor: true, nomeFornecedor: true, emailFornecedor: true, pdfEmailExtraido: true },
    distinct: ['cnpjFornecedor'],
  });

  const cnpjSet = new Set(cnpjsDaData.map((c) => c.cnpjFornecedor).filter(Boolean));
  console.log('CNPJs únicos na data:', cnpjSet.size);

  if (cnpjSet.size === 0) {
    console.log('Nenhum CNPJ encontrado.');
    return;
  }

  // 2. Histórico completo
  const cnpjArray = Array.from(cnpjSet);
  const cnpjInfoMap = new Map();
  for (const c of cnpjsDaData) {
    if (!c.cnpjFornecedor) continue;
    cnpjInfoMap.set(c.cnpjFornecedor, {
      nome: c.nomeFornecedor ?? '',
      temEmail: !!(c.emailFornecedor || c.pdfEmailExtraido),
    });
  }

  const historico = await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: { in: cnpjArray } },
    select: { cnpjFornecedor: true, valorGlobal: true, dataPublicacao: true, ufOrgao: true, emailFornecedor: true, pdfEmailExtraido: true },
  });

  // 3. Agrupa por CNPJ
  const grupos = new Map();
  for (const h of historico) {
    const cnpj = h.cnpjFornecedor;
    if (!cnpj) continue;
    if (!grupos.has(cnpj)) {
      grupos.set(cnpj, { cnpj, totalContratos: 0, valorTotal: 0, ultimaData: null, ufs: new Set(), temEmail: false });
    }
    const g = grupos.get(cnpj);
    g.totalContratos++;
    g.valorTotal += h.valorGlobal ?? 0;
    if (h.dataPublicacao && (!g.ultimaData || h.dataPublicacao > g.ultimaData)) g.ultimaData = h.dataPublicacao;
    if (h.ufOrgao) g.ufs.add(h.ufOrgao);
    if (h.emailFornecedor || h.pdfEmailExtraido) g.temEmail = true;
  }

  // 4. Calcula score e agrupa por tier
  const tiers = { A: [], B: [], C: [], D: [] };
  for (const [, g] of grupos) {
    const info = cnpjInfoMap.get(g.cnpj);
    if (!info) continue;

    const result = calculateScore({
      totalContratos: g.totalContratos,
      valorTotal: g.valorTotal,
      ultimoContrato: g.ultimaData?.toISOString() ?? null,
      ufsAtuacao: Array.from(g.ufs),
    });

    tiers[result.tier].push({
      cnpj: g.cnpj,
      nome: info.nome,
      score: result.score,
      tier: result.tier,
      breakdown: result.breakdown,
      totalContratos: g.totalContratos,
      valorTotal: g.valorTotal,
      ufs: Array.from(g.ufs),
      ultimaData: g.ultimaData?.toISOString() ?? null,
      temEmail: g.temEmail,
    });
  }

  // 5. Ordena por score desc e limita a 100
  for (const t of ['A', 'B', 'C', 'D']) {
    tiers[t].sort((a, b) => b.score - a.score);
  }
  const top100A = tiers.A.slice(0, 100);

  // === VALIDAÇÃO ===
  console.log('');
  console.log('=== CONTAGEM POR TIER (todos os CNPJs da data) ===');
  console.log('Tier A (total):', tiers.A.length);
  console.log('Tier B (total):', tiers.B.length);
  console.log('Tier C (total):', tiers.C.length);
  console.log('Tier D (total):', tiers.D.length);

  console.log('');
  console.log('=== TOP 100 TIER A (limite do endpoint) ===');
  console.log('Total selecionados:', top100A.length);
  console.log('Com email:', top100A.filter((c) => c.temEmail).length);
  console.log('Sem email:', top100A.filter((c) => !c.temEmail).length);

  // Verifica se todos os 100 têm score >= 75
  const abaixoDoCorte = top100A.filter((c) => c.score < 75);
  const noCorteExato = top100A.filter((c) => c.score === 75);
  const scoreMinimo = top100A.length > 0 ? top100A[top100A.length - 1].score : null;
  const scoreMaximo = top100A.length > 0 ? top100A[0].score : null;

  console.log('');
  console.log('=== VALIDAÇÃO DO SCORE ===');
  console.log('Score mínimo (posição 100):', scoreMinimo);
  console.log('Score máximo (posição 1):', scoreMaximo);
  console.log('CNPJs com score < 75 (FORA do tier A):', abaixoDoCorte.length);
  console.log('CNPJs com score = 75 (corte exato):', noCorteExato.length);

  if (abaixoDoCorte.length > 0) {
    console.log('');
    console.log('❌ FALHA: Existem CNPJs com score < 75 no top 100 tier A!');
    for (const c of abaixoDoCorte) {
      console.log(`  ${c.cnpj} | score=${c.score} | tier calculado=${c.tier}`);
    }
  } else {
    console.log('');
    console.log('✅ OK: Todos os 100 CNPJs do top tier A têm score >= 75');
  }

  // Verifica se estão ordenados por score desc
  let ordenado = true;
  for (let i = 1; i < top100A.length; i++) {
    if (top100A[i].score > top100A[i - 1].score) {
      ordenado = false;
      console.log(`❌ Ordem incorreta na posição ${i}: ${top100A[i].score} > ${top100A[i - 1].score}`);
      break;
    }
  }
  if (ordenado) console.log('✅ OK: Ordenação por score desc correta');

  // Verifica se o corte no limite 100 não cortou CNPJs com score >= 75
  const cortados = tiers.A.slice(100);
  const cortadosComMesmoScore = cortados.filter((c) => c.score === scoreMinimo);
  console.log('');
  console.log('=== CORTE NO LIMITE 100 ===');
  console.log('CNPJs tier A cortados (posição > 100):', cortados.length);
  if (cortadosComMesmoScore.length > 0) {
    console.log(`⚠️  ${cortadosComMesmoScore.length} CNPJ(s) cortado(s) tinham o mesmo score (${scoreMinimo}) do último incluído — empate no corte`);
  }

  // Lista detalhada dos 100
  console.log('');
  console.log('=== LISTA DETALHADA DOS 100 TIER A ===');
  console.log('#  | CNPJ            | Score | Contratos | Valor (M)  | UFs | Email | Breakdown (vol/val/rec/freq/div/bonus)');
  console.log('---|-----------------|-------|-----------|------------|-----|-------|----------------------------------------');
  for (let i = 0; i < top100A.length; i++) {
    const c = top100A[i];
    const b = c.breakdown;
    console.log(
      `${String(i + 1).padStart(3)}| ${c.cnpj}| ${String(c.score).padStart(5)} | ${String(c.totalContratos).padStart(9)} | ${(c.valorTotal / 1000000).toFixed(2).padStart(10)} | ${String(c.ufs.length).padStart(3)} | ${c.temEmail ? 'SIM' : 'não'} | ${b.volume}/${b.valor}/${b.recencia}/${b.frequencia}/${b.diversidade}/${b.bonusVolume}`
    );
  }

  // Resumo final
  console.log('');
  console.log('=== RESUMO DA VALIDAÇÃO ===');
  console.log(`Total tier A na data: ${tiers.A.length}`);
  console.log(`Top 100 (limite endpoint): ${top100A.length}`);
  console.log(`Score mínimo: ${scoreMinimo}`);
  console.log(`Score máximo: ${scoreMaximo}`);
  console.log(`Todos com score >= 75: ${abaixoDoCorte.length === 0 ? 'SIM ✅' : 'NÃO ❌'}`);
  console.log(`Ordenação correta: ${ordenado ? 'SIM ✅' : 'NÃO ❌'}`);
  console.log(`Com email: ${top100A.filter((c) => c.temEmail).length}/100`);
}

main().catch((e) => console.log('ERR:', e.message, e.stack)).finally(() => prisma.$disconnect());

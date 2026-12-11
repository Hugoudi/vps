/**
 * Backfill: preenche bloco1-bloco8 em Licitacoes que têm dados em dadosEstruturados mas blocos nulos.
 */
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const ptSerialize = (v) => {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(x => typeof x === 'string' ? '- ' + x : '- ' + JSON.stringify(x)).join('\n');
  return Object.entries(v).map(([k, val]) => `${k}: ${typeof val === 'object' ? JSON.stringify(val) : val}`).join('\n');
};

const extractBlocos = (extractedData) => {
  if (!extractedData) return {};
  const analise = extractedData.analise || {};
  const pt = analise.parecer_tecnico || {};

  const habJuridicaFromPt = pt.bloco_4_habilitacao
    ? [
        pt.bloco_4_habilitacao.juridica ? 'Habilitação Jurídica:\n' + ptSerialize(pt.bloco_4_habilitacao.juridica) : '',
        pt.bloco_4_habilitacao.fiscal_trabalhista ? 'Fiscal/Trabalhista:\n' + ptSerialize(pt.bloco_4_habilitacao.fiscal_trabalhista) : '',
        pt.bloco_4_habilitacao.declaracoes ? 'Declarações:\n' + ptSerialize(pt.bloco_4_habilitacao.declaracoes) : '',
      ].filter(Boolean).join('\n\n')
    : '';

  return {
    bloco1_identificacao: ptSerialize(analise.bloco1_identificacao) || ptSerialize(pt.bloco_1_resumo_executivo) || null,
    bloco3_habilitacao_juridica: ptSerialize(analise.bloco3_habilitacao_juridica) || habJuridicaFromPt || null,
    bloco4_qualificacao_economica: ptSerialize(analise.bloco4_qualificacao_economica) || ptSerialize(pt.bloco_4_habilitacao && pt.bloco_4_habilitacao.economica) || null,
    bloco5_qualificacao_tecnica: ptSerialize(analise.bloco5_qualificacao_tecnica) || ptSerialize(pt.bloco_3_estruturacao_proposta) || null,
    bloco6_sancoes: ptSerialize(analise.bloco6_sancoes) || ptSerialize(pt.bloco_6_analise_juridica_estrategica) || null,
    bloco7_pagamento: ptSerialize(analise.bloco7_pagamento) || ptSerialize(analise.bloco7_proposta) || ptSerialize(pt.bloco_7_sugestoes_taticas) || null,
    bloco8_alertas: ptSerialize(analise.bloco8_alertas) || ptSerialize(pt.bloco_2_pontos_criticos) || null,
  };
};

async function run() {
  // Busca todas as licitações com dadosEstruturados mas sem bloco3
  const licitacoes = await p.licitacoes.findMany({
    where: {
      dadosEstruturados: { not: null },
      bloco3_habilitacao_juridica: null,
    },
    select: { id: true, orgao: true, dadosEstruturados: true },
  });

  console.log(`Encontradas ${licitacoes.length} licitações para backfill`);

  let updated = 0;
  let skipped = 0;

  for (const lic of licitacoes) {
    const blocos = extractBlocos(lic.dadosEstruturados);
    const hasData = Object.values(blocos).some(v => v !== null);

    if (!hasData) {
      console.log(`  SKIP ${lic.id} (${lic.orgao || 'sem orgão'}) — sem dados extraídos`);
      skipped++;
      continue;
    }

    await p.licitacoes.update({
      where: { id: lic.id },
      data: blocos,
    });

    const filled = Object.entries(blocos).filter(([, v]) => v !== null).map(([k]) => k);
    console.log(`  ✅ ${lic.id} (${lic.orgao || 'sem orgão'}) — preenchidos: ${filled.join(', ')}`);
    updated++;
  }

  console.log(`\nConcluído: ${updated} licitações atualizadas, ${skipped} ignoradas`);
  await p.$disconnect();
}

run().catch(e => { console.error(e); process.exit(1); });

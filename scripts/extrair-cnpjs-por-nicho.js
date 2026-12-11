/**
 * Script: Extrair CNPJs do PNCP por Nichos (MT e RO)
 * Uso: node scripts/extrair-cnpjs-por-nicho.js
 * 
 * Busca múltiplos nichos/categorias e gera CSV consolidado
 * Dados públicos via API PNCP
 */

const fs = require('fs');
const path = require('path');

const PNCP_SEARCH_URL = 'https://pncp.gov.br/api/search/';
const PNCP_API_URL = 'https://pncp.gov.br/api/pncp/v1';

// Nichos/categorias para buscar
const NICHOS = [
  'informatica', 'notebook', 'desktop', 'servidor',
  'impressora', 'toner', 'cartucho',
  'moveis', 'cadeira', 'mesa', 'armario',
  'veiculos', 'carro', 'moto', 'caminhao',
  'construcao', 'cimento', 'tijolo', 'areia',
  'servicos', 'limpeza', 'seguranca', 'manutencao',
  'alimentacao', 'merenda', 'alimento', 'bebida',
  'saude', 'medicamento', 'equipamento medico',
  'educacao', 'livro', 'material escolar',
  'uniforme', 'epi', 'ferramenta',
  'papelaria', 'papel', 'toner', 'impressora',
  'ti', 'software', 'licenca', 'sistema',
  'energia', 'eletrico', 'fio', 'lampada',
  'agricola', 'adubo', 'semente', 'maquina'
];

// UFs alvo
const UFS = ['MT', 'RO'];

// Coleção de fornecedores únicos
const fornecedores = new Map();

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function buscarContratos(termo, uf, page = 1, pageSize = 100) {
  const dataInicio = new Date(Date.now() - 730 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]; // 2 anos
  const dataFim = new Date().toISOString().split('T')[0];
  
  const params = new URLSearchParams({
    keyword: termo,
    tipos_documento: 'edital',  // OBRIGATÓRIO - parâmetro exigido pela API
    startDate: dataInicio,
    endDate: dataFim,
    page: page.toString(),
    pageSize: pageSize.toString(),
    sort: 'date',
    order: 'desc',
  });
  
  if (uf) params.append('uf', uf);

  try {
    const response = await fetch(`${PNCP_SEARCH_URL}?${params}`, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });

    if (!response.ok) {
      if (response.status === 429) {
        console.log('   ⏳ Rate limit, aguardando...');
        await sleep(5000);
        return buscarContratos(termo, uf, page, pageSize);
      }
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`   ❌ Erro: ${error.message}`);
    return null;
  }
}

async function buscarItensContrato(cnpjOrgao, ano, sequencial) {
  try {
    const url = `${PNCP_API_URL}/orgaos/${cnpjOrgao}/compras/${ano}/${sequencial}/itens`;
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });

    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    return null;
  }
}

async function processarNicho(nicho, uf, limitePorNicho = 200) {
  console.log(`\n🔍 [${uf}] Buscando: "${nicho}"`);
  
  let page = 1;
  let totalProcessados = 0;
  let encontradosNicho = 0;
  let continuar = true;

  while (continuar && totalProcessados < limitePorNicho) {
    const data = await buscarContratos(nicho, uf, page);
    
    if (!data || !data.items || data.items.length === 0) {
      break;
    }

    for (const contrato of data.items) {
      if (totalProcessados >= limitePorNicho) {
        continuar = false;
        break;
      }

      const cnpjOrgao = contrato.orgaoEntidade?.cnpj;
      const ano = contrato.anoCompra || contrato.dataPublicacao?.split('-')[0];
      const sequencial = contrato.sequencialCompra;
      const ufOrgao = contrato.orgaoEntidade?.uf || uf;
      
      if (!cnpjOrgao || !ano || !sequencial) continue;

      const itens = await buscarItensContrato(cnpjOrgao, ano, sequencial);
      
      if (itens && Array.isArray(itens)) {
        for (const item of itens) {
          if (item.resultado && item.resultado.length > 0) {
            const resultado = item.resultado[0];
            const cnpj = resultado.cnpjVencedor;
            const nome = resultado.nomeVencedor || resultado.razaoSocialVencedor;
            
            if (cnpj && nome) {
              const valor = parseFloat(resultado.valorUnitarioHomologado || resultado.valorTotalHomologado || 0);
              const categoria = nicho;
              
              if (fornecedores.has(cnpj)) {
                const existente = fornecedores.get(cnpj);
                existente.vitorias++;
                existente.valorTotal += valor;
                existente.categorias.add(categoria);
                if (!existente.ufs.includes(ufOrgao)) existente.ufs.push(ufOrgao);
              } else {
                fornecedores.set(cnpj, {
                  cnpj,
                  nome,
                  ufs: [ufOrgao],
                  vitorias: 1,
                  valorTotal: valor,
                  categorias: new Set([categoria]),
                });
                encontradosNicho++;
              }
            }
          }
        }
      }

      totalProcessados++;
      await sleep(150);
    }

    process.stdout.write(`   Página ${page}: +${encontradosNicho} fornecedores novos (total: ${fornecedores.size})\r`);
    
    page++;
    await sleep(800);
  }

  console.log(`\n   ✅ ${nicho}: ${totalProcessados} contratos analisados`);
  return encontradosNicho;
}

async function processarUF(uf) {
  console.log(`\n${'='.repeat(50)}`);
  console.log(`🗺️  PROCESSANDO: ${uf}`);
  console.log('='.repeat(50));
  
  let totalNicho = 0;
  
  for (const nicho of NICHOS) {
    const encontrados = await processarNicho(nicho, uf, 150);
    totalNicho += encontrados;
    
    // Delay entre nichos para não sobrecarregar
    await sleep(2000);
  }
  
  return totalNicho;
}

function gerarCSV() {
  if (fornecedores.size === 0) {
    console.error('\n❌ Nenhum fornecedor encontrado');
    return;
  }

  // Cabeçalho CSV
  const header = ['CNPJ', 'Razao_Social', 'UFs', 'Total_Vitorias', 'Valor_Total_Homologado', 'Nichos_Categorias'];
  
  // Ordena por valor total (mais relevantes primeiro)
  const sortedFornecedores = Array.from(fornecedores.values())
    .sort((a, b) => b.valorTotal - a.valorTotal);
  
  // Linhas de dados
  const rows = sortedFornecedores.map(f => [
    f.cnpj,
    `"${f.nome.replace(/"/g, '""').substring(0, 80)}"`,
    `"${f.ufs.join(', ')}"`,
    f.vitorias,
    f.valorTotal.toFixed(2),
    `"${Array.from(f.categorias).join(', ')}"`,
  ]);

  // Monta CSV
  const csvContent = [
    header.join(','),
    ...rows.map(row => row.join(',')),
  ].join('\n');

  // Nome do arquivo
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const ufsStr = UFS.join('-');
  const filename = `fornecedores-${ufsStr}-todos-nichos-${fornecedores.size}-registros-${timestamp}.csv`;
  const exportsDir = path.join(__dirname, '..', 'exports');
  const filepath = path.join(exportsDir, filename);

  // Cria pasta exports se não existir
  if (!fs.existsSync(exportsDir)) {
    fs.mkdirSync(exportsDir, { recursive: true });
  }

  // Salva arquivo
  fs.writeFileSync(filepath, csvContent, 'utf-8');

  console.log('\n' + '='.repeat(50));
  console.log('✅ EXTRAÇÃO CONCLUÍDA!');
  console.log('='.repeat(50));
  console.log(`📁 Arquivo: ${filepath}`);
  console.log(`📊 Total de fornecedores únicos: ${fornecedores.size}`);
  console.log(`🗂️  Total de categorias/nichos: ${NICHOS.length}`);
  console.log(`🗺️  UFs analisadas: ${UFS.join(', ')}`);
  console.log('');
  
  // Top 15 fornecedores
  console.log('🏆 TOP 15 FORNECEDORES (por valor homologado):');
  console.log('-'.repeat(50));
  
  sortedFornecedores.slice(0, 15).forEach((f, i) => {
    const valor = f.valorTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const nome = f.nome.substring(0, 35).padEnd(35);
    console.log(`${(i + 1).toString().padStart(2)}. ${nome} | ${valor} | ${f.vitorias} vitórias`);
  });
  
  console.log('');
  console.log('💡 DICA: Use essa lista para:');
  console.log('   1. Prospecção no LinkedIn (buscar empresa + diretor comercial)');
  console.log('   2. Análise de mercado (quem domina cada nicho em MT/RO)');
  console.log('   3. Benchmark de preços (comparar valores homologados)');
  console.log('');
}

async function main() {
  console.log('╔════════════════════════════════════════════════╗');
  console.log('║  EXTRATOR DE CNPJs DO PNCP POR NICHO           ║');
  console.log('║  Estados: MT (Mato Grosso) + RO (Rondônia)     ║');
  console.log('╚════════════════════════════════════════════════╝');
  console.log('');
  console.log(`📋 Nichos a buscar: ${NICHOS.length}`);
  console.log(NICHOS.join(', '));
  console.log('');
  console.log('⏳ Tempo estimado: 10-15 minutos (devido a delays na API)');
  console.log('');

  // Processa cada UF
  for (const uf of UFS) {
    await processarUF(uf);
  }

  // Gera CSV final
  gerarCSV();
}

main().catch(error => {
  console.error('\n❌ Erro fatal:', error);
  process.exit(1);
});

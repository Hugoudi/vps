/**
 * Script: Extrair CNPJs de Fornecedores do PNCP para CSV
 * Uso: node scripts/extrair-cnpjs-pncp.js [termo] [uf] [limite]
 * Exemplo: node scripts/extrair-cnpjs-pncp.js "notebook" "SP" 1000
 * 
 * Dados: Públicos via API PNCP (dados abertos do governo)
 * Saída: Arquivo CSV com CNPJ, Nome, UF, Vitórias, Valor Total
 */

const fs = require('fs');
const path = require('path');

const PNCP_SEARCH_URL = 'https://pncp.gov.br/api/search/';
const PNCP_API_URL = 'https://pncp.gov.br/api/pncp/v1';

// Configurações
const CONFIG = {
  termo: process.argv[2] || 'informatica',  // Termo de busca
  uf: process.argv[3] || '',               // UF (opcional)
  limite: parseInt(process.argv[4]) || 500, // Máximo de resultados
  dataInicio: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], // 1 ano
  dataFim: new Date().toISOString().split('T')[0],
};

// Coleção de fornecedores únicos
const fornecedores = new Map(); // cnpj -> {nome, uf, vitorias, valorTotal, categorias: Set}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function buscarContratos(termo, uf, page = 1, pageSize = 100) {
  const params = new URLSearchParams({
    keyword: termo,
    startDate: CONFIG.dataInicio,
    endDate: CONFIG.dataFim,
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
      console.error(`Erro HTTP ${response.status}`);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Erro na requisição:', error.message);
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

function extrairCNPJVencedor(itens) {
  if (!Array.isArray(itens)) return null;
  
  for (const item of itens) {
    // Verifica se tem resultado de licitação
    if (item.resultado && item.resultado.length > 0) {
      const vencedor = item.resultado[0];
      return {
        cnpj: vencedor.cnpjVencedor || vencedor.cnpj,
        nome: vencedor.nomeVencedor || vencedor.razaoSocial,
        valor: item.valorTotalHomologado || item.valorUnitarioEstimado * item.quantidade,
        categoria: item.descricao || '',
      };
    }
    
    // Alternativa: campos diretos no item
    if (item.cnpjVencedor) {
      return {
        cnpj: item.cnpjVencedor,
        nome: item.nomeVencedor,
        valor: item.valorTotalHomologado || 0,
        categoria: item.descricao || '',
      };
    }
  }
  
  return null;
}

async function processarContratos() {
  console.log(`🔍 Buscando contratos com termo: "${CONFIG.termo}"`);
  if (CONFIG.uf) console.log(`📍 UF: ${CONFIG.uf}`);
  console.log(`📅 Período: ${CONFIG.dataInicio} a ${CONFIG.dataFim}`);
  console.log(`🎯 Limite: ${CONFIG.limite} contratos`);
  console.log('');

  let page = 1;
  let totalProcessados = 0;
  let continuar = true;

  while (continuar && totalProcessados < CONFIG.limite) {
    console.log(`📄 Página ${page}...`);
    
    const data = await buscarContratos(CONFIG.termo, CONFIG.uf, page);
    
    if (!data || !data.items || data.items.length === 0) {
      console.log('✅ Não há mais resultados');
      break;
    }

    for (const contrato of data.items) {
      if (totalProcessados >= CONFIG.limite) {
        continuar = false;
        break;
      }

      const cnpjOrgao = contrato.orgaoEntidade?.cnpj;
      const ano = contrato.anoCompra || contrato.dataPublicacao?.split('-')[0];
      const sequencial = contrato.sequencialCompra;
      
      if (!cnpjOrgao || !ano || !sequencial) continue;

      // Busca itens do contrato para achar vencedor
      const itens = await buscarItensContrato(cnpjOrgao, ano, sequencial);
      
      if (itens && Array.isArray(itens)) {
        for (const item of itens) {
          // Verifica resultado do item
          if (item.resultado && item.resultado.length > 0) {
            const resultado = item.resultado[0];
            const cnpj = resultado.cnpjVencedor;
            const nome = resultado.nomeVencedor || resultado.razaoSocialVencedor;
            
            if (cnpj && nome) {
              const valor = parseFloat(resultado.valorUnitarioHomologado || 0) * 
                           parseFloat(resultado.quantidadeHomologada || 1);
              
              // Atualiza ou adiciona fornecedor
              if (fornecedores.has(cnpj)) {
                const existente = fornecedores.get(cnpj);
                existente.vitorias++;
                existente.valorTotal += valor;
                if (item.descricao) existente.categorias.add(item.descricao.split(' ')[0]);
              } else {
                fornecedores.set(cnpj, {
                  cnpj,
                  nome,
                  uf: contrato.orgaoEntidade?.uf || CONFIG.uf || '',
                  vitorias: 1,
                  valorTotal: valor,
                  categorias: new Set([item.descricao?.split(' ')[0] || '']),
                });
              }
            }
          }
        }
      }

      totalProcessados++;
      
      // Delay para não sobrecarregar API
      await sleep(200);
    }

    console.log(`   Encontrados ${fornecedores.size} fornecedores únicos até agora`);
    
    page++;
    
    // Delay entre páginas
    await sleep(1000);
  }

  console.log('');
  console.log(`✅ Processamento concluído!`);
  console.log(`📊 Total de contratos analisados: ${totalProcessados}`);
  console.log(`🏢 Total de fornecedores únicos: ${fornecedores.size}`);
}

function gerarCSV() {
  if (fornecedores.size === 0) {
    console.error('❌ Nenhum fornecedor encontrado');
    return;
  }

  // Cabeçalho CSV
  const header = ['CNPJ', 'Razao_Social', 'UF', 'Total_Vitorias', 'Valor_Total_Homologado', 'Categorias'];
  
  // Linhas de dados
  const rows = Array.from(fornecedores.values()).map(f => [
    f.cnpj,
    `"${f.nome.replace(/"/g, '""')}"`, // Escapa aspas
    f.uf,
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
  const filename = `fornecedores-${CONFIG.termo}-${CONFIG.uf || 'BR'}-${timestamp}.csv`;
  const filepath = path.join(__dirname, '..', 'exports', filename);

  // Cria pasta exports se não existir
  const exportsDir = path.join(__dirname, '..', 'exports');
  if (!fs.existsSync(exportsDir)) {
    fs.mkdirSync(exportsDir, { recursive: true });
  }

  // Salva arquivo
  fs.writeFileSync(filepath, csvContent, 'utf-8');

  console.log('');
  console.log(`💾 Arquivo CSV gerado: ${filepath}`);
  console.log(`📈 Total de registros: ${rows.length}`);
  console.log('');
  console.log('📋 Top 10 fornecedores por valor:');
  
  const top10 = Array.from(fornecedores.values())
    .sort((a, b) => b.valorTotal - a.valorTotal)
    .slice(0, 10);
  
  top10.forEach((f, i) => {
    console.log(`   ${i + 1}. ${f.nome.substring(0, 40)}... (CNPJ: ${f.cnpj}) - R$ ${f.valorTotal.toLocaleString('pt-BR')}`);
  });
}

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('  EXTRATOR DE CNPJs DO PNCP');
  console.log('  Dados públicos - Uso para inteligência de mercado');
  console.log('═══════════════════════════════════════════════════');
  console.log('');

  await processarContratos();
  gerarCSV();

  console.log('');
  console.log('✅ Concluído!');
  console.log('💡 Dica: Use essa lista para prospecção no LinkedIn');
  console.log('   (Busque a empresa pelo CNPJ e encontre o diretor comercial)');
}

main().catch(error => {
  console.error('❌ Erro:', error);
  process.exit(1);
});

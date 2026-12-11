/**
 * Script: Extrair CNPJs usando endpoint LOCAL do sistema
 * Chama /api/competitors/benchmark que já funciona no Next.js
 * 
 * Uso: node scripts/extrair-cnpjs-local.js [termo] [uf] [limite]
 * 
 * Precisa do servidor rodando: npm run dev
 */

const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://localhost:3000';

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function chamarEndpointLocal(endpoint, params = {}) {
  const url = new URL(`${BASE_URL}${endpoint}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value) url.searchParams.append(key, value);
  });

  try {
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      console.error(`   ❌ Erro ${response.status}: ${response.statusText}`);
      if (response.status === 401) {
        console.error('   ⚠️  Precisa estar logado no sistema ou endpoint é protegido');
      }
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error(`   ❌ Erro: ${error.message}`);
    if (error.message.includes('fetch failed')) {
      console.error('   ⚠️  O servidor Next.js está rodando? Execute: npm run dev');
    }
    return null;
  }
}

async function extrairFornecedores(termo, uf, limite = 500) {
  console.log(`🔍 Buscando: "${termo}"${uf ? ` em ${uf}` : ''}`);
  console.log(`🌐 Endpoint local: ${BASE_URL}/api/competitors/benchmark`);
  
  const fornecedores = new Map();
  
  // Chama endpoint local
  const data = await chamarEndpointLocal('/api/competitors/benchmark', {
    termo,
    uf,
    dataInicio: '2024-01-01',
    dataFim: '2024-12-31',
  });

  if (!data || !data.agregados) {
    console.log('   ⚠️  Nenhum dado retornado');
    return fornecedores;
  }

  console.log(`   📊 ${data.agregados.length} grupos encontrados`);

  // Extrai fornecedores de cada grupo
  for (const grupo of data.agregados) {
    if (grupo.fornecedores && Array.isArray(grupo.fornecedores)) {
      for (const f of grupo.fornecedores) {
        if (!fornecedores.has(f.cnpj)) {
          fornecedores.set(f.cnpj, {
            cnpj: f.cnpj,
            nome: f.nome,
            uf: uf || '',
            ocorrencias: f.ocorrencias || 1,
            precoMedio: f.precoMedio || 0,
            categorias: [data.termo || termo],
          });
        }
      }
    }
  }

  console.log(`   ✅ ${fornecedores.size} fornecedores únicos`);
  return fornecedores;
}

async function main() {
  const termo = process.argv[2] || 'notebook';
  const uf = process.argv[3] || '';
  const limite = parseInt(process.argv[4]) || 500;

  console.log('═══════════════════════════════════════════════════');
  console.log('  EXTRATOR DE CNPJs - VIA ENDPOINT LOCAL');
  console.log(`  Servidor: ${BASE_URL}`);
  console.log('═══════════════════════════════════════════════════');
  console.log('');
  console.log('⚠️  Certifique-se de que o servidor está rodando:');
  console.log('   npm run dev');
  console.log('');

  const fornecedores = await extrairFornecedores(termo, uf, limite);

  if (fornecedores.size === 0) {
    console.log('\n❌ Nenhum fornecedor encontrado');
    process.exit(1);
  }

  // Gera CSV
  const header = ['CNPJ', 'Razao_Social', 'UF', 'Ocorrencias', 'Preco_Medio', 'Categoria'];
  const rows = Array.from(fornecedores.values()).map(f => [
    f.cnpj,
    `"${f.nome}"`,
    f.uf,
    f.ocorrencias,
    f.precoMedio.toFixed(2),
    f.categorias.join(', '),
  ]);

  const csvContent = [header.join(','), ...rows.map(r => r.join(','))].join('\n');
  
  const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
  const filename = `fornecedores-${termo}-${uf || 'BR'}-${fornecedores.size}-regs-${timestamp}.csv`;
  const exportsDir = path.join(__dirname, '..', 'exports');
  
  if (!fs.existsSync(exportsDir)) {
    fs.mkdirSync(exportsDir, { recursive: true });
  }
  
  const filepath = path.join(exportsDir, filename);
  fs.writeFileSync(filepath, csvContent, 'utf-8');

  console.log('\n✅ CONCLUÍDO!');
  console.log(`📁 Arquivo: ${filepath}`);
  console.log(`📊 Total: ${fornecedores.size} fornecedores`);
}

main().catch(error => {
  console.error('\n❌ Erro:', error);
  process.exit(1);
});

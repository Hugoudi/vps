const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// Função para extrair apenas o objetivo limpo
function extractObjetivo(text) {
  if (!text) return null;
  const cleaned = text.replace(/\*\*/g, '').trim();
  if (!cleaned) return null;
  
  // Pegar apenas até "---" ou "I. RESUMO" ou ". Valor Estimado"
  const match = cleaned.match(/^([^.]+\.)(?=\s*(---|Valor Estimado|I\. RESUMO))/);
  if (match) return match[1].trim();
  
  // Se não tiver separadores, pegar primeira sentença
  const firstSentence = cleaned.split(/\.\s+/)[0] + '.';
  return firstSentence.length < 300 ? firstSentence : cleaned.substring(0, 200) + '...';
}

// Função para extrair apenas valor numérico
function extractValor(text) {
  if (!text) return null;
  const match = text.match(/R\$\s*[\d,.]+/);
  return match ? match[0] : text;
}

async function standardizeLayoutData() {
  try {
    const licitacoes = await prisma.licitacoes.findMany();
    
    for (const lic of licitacoes) {
      const updates = {};
      
      // Limpar bloco2_objeto para manter só o objetivo
      if (lic.bloco2_objeto) {
        const objetivoLimpo = extractObjetivo(lic.bloco2_objeto);
        if (objetivoLimpo && objetivoLimpo !== lic.bloco2_objeto) {
          updates.bloco2_objeto = objetivoLimpo;
        }
      }
      
      // Limpar dadosEstruturados.objeto
      if (lic.dadosEstruturados && typeof lic.dadosEstruturados === 'object') {
        const dados = JSON.parse(JSON.stringify(lic.dadosEstruturados));
        let changed = false;
        
        if (dados.objeto) {
          const objetivoLimpo = extractObjetivo(dados.objeto);
          if (objetivoLimpo && objetivoLimpo !== dados.objeto) {
            dados.objeto = objetivoLimpo;
            changed = true;
          }
        }
        
        // Limpar valorEstimadoTotal
        if (dados.analise?.resumoExecutivo?.valorEstimadoTotal) {
          const valor = dados.analise.resumoExecutivo.valorEstimadoTotal;
          const valorLimpo = extractValor(valor);
          if (valorLimpo !== valor) {
            dados.analise.resumoExecutivo.valorEstimadoTotal = valorLimpo;
            changed = true;
          }
        }
        
        if (dados.valorEstimadoTotal) {
          const valorLimpo = extractValor(dados.valorEstimadoTotal);
          if (valorLimpo !== dados.valorEstimadoTotal) {
            dados.valorEstimadoTotal = valorLimpo;
            changed = true;
          }
        }
        
        if (changed) {
          updates.dadosEstruturados = dados;
        }
      }
      
      // Limpar resumoCompleto (remover asteriscos)
      if (lic.resumoCompleto && lic.resumoCompleto.includes('**')) {
        updates.resumoCompleto = lic.resumoCompleto.replace(/\*\*/g, '');
      }
      
      // Aplicar updates
      if (Object.keys(updates).length > 0) {
        await prisma.licitacoes.update({
          where: { id: lic.id },
          data: updates
        });
        console.log(`✓ Licitação ${lic.id} padronizada`);
      }
    }
    
    console.log('\n✅ Padronização concluída! Layout padrão aplicado a todas as licitações.');
  } catch (error) {
    console.error('Erro:', error);
  } finally {
    await prisma.$disconnect();
  }
}

standardizeLayoutData();

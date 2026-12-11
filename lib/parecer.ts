/**
 * Função para salvar os dados do parecer no banco
 * Deve ser chamada após o processamento do PDF e geração do parecer
 */

import { prisma } from "@/lib/db";

export async function saveParecer(
  importJobId: string,
  parecerData: {
    cabecalho?: any;
    parecerCompleto?: string;
    resumoExecutivo?: string;
    pontosCriticos?: string;
    estruturaProposta?: string;
    documentosHabilitacao?: string;
    cronograma?: string;
    analiseJuridica?: string;
    estrategiaRecomendada?: string;
    bloco2_objeto?: string;
    bloco1_identificacao?: string;
    bloco3_habilitacao_juridica?: string;
    bloco4_qualificacao_economica?: string;
    bloco5_qualificacao_tecnica?: string;
    bloco6_sancoes?: string;
    bloco7_pagamento?: string;
    bloco8_alertas?: string;
  }
) {
  try {
    // Atualizar ou criar registro em Licitacoes
    const licitacao = await prisma.licitacoes.upsert({
      where: { importJobId },
      update: {
        cabecalho: parecerData.cabecalho || undefined,
        parecerCompleto: parecerData.parecerCompleto || undefined,
        resumoExecutivo: parecerData.resumoExecutivo || undefined,
        pontosCriticos: parecerData.pontosCriticos || undefined,
        estruturaProposta: parecerData.estruturaProposta || undefined,
        documentosHabilitacao: parecerData.documentosHabilitacao || undefined,
        cronograma: parecerData.cronograma || undefined,
        analiseJuridica: parecerData.analiseJuridica || undefined,
        estrategiaRecomendada: parecerData.estrategiaRecomendada || undefined,
        bloco2_objeto: parecerData.bloco2_objeto || undefined,
        bloco1_identificacao: parecerData.bloco1_identificacao || undefined,
        bloco3_habilitacao_juridica: parecerData.bloco3_habilitacao_juridica || undefined,
        bloco4_qualificacao_economica: parecerData.bloco4_qualificacao_economica || undefined,
        bloco5_qualificacao_tecnica: parecerData.bloco5_qualificacao_tecnica || undefined,
        bloco6_sancoes: parecerData.bloco6_sancoes || undefined,
        bloco7_pagamento: parecerData.bloco7_pagamento || undefined,
        bloco8_alertas: parecerData.bloco8_alertas || undefined,
        updatedAt: new Date()
      },
      create: {
        importJobId,
        cabecalho: parecerData.cabecalho || undefined,
        parecerCompleto: parecerData.parecerCompleto || undefined,
        resumoExecutivo: parecerData.resumoExecutivo || undefined,
        pontosCriticos: parecerData.pontosCriticos || undefined,
        estruturaProposta: parecerData.estruturaProposta || undefined,
        documentosHabilitacao: parecerData.documentosHabilitacao || undefined,
        cronograma: parecerData.cronograma || undefined,
        analiseJuridica: parecerData.analiseJuridica || undefined,
        estrategiaRecomendada: parecerData.estrategiaRecomendada || undefined,
        bloco2_objeto: parecerData.bloco2_objeto || undefined,
        bloco1_identificacao: parecerData.bloco1_identificacao || undefined,
        bloco3_habilitacao_juridica: parecerData.bloco3_habilitacao_juridica || undefined,
        bloco4_qualificacao_economica: parecerData.bloco4_qualificacao_economica || undefined,
        bloco5_qualificacao_tecnica: parecerData.bloco5_qualificacao_tecnica || undefined,
        bloco6_sancoes: parecerData.bloco6_sancoes || undefined,
        bloco7_pagamento: parecerData.bloco7_pagamento || undefined,
        bloco8_alertas: parecerData.bloco8_alertas || undefined,
      }
    });

    console.log(`✅ Parecer salvo para ImportJob: ${importJobId}`);
    return licitacao;
  } catch (error) {
    console.error(`❌ Erro ao salvar parecer: ${error}`);
    throw error;
  }
}

/**
 * Função para recuperar parecer do banco
 */
export async function getParecer(importJobId: string) {
  try {
    const licitacao = await prisma.licitacoes.findUnique({
      where: { importJobId },
      select: {
        id: true,
        createdAt: true,
        updatedAt: true,
        cabecalho: true,
        parecerCompleto: true,
        resumoExecutivo: true,
        pontosCriticos: true,
        estruturaProposta: true,
        documentosHabilitacao: true,
        cronograma: true,
        analiseJuridica: true,
        estrategiaRecomendada: true
      }
    });

    if (!licitacao) {
      console.log(`ℹ️  Nenhum parecer encontrado para ImportJob: ${importJobId}`);
      return null;
    }

    return licitacao;
  } catch (error) {
    console.error(`❌ Erro ao recuperar parecer: ${error}`);
    throw error;
  }
}

/**
 * Função para buscar todos os pareceres (com filtros opcionais)
 */
export async function listarPareceres(filtros?: {
  limit?: number;
  offset?: number;
  orderBy?: "recente" | "antigo";
}) {
  try {
    const limit = filtros?.limit || 10;
    const offset = filtros?.offset || 0;
    const orderByMap = {
      recente: { createdAt: "desc" as const },
      antigo: { createdAt: "asc" as const }
    };
    const orderBy = orderByMap[filtros?.orderBy || "recente"];

    const licitacoes = await prisma.licitacoes.findMany({
      take: limit,
      skip: offset,
      orderBy: orderBy,
      select: {
        id: true,
        importJobId: true,
        createdAt: true,
        updatedAt: true,
        cabecalho: true,
        parecerCompleto: true
      }
    });

    const total = await prisma.licitacoes.count();

    return {
      total,
      count: licitacoes.length,
      pareceres: licitacoes
    };
  } catch (error) {
    console.error(`❌ Erro ao listar pareceres: ${error}`);
    throw error;
  }
}

/**
 * Função para deletar parecer
 */
export async function deletarParecer(importJobId: string) {
  try {
    await prisma.licitacoes.delete({
      where: { importJobId }
    });

    console.log(`✅ Parecer deletado: ${importJobId}`);
    return true;
  } catch (error) {
    console.error(`❌ Erro ao deletar parecer: ${error}`);
    return false;
  }
}

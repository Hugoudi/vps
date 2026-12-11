/**
 * lib/catalog-pncp.ts
 *
 * Ingesta contratações do PNCP no catálogo central (LicitacaoCatalog).
 * O PNCP é a MAIOR fonte de licitações do Brasil — cobre federais, estaduais
 * e municipais que usam a Lei 14.133/2021.
 *
 * ESTRATÉGIA: Round-robin entre as 27 UFs para garantir cobertura nacional
 * sem estourar o tempo limite do cron.
 */

import { fetchPncpOpenProposals, type PncpContratacao } from "./pncp";
import { ingestCatalogBatch, type CatalogItem } from "./catalog";

const UFS_BRASIL = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];

/**
 * Busca contratações abertas no PNCP e ingesta no catálogo.
 *
 * @param maxPages máximo de páginas a buscar (cada página = 50 itens)
 * @param uf filtro opcional por UF (se vazio, busca todas)
 * @returns estatísticas da ingestão
 */
export async function ingestPncpToCatalog(
  maxPages = 10,
  uf?: string,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number }> {
  console.log(`[catalog-pncp] Buscando PNCP — uf=${uf || "TODAS"}, maxPages=${maxPages}`);

  // Busca contratações com propostas abertas (próximos 90 dias)
  const contratacoes = await fetchPncpOpenProposals(maxPages, uf, 90, 1);

  if (!contratacoes || contratacoes.length === 0) {
    console.log("[catalog-pncp] Nenhuma contratação encontrada");
    return { coletados: 0, criados: 0, atualizados: 0, erros: 0 };
  }

  console.log(`[catalog-pncp] ${contratacoes.length} contratações encontradas`);

  // Converte PncpContratacao → CatalogItem
  const catalogItems: CatalogItem[] = contratacoes.map((c) => {
    const numeroControle = c.numeroControlePNCP || `${c.sequencialCompra}/${c.anoCompra}`;
    const ufSigla = c.unidadeOrgao?.ufSigla || c.orgaoEntidade?.ufSigla || undefined;

    return {
      externalId: `PNCP-${numeroControle}`,
      fonte: "PNCP",
      fonteUrl: c.linkSistemaOrigem || "https://pncp.gov.br",
      orgaoNome: c.orgaoEntidade?.razaoSocial || "Órgão não identificado",
      orgaoCnpj: c.orgaoEntidade?.cnpj,
      uf: ufSigla,
      numeroEdital: `${c.sequencialCompra}/${c.anoCompra}`,
      numeroProcesso: numeroControle,
      objeto: c.objetoCompra || "Objeto não informado",
      modalidade: c.modalidadeNome || "Não informada",
      valorEstimado: c.valorTotalEstimado,
      dataPublicacao: c.dataPublicacaoPncp ? parseDate(c.dataPublicacaoPncp) : undefined,
      dataEncerramentoProposta: c.dataEncerramentoProposta ? parseDate(c.dataEncerramentoProposta) : undefined,
      dataAbertura: c.dataAberturaPropostas ? parseDate(c.dataAberturaPropostas) : undefined,
      urlEdital: c.linkSistemaOrigem || undefined,
      urlPortal: "https://pncp.gov.br",
      situacao: "ABERTA",
      tags: ["PNCP", ufSigla].filter(Boolean) as string[],
    };
  });

  // Ingesta no catálogo
  const result = await ingestCatalogBatch(catalogItems);

  console.log(`[catalog-pncp] Ingestão: ${result.created} novos, ${result.updated} atualizados, ${result.errors} erros`);

  return {
    coletados: catalogItems.length,
    criados: result.created,
    atualizados: result.updated,
    erros: result.errors,
  };
}

/**
 * Ingesta PNCP por UF (round-robin entre as 27 UFs).
 * A cada execução do cron, processa um subconjunto de UFs.
 * Em 6 rodadas (6 horas), cobre todas as 27 UFs.
 */
export async function ingestPncpByUf(
  ufsPorRodada = 5,
  rodadaIndex = 0,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number; ufsProcessadas: string[] }> {
  const totalRodadas = Math.ceil(UFS_BRASIL.length / ufsPorRodada);
  const rodada = rodadaIndex % totalRodadas;
  const ufsRound = UFS_BRASIL.slice(rodada * ufsPorRodada, (rodada + 1) * ufsPorRodada);

  console.log(`[catalog-pncp] Rodada ${rodada + 1}/${totalRodadas} — UFs: ${ufsRound.join(', ')}`);

  let totalColetados = 0;
  let totalCriados = 0;
  let totalAtualizados = 0;
  let totalErros = 0;

  for (const uf of ufsRound) {
    try {
      const result = await ingestPncpToCatalog(3, uf); // 3 páginas × 50 = até 150 por UF
      totalColetados += result.coletados;
      totalCriados += result.criados;
      totalAtualizados += result.atualizados;
      totalErros += result.erros;

      // Pausa entre UFs para não sobrecarregar a API
      await new Promise((r) => setTimeout(r, 500));
    } catch (err: any) {
      console.warn(`[catalog-pncp] Erro UF ${uf}: ${err.message}`);
      totalErros++;
    }
  }

  return {
    coletados: totalColetados,
    criados: totalCriados,
    atualizados: totalAtualizados,
    erros: totalErros,
    ufsProcessadas: ufsRound,
  };
}

function parseDate(value: string): Date | undefined {
  if (!value) return undefined;
  // yyyyMMdd
  if (/^\d{8}$/.test(value)) {
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(4, 6)) - 1;
    const d = Number(value.slice(6, 8));
    return new Date(y, m, d);
  }
  // yyyy-MM-dd ou ISO
  const d = new Date(value);
  return isNaN(d.getTime()) ? undefined : d;
}

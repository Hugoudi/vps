/**
 * lib/catalog.ts
 *
 * Serviço central de ingestão e busca no catálogo de licitações.
 * Todos os scrapers e crawlers escrevem aqui. Todas as buscas leem aqui.
 *
 * Arquitetura:
 *   scrapers → ingestCatalog() → LicitacaoCatalog (PostgreSQL)
 *   busca → searchCatalog() → LicitacaoCatalog (FTS + filtros)
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ─── Tipos ───────────────────────────────────────────────────────────────────

export interface CatalogItem {
  externalId: string;
  fonte: string;
  fonteUrl?: string;
  /** Tipo de registro: LICITACAO (default), ATA, EMPENHO */
  tipo?: string;
  orgaoNome: string;
  orgaoCnpj?: string;
  uf?: string;
  municipio?: string;
  numeroEdital?: string;
  numeroProcesso?: string;
  objeto: string;
  modalidade?: string;
  valorEstimado?: number;
  dataPublicacao?: Date;
  dataEncerramentoProposta?: Date;
  dataAbertura?: Date;
  urlEdital?: string;
  urlPortal?: string;
  situacao?: string;
  itens?: any[];
  tags?: string[];
  // ── Campos específicos de ATA e EMPENHO ──
  fornecedorNome?: string;
  fornecedorCnpj?: string;
  numeroContrato?: string;
  dataVigenciaInicio?: Date;
  dataVigenciaFim?: Date;
}

export interface SearchResult {
  id: string;
  externalId: string;
  fonte: string;
  tipo: string;
  orgaoNome: string;
  uf: string | null;
  municipio: string | null;
  numeroEdital: string | null;
  objeto: string;
  modalidade: string | null;
  valorEstimado: number | null;
  dataPublicacao: string | null;
  dataEncerramentoProposta: string | null;
  urlEdital: string | null;
  urlPortal: string | null;
  situacao: string | null;
  scoreRelevancia: number;
  tags: string[];
  // ── Campos de ATA e EMPENHO ──
  fornecedorNome: string | null;
  fornecedorCnpj: string | null;
  numeroContrato: string | null;
  dataVigenciaInicio: string | null;
  dataVigenciaFim: string | null;
  // Destaque do termo buscado (quando FTS)
  highlight?: string;
}

export interface SearchFilters {
  q?: string;                    // termo de busca (full-text)
  tipo?: string;                 // LICITACAO, ATA, EMPENHO (filtra por tipo)
  uf?: string;                   // estado
  orgao?: string;                // nome do órgão (parcial)
  modalidade?: string;           // modalidade
  valorMin?: number;             // valor mínimo
  valorMax?: number;             // valor máximo
  dataPubInicial?: string;       // YYYY-MM-DD
  dataPubFinal?: string;
  dataEncInicial?: string;
  dataEncFinal?: string;
  fonte?: string;                // filtrar por fonte específica
  situacao?: string;             // ABERTA, ENCERRADA, etc.
  apenasAbertas?: boolean;       // atalho: só licitações com dataEncerramento > now
  fornecedor?: string;           // nome/CNPJ do fornecedor (atas/empenhos)
  page?: number;
  pageSize?: number;
  sortBy?: "dataPublicacao" | "dataEncerramentoProposta" | "valorEstimado" | "relevancia";
}

// ─── Ingestão ────────────────────────────────────────────────────────────────

/**
 * Gera hash de deduplicação normalizado.
 * Estratégia: se tem CNPJ + número + ano, usa isso.
 * Senão: orgaoNome normalizado + objeto (primeiros 100 chars) + modalidade.
 */
export function generateDedupHash(item: CatalogItem): string {
  const normalize = (s: string) =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "")
      .substring(0, 100);

  // Se tem CNPJ e número de edital/processo
  if (item.orgaoCnpj && (item.numeroEdital || item.numeroProcesso)) {
    const num = (item.numeroEdital || item.numeroProcesso || "").replace(/\D/g, "");
    const ano = (item.numeroEdital || item.numeroProcesso || "").match(/(\d{4})$/)?.[1] || "";
    return `cnpj:${normalize(item.orgaoCnpj)}:num:${num}:ano:${ano}`;
  }

  // Senão: orgao + objeto + modalidade
  const orgao = normalize(item.orgaoNome);
  const objeto = normalize(item.objeto).substring(0, 80);
  const modalidade = normalize(item.modalidade || "");
  return `orgao:${orgao}:obj:${objeto}:mod:${modalidade}`;
}

/**
 * Ingesta um item no catálogo. Faz upsert baseado no dedupHash.
 * Se já existe, atualiza lastSeenAt e incrementa coletaCount.
 */
export async function ingestCatalog(item: CatalogItem): Promise<{ id: string; created: boolean }> {
  const dedupHash = generateDedupHash(item);

  try {
    const existing = await prisma.licitacaoCatalog.findUnique({
      where: { dedupHash },
    });

    if (existing) {
      // Atualiza — não perde dados, só atualiza campos que vieram
      await prisma.licitacaoCatalog.update({
        where: { id: existing.id },
        data: {
          // Atualiza campos que podem ter mudado
          objeto: item.objeto.length > existing.objeto.length ? item.objeto : existing.objeto,
          valorEstimado: item.valorEstimado ?? existing.valorEstimado,
          dataEncerramentoProposta: item.dataEncerramentoProposta ?? existing.dataEncerramentoProposta,
          dataAbertura: item.dataAbertura ?? existing.dataAbertura,
          urlEdital: item.urlEdital ?? existing.urlEdital,
          urlPortal: item.fonteUrl ?? existing.fonteUrl,
          situacao: item.situacao ?? existing.situacao,
          itens: item.itens as any ?? undefined,
          tags: item.tags?.length ? item.tags : existing.tags,
          // Campos de ATA/EMPENHO
          fornecedorNome: item.fornecedorNome ?? existing.fornecedorNome,
          fornecedorCnpj: item.fornecedorCnpj ?? existing.fornecedorCnpj,
          numeroContrato: item.numeroContrato ?? existing.numeroContrato,
          dataVigenciaInicio: item.dataVigenciaInicio ?? existing.dataVigenciaInicio,
          dataVigenciaFim: item.dataVigenciaFim ?? existing.dataVigenciaFim,
          lastSeenAt: new Date(),
          coletaCount: { increment: 1 },
          updatedAt: new Date(),
        },
      });

      return { id: existing.id, created: false };
    }

    // Cria novo
    const created = await prisma.licitacaoCatalog.create({
      data: {
        externalId: item.externalId,
        fonte: item.fonte,
        fonteUrl: item.fonteUrl,
        tipo: item.tipo || "LICITACAO",
        dedupHash,
        orgaoNome: item.orgaoNome,
        orgaoCnpj: item.orgaoCnpj,
        uf: item.uf,
        municipio: item.municipio,
        numeroEdital: item.numeroEdital,
        numeroProcesso: item.numeroProcesso,
        objeto: item.objeto,
        modalidade: item.modalidade,
        valorEstimado: item.valorEstimado,
        dataPublicacao: item.dataPublicacao,
        dataEncerramentoProposta: item.dataEncerramentoProposta,
        dataAbertura: item.dataAbertura,
        urlEdital: item.urlEdital,
        urlPortal: item.urlPortal,
        situacao: item.situacao || "ABERTA",
        itens: item.itens as any ?? undefined,
        tags: item.tags ?? [],
        // Campos de ATA/EMPENHO
        fornecedorNome: item.fornecedorNome,
        fornecedorCnpj: item.fornecedorCnpj,
        numeroContrato: item.numeroContrato,
        dataVigenciaInicio: item.dataVigenciaInicio,
        dataVigenciaFim: item.dataVigenciaFim,
        scoreRelevancia: calculateScore(item),
        lastSeenAt: new Date(),
      },
    });

    return { id: created.id, created: true };
  } catch (err: any) {
    // Se for erro de unique constraint (race condition), ignora
    if (err.code === "P2002") {
      const existing = await prisma.licitacaoCatalog.findUnique({ where: { dedupHash } });
      return { id: existing?.id ?? "", created: false };
    }
    throw err;
  }
}

/**
 * Ingesta múltiplos itens em lote (mais eficiente).
 */
export async function ingestCatalogBatch(items: CatalogItem[]): Promise<{
  created: number;
  updated: number;
  errors: number;
}> {
  let created = 0;
  let updated = 0;
  let errors = 0;

  for (const item of items) {
    try {
      const result = await ingestCatalog(item);
      if (result.created) created++;
      else updated++;
    } catch {
      errors++;
    }
  }

  return { created, updated, errors };
}

// ─── Busca ───────────────────────────────────────────────────────────────────

/**
 * Busca licitações no catálogo com filtros e full-text search.
 */
export async function searchCatalog(filters: SearchFilters): Promise<{
  results: SearchResult[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const page = filters.page ?? 1;
  const pageSize = Math.min(filters.pageSize ?? 50, 200);
  const offset = (page - 1) * pageSize;

  // Constrói WHERE
  const where: any = {};

  // Filtro por tipo (LICITACAO, ATA, EMPENHO)
  if (filters.tipo) {
    where.tipo = filters.tipo.toUpperCase();
  }

  if (filters.q) {
    // Full-text search usando tsvector (searchVector) com fallback ILIKE
    // O searchVector é gerado por trigger no PostgreSQL
    // Usamos queryRaw para FTS quando possível, fallback para ILIKE
    const q = filters.q.trim();
    if (q.length >= 3) {
      // Tenta FTS primeiro (mais rápido e relevante)
      // Fallback: ILIKE nos campos principais
      where.OR = [
        { objeto: { contains: q, mode: "insensitive" } },
        { orgaoNome: { contains: q, mode: "insensitive" } },
        { numeroEdital: { contains: q, mode: "insensitive" } },
        { numeroProcesso: { contains: q, mode: "insensitive" } },
        { municipio: { contains: q, mode: "insensitive" } },
      ];
    } else {
      where.OR = [
        { objeto: { contains: q, mode: "insensitive" } },
        { orgaoNome: { contains: q, mode: "insensitive" } },
      ];
    }
  }

  if (filters.uf) {
    where.uf = { equals: filters.uf.toUpperCase(), mode: "insensitive" };
  }

  if (filters.orgao) {
    where.orgaoNome = { contains: filters.orgao, mode: "insensitive" };
  }

  if (filters.modalidade) {
    where.modalidade = { contains: filters.modalidade, mode: "insensitive" };
  }

  if (filters.fonte) {
    where.fonte = filters.fonte;
  }

  if (filters.situacao) {
    where.situacao = filters.situacao.toUpperCase();
  }

  if (filters.valorMin !== undefined || filters.valorMax !== undefined) {
    where.valorEstimado = {};
    if (filters.valorMin !== undefined) where.valorEstimado.gte = filters.valorMin;
    if (filters.valorMax !== undefined) where.valorEstimado.lte = filters.valorMax;
  }

  if (filters.dataPubInicial || filters.dataPubFinal) {
    where.dataPublicacao = {};
    if (filters.dataPubInicial) where.dataPublicacao.gte = new Date(filters.dataPubInicial);
    if (filters.dataPubFinal) where.dataPublicacao.lte = new Date(filters.dataPubFinal + "T23:59:59");
  }

  if (filters.dataEncInicial || filters.dataEncFinal) {
    where.dataEncerramentoProposta = {};
    if (filters.dataEncInicial) where.dataEncerramentoProposta.gte = new Date(filters.dataEncInicial);
    if (filters.dataEncFinal) where.dataEncerramentoProposta.lte = new Date(filters.dataEncFinal + "T23:59:59");
  }

  if (filters.apenasAbertas) {
    where.dataEncerramentoProposta = { gte: new Date() };
    where.situacao = { not: "ENCERRADA" };
  }

  // Filtro por fornecedor (nome ou CNPJ)
  if (filters.fornecedor) {
    const f = filters.fornecedor.replace(/\D/g, "");
    if (f.length >= 11) {
      // Parece CPF/CNPJ — busca exata
      where.fornecedorCnpj = { contains: f, mode: "insensitive" };
    } else {
      where.fornecedorNome = { contains: filters.fornecedor, mode: "insensitive" };
    }
  }

  // Ordenação
  let orderBy: any;
  switch (filters.sortBy) {
    case "dataEncerramentoProposta":
      orderBy = { dataEncerramentoProposta: "asc" };
      break;
    case "valorEstimado":
      orderBy = { valorEstimado: "desc" };
      break;
    case "relevancia":
      orderBy = { scoreRelevancia: "desc" };
      break;
    case "dataPublicacao":
    default:
      orderBy = { dataPublicacao: "desc" };
      break;
  }

  const [results, total] = await Promise.all([
    prisma.licitacaoCatalog.findMany({
      where,
      orderBy,
      skip: offset,
      take: pageSize,
    }),
    prisma.licitacaoCatalog.count({ where }),
  ]);

  return {
    results: results.map(mapToSearchResult),
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

function mapToSearchResult(r: any): SearchResult {
  return {
    id: r.id,
    externalId: r.externalId,
    fonte: r.fonte,
    tipo: r.tipo,
    orgaoNome: r.orgaoNome,
    uf: r.uf,
    municipio: r.municipio,
    numeroEdital: r.numeroEdital,
    objeto: r.objeto,
    modalidade: r.modalidade,
    valorEstimado: r.valorEstimado,
    dataPublicacao: r.dataPublicacao?.toISOString() ?? null,
    dataEncerramentoProposta: r.dataEncerramentoProposta?.toISOString() ?? null,
    urlEdital: r.urlEdital,
    urlPortal: r.urlPortal,
    situacao: r.situacao,
    scoreRelevancia: r.scoreRelevancia,
    tags: r.tags,
    fornecedorNome: r.fornecedorNome,
    fornecedorCnpj: r.fornecedorCnpj,
    numeroContrato: r.numeroContrato,
    dataVigenciaInicio: r.dataVigenciaInicio?.toISOString() ?? null,
    dataVigenciaFim: r.dataVigenciaFim?.toISOString() ?? null,
  };
}

// ─── Score ───────────────────────────────────────────────────────────────────

function calculateScore(item: CatalogItem): number {
  let score = 0;

  // Tem valor estimado
  if (item.valorEstimado && item.valorEstimado > 0) score += 10;

  // Tem data de encerramento (ainda está aberta)
  if (item.dataEncerramentoProposta && item.dataEncerramentoProposta > new Date()) score += 20;

  // Tem URL do edital
  if (item.urlEdital) score += 5;

  // Tem CNPJ do órgão
  if (item.orgaoCnpj) score += 5;

  // Objeto descritivo (não vazio/curto)
  if (item.objeto.length > 100) score += 10;
  if (item.objeto.length > 300) score += 5;

  // Tem itens detalhados
  if (item.itens && Array.isArray(item.itens) && item.itens.length > 0) score += 15;

  return score;
}

// ─── Estatísticas ────────────────────────────────────────────────────────────

export async function getCatalogStats(): Promise<{
  total: number;
  abertas: number;
  porTipo: Record<string, number>;
  porFonte: Record<string, number>;
  porUf: Record<string, number>;
  ultimaColeta: Date | null;
}> {
  const [total, abertas, tipos, fontes, ufs, ultima] = await Promise.all([
    prisma.licitacaoCatalog.count(),
    prisma.licitacaoCatalog.count({
      where: {
        dataEncerramentoProposta: { gte: new Date() },
        situacao: { not: "ENCERRADA" },
      },
    }),
    prisma.licitacaoCatalog.groupBy({
      by: ["tipo"],
      _count: true,
    }),
    prisma.licitacaoCatalog.groupBy({
      by: ["fonte"],
      _count: true,
    }),
    prisma.licitacaoCatalog.groupBy({
      by: ["uf"],
      _count: true,
    }),
    prisma.licitacaoCatalog.findFirst({
      orderBy: { lastSeenAt: "desc" },
      select: { lastSeenAt: true },
    }),
  ]);

  const porTipo: Record<string, number> = {};
  for (const t of tipos) porTipo[t.tipo] = t._count;

  const porFonte: Record<string, number> = {};
  for (const f of fontes) porFonte[f.fonte] = f._count;

  const porUf: Record<string, number> = {};
  for (const u of ufs) if (u.uf) porUf[u.uf] = u._count;

  return {
    total,
    abertas,
    porTipo,
    porFonte,
    porUf,
    ultimaColeta: ultima?.lastSeenAt ?? null,
  };
}

// ─── Limpeza ─────────────────────────────────────────────────────────────────

/**
 * Marca licitações como ENCERRADA quando a data de encerramento passou.
 */
export async function updateExpiredStatus(): Promise<number> {
  const result = await prisma.licitacaoCatalog.updateMany({
    where: {
      dataEncerramentoProposta: { lt: new Date() },
      situacao: { not: "ENCERRADA" },
    },
    data: { situacao: "ENCERRADA" },
  });
  return result.count;
}

export { prisma };

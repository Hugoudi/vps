/**
 * GET /api/licitantes/prospeccao-pncp/by-tier
 *
 * Retorna CNPJs agrupados por tier (A/B/C/D), com score calculado sobre o
 * HISTÓRICO COMPLETO de cada CNPJ no cache (todos os contratos, não só da data).
 *
 * O score considera:
 *   - Todos os contratos do CNPJ no PncpContratoCache (volume, valor, recência)
 *   - Diversidade de UFs em todo o histórico
 *   - Filtros (data, uf, tipo, emailStatus) aplicados só pra definir quais
 *     CNPJs aparecem na lista (não pra calcular o score)
 *
 * Query params:
 *   data       — data no formato YYYY-MM-DD (padrão: ontem)
 *   uf         — filtro opcional de UF
 *   tipo       — filtro opcional de tipoContratoId
 *   emailStatus — "todos" | "pendentes" | "enviados"
 *   tier       — "A" | "B" | "C" | "D" | "todos" (padrão: todos)
 *   limit      — máx CNPJs por tier (padrão: 100)
 *
 * Retorna: { tiers: { A: CnpjScore[], B: ..., C: ..., D: ... }, totalCnpjs }
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { calculateScore, type Tier } from "@/lib/lead-scoring/score";
import { ATA_EMPENHO_OR, tiposFilter } from "@/lib/ata-empenho";
import { getYesterdayBrasil } from "@/lib/utils";

export const runtime     = "nodejs";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const p        = req.nextUrl.searchParams;
  const uf       = p.get("uf")?.toUpperCase() ?? "";
  const tipoRaw  = p.get("tipo") ?? "";
  const tipoAE   = tipoRaw === "ae";
  const tipo     = !tipoAE && tipoRaw ? parseInt(tipoRaw) : null;
  const tiposCond = tiposFilter(p.get("tipos"));
  const tierFiltro = (p.get("tier") as Tier | "todos" | null) ?? "todos";
  const limit    = Math.max(1, Math.min(500, parseInt(p.get("limit") ?? "100") || 100));
  const emailStatus = p.get("emailStatus") as "todos" | "pendentes" | "enviados" | null;

  const dataStr = p.get("data") ?? getYesterdayBrasil();
  const dataInicio = new Date(dataStr + "T00:00:00.000Z");
  const dataFim    = new Date(dataStr + "T23:59:59.999Z");

  // Filtros de qualidade (mesmos do endpoint principal)
  const EXCLUIR_OBJETO_TERMOS = [
    "aliena", "comodato", "arrendamento", "concess", "cessão de uso",
    "doação", "leilão", "termo aditivo", "apostila", "rescis",
    "prorrog", "reajuste", "aditamento", "locação de imóvel",
    "aluguel de imóvel", "locação imóvel",
  ];
  const EXCLUIR_TIPO_TERMOS = [
    "aliena", "comodato", "arrendamento", "concess", "cess", "doação",
  ];
  const filtroObjeto = EXCLUIR_OBJETO_TERMOS.map((t) => ({ objeto:           { contains: t, mode: "insensitive" as const } }));
  const filtroTipo   = EXCLUIR_TIPO_TERMOS.map((t)   => ({ tipoContratoNome: { contains: t, mode: "insensitive" as const } }));

  // 1. Busca CNPJs da data selecionada (com filtros) — define quem aparece
  const whereData: any = {
    dataPublicacao: { gte: dataInicio, lte: dataFim },
    cnpjFornecedor: { not: null },
    ...(uf   ? { ufOrgao: uf }          : {}),
    ...(tipo ? { tipoContratoId: tipo } : {}),
    ...(tipoAE || tiposCond
      ? { AND: [...(tipoAE ? [{ OR: ATA_EMPENHO_OR }] : []), ...(tiposCond ? [tiposCond] : [])] }
      : {}),
    NOT: [...filtroObjeto, ...filtroTipo],
  };

  if (emailStatus === "enviados") {
    whereData.emailProspeccaoEnviadoEm = { not: null };
  } else if (emailStatus === "pendentes") {
    whereData.emailProspeccaoEnviadoEm = null;
  }

  // Pega só os CNPJs únicos da data (não os registros completos)
  const cnpjsDaData = await prisma.pncpContratoCache.findMany({
    where: whereData,
    select: { cnpjFornecedor: true, nomeFornecedor: true, emailFornecedor: true, pdfEmailExtraido: true },
    distinct: ["cnpjFornecedor"],
  });

  const cnpjSet = new Set(cnpjsDaData.map((c) => c.cnpjFornecedor).filter(Boolean) as string[]);
  if (cnpjSet.size === 0) {
    return NextResponse.json({ tiers: { A: [], B: [], C: [], D: [] }, totalCnpjs: 0 });
  }

  // 2. Para cada CNPJ, busca o HISTÓRICO COMPLETO no cache
  //    (todos os contratos, não só da data) pra calcular o score real
  const cnpjArray = Array.from(cnpjSet);
  const cnpjInfoMap = new Map<string, { nome: string; temEmail: boolean }>();
  for (const c of cnpjsDaData) {
    const cnpj = c.cnpjFornecedor;
    if (!cnpj) continue;
    cnpjInfoMap.set(cnpj, {
      nome: c.nomeFornecedor ?? "",
      temEmail: !!(c.emailFornecedor || c.pdfEmailExtraido),
    });
  }

  // Busca histórico completo em batch (todos os contratos de todos os CNPJs)
  const historico = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: { in: cnpjArray },
    },
    select: {
      cnpjFornecedor: true,
      valorGlobal: true,
      dataPublicacao: true,
      ufOrgao: true,
      emailFornecedor: true,
      pdfEmailExtraido: true,
    },
  });

  // 3. Agrupa por CNPJ e calcula score sobre o histórico completo
  const grupos = new Map<string, {
    cnpj: string;
    totalContratos: number;
    valorTotal: number;
    ultimaData: Date | null;
    ufs: Set<string>;
    temEmail: boolean;
  }>();

  for (const h of historico) {
    const cnpj = h.cnpjFornecedor;
    if (!cnpj) continue;
    if (!grupos.has(cnpj)) {
      grupos.set(cnpj, {
        cnpj,
        totalContratos: 0,
        valorTotal: 0,
        ultimaData: null,
        ufs: new Set<string>(),
        temEmail: false,
      });
    }
    const g = grupos.get(cnpj)!;
    g.totalContratos++;
    g.valorTotal += h.valorGlobal ?? 0;
    if (h.dataPublicacao) {
      if (!g.ultimaData || h.dataPublicacao > g.ultimaData) {
        g.ultimaData = h.dataPublicacao;
      }
    }
    if (h.ufOrgao) g.ufs.add(h.ufOrgao);
    if (h.emailFornecedor || h.pdfEmailExtraido) g.temEmail = true;
  }

  // 4. Calcula score e agrupa por tier
  const tiers: Record<Tier, any[]> = { A: [], B: [], C: [], D: [] };

  for (const [, g] of grupos) {
    const info = cnpjInfoMap.get(g.cnpj);
    if (!info) continue; // CNPJ não está na data filtrada

    const scoreResult = calculateScore({
      totalContratos: g.totalContratos,
      valorTotal: g.valorTotal,
      ultimoContrato: g.ultimaData?.toISOString() ?? null,
      ufsAtuacao: Array.from(g.ufs),
    });

    tiers[scoreResult.tier].push({
      cnpj: g.cnpj,
      nome: info.nome,
      score: scoreResult.score,
      tier: scoreResult.tier,
      breakdown: scoreResult.breakdown,
      totalContratos: g.totalContratos,
      valorTotal: g.valorTotal,
      ufs: Array.from(g.ufs),
      ultimaData: g.ultimaData?.toISOString() ?? null,
      temEmail: g.temEmail,
    });
  }

  // 5. Ordena: CNPJs com email primeiro (prioridade de prospecção), depois score desc
  for (const t of ["A", "B", "C", "D"] as Tier[]) {
    tiers[t].sort((a, b) => Number(b.temEmail) - Number(a.temEmail) || b.score - a.score);
    tiers[t] = tiers[t].slice(0, limit);
  }

  const totalCnpjs = cnpjArray.length;

  if (tierFiltro !== "todos" && tiers[tierFiltro]) {
    return NextResponse.json({
      tier: tierFiltro,
      cnpjs: tiers[tierFiltro],
      total: tiers[tierFiltro].length,
      totalCnpjs,
    });
  }

  return NextResponse.json({
    tiers,
    totalCnpjs,
    counts: {
      A: tiers.A.length,
      B: tiers.B.length,
      C: tiers.C.length,
      D: tiers.D.length,
    },
  });
}

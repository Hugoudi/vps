/**
 * GET /api/licitantes/prospeccao-pncp
 *
 * Retorna contratos do PNCP a partir do cache local (PncpContratoCache).
 * Fallback para API do PNCP direto se não houver dados no cache para a data.
 * v2025-06-21: filtros qualidade + tamanhoPagina=100
 *
 * Query params:
 *   data       — data no formato YYYY-MM-DD (padrão: ontem)
 *   uf         — filtro opcional de UF
 *   tipo       — filtro opcional de tipoContratoId (ex: 1=Contrato, 7=Empenho)
 *   pagina     — página (padrão: 1)
 *   limit      — itens por página (padrão: 50, máx: 100)
 *   emailStatus — "todos" | "pendentes" | "enviados"
 */

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { classifyContrato } from "@/lib/classify-contrato";
import { ATA_EMPENHO_OR, isAtaOuEmpenho, tiposFilter } from "@/lib/ata-empenho";
import { logger } from "@/lib/logger";
import { getYesterdayBrasil } from "@/lib/utils";

export const runtime     = "nodejs";
export const maxDuration = 300;

/**
 * Converte "17503475000101-2-000422/2026" → "https://pncp.gov.br/app/contratos/17503475000101/2026/422"
 * Formato portal: /app/contratos/{cnpj}/{ano}/{seq_sem_zeros}
 */
function pncpContratoUrl(numeroControlePNCP: string | null | undefined): string | null {
  if (!numeroControlePNCP) return null;
  const m = numeroControlePNCP.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const cnpj = m[1];
  const seq  = parseInt(m[2], 10); // remove zeros à esquerda
  const ano  = m[3];
  return `https://pncp.gov.br/app/contratos/${cnpj}/${ano}/${seq}`;
}


export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const p        = req.nextUrl.searchParams;
  const uf       = p.get("uf")?.toUpperCase() ?? "";
  const tipoRaw  = p.get("tipo") ?? "";
  const tipoAE   = tipoRaw === "ae"; // Atas & Empenhos: recorte semântico
  const tipo     = !tipoAE && tipoRaw ? parseInt(tipoRaw) : null;
  const tiposRaw = p.get("tipos") ?? ""; // multi-select: atas,empenhos,contratos,outros
  const tiposCond = tiposFilter(tiposRaw);
  const pagina   = Math.max(1, parseInt(p.get("pagina") ?? "1") || 1);
  const limit    = Math.max(10, Math.min(10000, parseInt(p.get("limit") ?? "200") || 200));
  const emailStatus = p.get("emailStatus") as "todos" | "pendentes" | "enviados" | null;

  // Data: ontem no fuso Brasil por padrão (PNCP consolida com atraso de 1 dia)
  const dataStr = p.get("data") ?? getYesterdayBrasil();
  const dataInicio = new Date(dataStr + "T00:00:00.000Z");
  const dataFim    = new Date(dataStr + "T23:59:59.999Z");

  // ── Filtros de qualidade (mesmos do envio de email) ────────────────────────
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

  // ── Filtro base (reutilizado em count + findMany) ─────────────────────────
  const whereBase: any = {
    dataPublicacao: { gte: dataInicio, lte: dataFim },
    ...(uf   ? { ufOrgao: uf }          : {}),
    ...(tipo ? { tipoContratoId: tipo } : {}),
    ...(tipoAE || tiposCond
      ? { AND: [...(tipoAE ? [{ OR: ATA_EMPENHO_OR }] : []), ...(tiposCond ? [tiposCond] : [])] }
      : {}),
    NOT: [...filtroObjeto, ...filtroTipo],
  };

  if (emailStatus === "enviados") {
    whereBase.emailProspeccaoEnviadoEm = { not: null };
  } else if (emailStatus === "pendentes") {
    whereBase.emailProspeccaoEnviadoEm = null;
    whereBase.OR = [
      { emailFornecedor: { not: null } },
      { pdfEmailExtraido: { not: null } },
    ];
  }
  const totalCache = await prisma.pncpContratoCache.count({ where: whereBase });

  const fromCache = totalCache > 0;

  let homologacoes: any[] = [];
  let totalRegistros = 0;
  let totalPaginas   = 1;
  let totalCnpjs     = 0;
  let totalCnpjsComEmail = 0;
  let totalEnviados = 0;
  let totalPendentes = 0;

  if (fromCache) {
    // ── Ler do banco ─────────────────────────────────────────────────────────
    const [rows, total, cnpjsUnicos, cnpjsComEmail, enviados, pendentes] = await Promise.all([
      prisma.pncpContratoCache.findMany({
        where:   whereBase,
        orderBy: [
          { emailFornecedor: { sort: "asc", nulls: "last" } },
          { pdfEmailExtraido: { sort: "asc", nulls: "last" } },
          { dataPublicacao: "desc" },
        ],
        skip:    (pagina - 1) * limit,
        take:    limit,
      }),
      prisma.pncpContratoCache.count({ where: whereBase }),
      prisma.pncpContratoCache.groupBy({
        by: ["cnpjFornecedor"],
        where: { ...whereBase, cnpjFornecedor: { not: null } },
        _count: { cnpjFornecedor: true },
      }).then((r) => r.length),
      prisma.pncpContratoCache.groupBy({
        by: ["cnpjFornecedor"],
        where: {
          ...whereBase,
          cnpjFornecedor: { not: null },
          OR: [
            { emailFornecedor: { not: null } },
            { pdfEmailExtraido: { not: null } },
          ],
        },
        _count: { cnpjFornecedor: true },
      }).then((r) => r.length),
      prisma.pncpContratoCache.count({
        where: {
          ...whereBase,
          emailProspeccaoEnviadoEm: { not: null },
        },
      }),
      prisma.pncpContratoCache.count({
        where: {
          ...whereBase,
          emailProspeccaoEnviadoEm: null,
          OR: [
            { emailFornecedor: { not: null } },
            { pdfEmailExtraido: { not: null } },
          ],
        },
      }),
    ]);

    totalRegistros = total;
    totalPaginas   = Math.ceil(total / limit);
    totalCnpjs     = cnpjsUnicos;
    totalCnpjsComEmail = cnpjsComEmail;
    totalEnviados  = enviados;
    totalPendentes = pendentes;

    // Monta resposta com dados do cache
    homologacoes = rows.map((row) => {
      return {
        numeroControlePNCP:       row.numeroControlePNCP,
        numeroContratoEmpenho:    row.numeroContratoEmpenho,
        numeroControlePncpCompra: row.numeroControlePncpCompra,
        numeroPregao:             row.processo,
        tipoContratoId:           row.tipoContratoId,
        tipoContrato:             row.tipoContratoNome,
        objeto:                   row.objeto,
        valorGlobal:              row.valorGlobal,
        dataVigenciaInicio:       row.dataVigenciaInicio,
        dataVigenciaFim:          row.dataVigenciaFim,
        dataPublicacao:           row.dataPublicacao,
        urlContrato:              pncpContratoUrl(row.numeroControlePNCP) ?? row.urlContrato ?? null,
        pdfTipoDocumento:         row.pdfTipoDocumento,
        pdfNumeroDocumento:       row.pdfNumeroDocumento,
        pdfVigenciaInicio:        row.pdfVigenciaInicio,
        pdfVigenciaFim:           row.pdfVigenciaFim,
        pdfEmailExtraido:         row.pdfEmailExtraido,
        totalItensCompra:         row.totalItensCompra,
        itensCompra:              row.itensCompra,
        enrichedAt:               row.enrichedAt,
        pdfParsedAt:              row.pdfParsedAt,
        itensFetchedAt:           row.itensFetchedAt,
        fornecedor: {
          cnpj:          row.cnpjFornecedor,
          nome:          row.nomeFornecedor,
          nomeFantasia:  row.nomeFantasiaFornecedor  ?? null,
          email:         row.emailFornecedor         ?? row.pdfEmailExtraido ?? null,
          telefone:      row.telefoneFornecedor      ?? null,
          porte:         row.porteFornecedor         ?? null,
          cnae:          row.cnaeFornecedor          ?? null,
          cnaeDescricao: row.cnaeDescricaoFornecedor ?? null,
          dataAbertura:  null,
        },
        orgao: {
          cnpj:      row.cnpjOrgao,
          nome:      row.nomeOrgao,
          uf:        row.ufOrgao,
          municipio: row.municipioOrgao,
        },
      };
    });
  } else {
    // ── Fallback: buscar direto na API do PNCP ────────────────────────────────
    const dataFmt = dataStr.replace(/-/g, "");

    try {
      let allItems: any[] = [];
      let pncpTotalRegistros = 0;
      let pncpTotalPaginas   = 1;

      // Busca multiplas paginas do PNCP ate ter 'limit' itens
      // tamanhoPagina=100 é o máximo seguro da API PNCP (não aceita 1000)
      const tamanhoPagina = 100;
      const maxPaginasPNCP = Math.ceil(limit / tamanhoPagina) + 2;
      let paginaPNCP = 1;
      let tentativas = 0;
      while (allItems.length < limit && tentativas < maxPaginasPNCP) {
        const url = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataFmt}&dataFinal=${dataFmt}&pagina=${paginaPNCP}&tamanhoPagina=${tamanhoPagina}${uf ? `&uf=${uf}` : ""}`;
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          signal:  AbortSignal.timeout(30000),
        });
        if (res.status === 204 || !res.ok) break;
        const j = await res.json().catch(() => null);
        const items = j?.data ?? [];
        if (items.length === 0) break;
        if (tentativas === 0) {
          pncpTotalRegistros = j?.totalRegistros ?? 0;
          pncpTotalPaginas   = j?.totalPaginas   ?? 1;
        }
        allItems = allItems.concat(items);
        paginaPNCP++;
        tentativas++;
      }

      if (allItems.length === 0) {
        return NextResponse.json({
          data: [], totalRegistros: 0, totalPaginas: 1,
          numeroPagina: pagina, dataConsulta: dataStr, fromCache: false,
          semCache: true,
          msg: "Dados ainda não disponíveis no cache. O cron roda às 07h30. Tente uma data anterior.",
        });
      }

      // Salva contratos no cache para que o enriquecimento posterior funcione
      const upsertPromises = allItems.map((c: any) => {
        const numeroControlePNCP = c.numeroControlePNCP;
        if (!numeroControlePNCP) return Promise.resolve();
        return prisma.pncpContratoCache.upsert({
          where:  { numeroControlePNCP },
          update: {},  // não sobrescreve dados já enriquecidos
          create: {
            id:                       randomUUID(),
            numeroControlePNCP,
            dataPublicacao:           c.dataPublicacaoPncp ? new Date(c.dataPublicacaoPncp) : new Date(dataStr),
            tipoContratoId:           c.tipoContrato?.id          ?? null,
            tipoContratoNome:         c.tipoContrato?.nome        ?? null,
            cnpjFornecedor:           c.niFornecedor?.replace(/\D/g, "") ?? null,
            nomeFornecedor:           c.nomeRazaoSocialFornecedor  ?? null,
            cnpjOrgao:                c.orgaoEntidade?.cnpj        ?? null,
            nomeOrgao:                c.orgaoEntidade?.razaoSocial ?? null,
            ufOrgao:                  c.orgaoEntidade?.ufSigla     ?? c.unidadeOrgao?.ufSigla ?? null,
            municipioOrgao:           c.unidadeOrgao?.municipioNome ?? null,
            objeto:                   c.objetoContrato             ?? null,
            valorGlobal:              c.valorGlobal                ?? null,
            dataVigenciaInicio:       c.dataVigenciaInicio ? new Date(c.dataVigenciaInicio) : null,
            dataVigenciaFim:          c.dataVigenciaFim   ? new Date(c.dataVigenciaFim)   : null,
            numeroContratoEmpenho:    c.numeroContratoEmpenho      ?? null,
            numeroControlePncpCompra: c.numeroControlePncpCompra   ?? null,
            processo:                 c.processo                   ?? null,
            urlContrato:              pncpContratoUrl(c.numeroControlePNCP),
            ...classifyContrato({
              objeto:        c.objetoContrato ?? null,
              valorGlobal:   c.valorGlobal    ?? null,
              cnae:          null,
              cnaeDescricao: null,
            }),
          },
        }).catch(() => {});
      });
      // fire-and-forget: não bloqueia a resposta
      Promise.all(upsertPromises).catch(() => {});

      // Aplica filtros de qualidade também no fallback
      let filtrados = allItems.filter((c: any) => {
        const obj = (c.objetoContrato ?? "").toLowerCase();
        const tipoNome = (c.tipoContrato?.nome ?? "").toLowerCase();
        if (EXCLUIR_OBJETO_TERMOS.some((t) => obj.includes(t))) return false;
        if (EXCLUIR_TIPO_TERMOS.some((t) => tipoNome.includes(t))) return false;
        return true;
      });

      // Recorte Atas & Empenhos no fallback também
      if (tipoAE) {
        filtrados = filtrados.filter((c: any) =>
          isAtaOuEmpenho(c.objetoContrato, c.tipoContrato?.id, c.tipoContrato?.nome)
        );
      }

      homologacoes = filtrados.map((c: any) => {
        const cnpj = c.niFornecedor?.replace(/\D/g, "") ?? null;
        return {
          numeroControlePNCP:       c.numeroControlePNCP       ?? null,
          numeroContratoEmpenho:    c.numeroContratoEmpenho     ?? null,
          numeroControlePncpCompra: c.numeroControlePncpCompra  ?? null,
          numeroPregao:             c.processo                  ?? null,
          tipoContrato:             c.tipoContrato?.nome        ?? null,
          objeto:                   c.objetoContrato            ?? null,
          valorGlobal:              c.valorGlobal               ?? null,
          dataVigenciaInicio:       c.dataVigenciaInicio        ?? null,
          dataVigenciaFim:          c.dataVigenciaFim           ?? null,
          dataPublicacao:           c.dataPublicacaoPncp        ?? null,
          urlContrato:              pncpContratoUrl(c.numeroControlePNCP),
          fornecedor: {
            cnpj,
            nome:          c.nomeRazaoSocialFornecedor ?? null,
            nomeFantasia:  null,
            email:         null,
            telefone:      null,
            porte:         null,
            cnae:          null,
            cnaeDescricao: null,
            dataAbertura:  null,
          },
          orgao: {
            cnpj:      c.orgaoEntidade?.cnpj        ?? null,
            nome:      c.orgaoEntidade?.razaoSocial ?? null,
            uf:        c.orgaoEntidade?.ufSigla     ?? c.unidadeOrgao?.ufSigla ?? null,
            municipio: c.unidadeOrgao?.municipioNome ?? null,
          },
        };
      });

      totalRegistros = filtrados.length;
      totalPaginas   = Math.ceil(filtrados.length / limit) || 1;
    } catch {
      return NextResponse.json({ error: "Erro ao buscar dados do PNCP" }, { status: 502 });
    }
  }

  return NextResponse.json({
    data:             homologacoes,
    totalRegistros,
    totalPaginas,
    totalCnpjs,
    totalCnpjsComEmail,
    totalEnviados,
    totalPendentes,
    numeroPagina:     pagina,
    paginasRestantes: Math.max(0, totalPaginas - pagina),
    dataConsulta:     dataStr,
    filtroUf:         uf   || null,
    filtroTipo:       tiposRaw || (tipoAE ? "ae" : (tipo || null)),
    fromCache,
  });
}

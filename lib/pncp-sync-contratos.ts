/**
 * Sync diário de contratos/empenhos do PNCP → PncpContratoCache.
 *
 * Extraído de app/api/cron/pncp-contratos-cache/route.ts para poder rodar
 * LOCALMENTE (scripts/pipeline-diario.ts) sem o limite de 300s do Vercel.
 * A rota chama esta mesma função com timeBudgetMs curto.
 *
 * Passos:
 *   1. Baixa todas as páginas de /contratos do PNCP para a data
 *   2. Bulk upsert (SQL raw, lotes de 500 — ~0.5ms/contrato)
 *   3. (opcional) Parse de PDF — email declarado no documento
 *   4. (opcional) Enriquecimento Receita/cnpj.ws para quem ficou sem email
 */
import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { enrichCnpj, extractPncpPdfData, fetchPncpCompraItens } from "@/lib/enrich-cnpj";
import { classifyContrato } from "@/lib/classify-contrato";
import { calculateScore } from "@/lib/lead-scoring/score";

// ── Filtro de elegibilidade para prospecção (mesmos termos do envio) ─────────
// Modo `apenasElegiveis`: só grava no cache o que pode virar email — economia
// de disco na Neon (descarta aditivos, alienações, microcompras, etc.).
const EXCLUIR_OBJETO_TERMOS = [
  "aliena", "comodato", "arrendamento", "concess", "cessão de uso",
  "doação", "leilão", "termo aditivo", "apostila", "rescis",
  "prorrog", "reajuste", "aditamento", "locação de imóvel",
  "aluguel de imóvel", "locação imóvel",
];
const EXCLUIR_TIPO_TERMOS = [
  "aliena", "comodato", "arrendamento", "concess", "cess", "doação",
];

/** Espelha GRUPO_* de lib/ata-empenho.ts em JS puro (o item ainda é JSON do PNCP). */
function grupoTipo(c: any): "atas" | "empenhos" | "contratos" | "outros" {
  const id = c.tipoContrato?.id ?? null;
  const tn = (c.tipoContrato?.nome ?? "").toLowerCase();
  if (id === 99 || id === 5 || tn.includes("ata de registro") || tn.includes("ades")) return "atas";
  if (id === 7 || id === 9 || tn.includes("empenho")) return "empenhos";
  if (id === 1 || id === 12 || tn.includes("contrato")) return "contratos";
  return "outros";
}

function itemElegivel(c: any, tiposSel: Set<string> | null, valorMinimo: number, valorMaximo: number): boolean {
  const obj = (c.objetoContrato ?? "").toLowerCase();
  const tn  = (c.tipoContrato?.nome ?? "").toLowerCase();
  if (EXCLUIR_OBJETO_TERMOS.some((t) => obj.includes(t))) return false;
  if (EXCLUIR_TIPO_TERMOS.some((t) => tn.includes(t)))   return false;
  const v = c.valorGlobal ?? 0;
  if (valorMinimo > 0 && v < valorMinimo) return false;
  if (valorMaximo > 0 && v > valorMaximo) return false;
  if (tiposSel && !tiposSel.has(grupoTipo(c))) return false;
  return true;
}

/**
 * Calcula tier/score de prospecção para os CNPJs da data e grava em
 * prospeccaoTier/prospeccaoScore — o envio lê a coluna em vez de
 * recalcular histórico a cada disparo (e o cache seletivo não precisa
 * guardar o histórico completo pra isso).
 */
export async function marcarProspeccaoTiers(dataISO: string): Promise<Record<string, number>> {
  const ini = new Date(dataISO + "T00:00:00.000Z");
  const fim = new Date(dataISO + "T23:59:59.999Z");
  // Só candidatos reais: tier só importa pra quem tem email e pode entrar
  // na fila. Marcar os 4-5 mil CNPJs do dia é desperdício — o pool com
  // email é ~10-20% disso.
  const doDia = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: ini, lte: fim },
      cnpjFornecedor: { not: null },
      OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
    },
    select: { cnpjFornecedor: true },
    distinct: ["cnpjFornecedor"],
  });
  const cnpjs = doDia.map((r) => r.cnpjFornecedor).filter(Boolean) as string[];
  const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
  if (cnpjs.length === 0) return counts;

  const hist = await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: { in: cnpjs } },
    select: { cnpjFornecedor: true, valorGlobal: true, dataPublicacao: true, ufOrgao: true },
  });
  const grupos = new Map<string, { n: number; valor: number; ultima: Date | null; ufs: Set<string> }>();
  for (const h of hist) {
    const c = h.cnpjFornecedor!;
    const g = grupos.get(c) ?? { n: 0, valor: 0, ultima: null, ufs: new Set<string>() };
    g.n++; g.valor += h.valorGlobal ?? 0;
    if (h.dataPublicacao && (!g.ultima || h.dataPublicacao > g.ultima)) g.ultima = h.dataPublicacao;
    if (h.ufOrgao) g.ufs.add(h.ufOrgao);
    grupos.set(c, g);
  }
  // updateMany por CNPJ — ~poucos mil CNPJs/dia, escrita barata
  for (const [cnpj, g] of grupos) {
    const s = calculateScore({
      totalContratos: g.n, valorTotal: g.valor,
      ultimoContrato: g.ultima?.toISOString() ?? null,
      ufsAtuacao: Array.from(g.ufs),
    });
    counts[s.tier]++;
    await prisma.pncpContratoCache.updateMany({
      where: { cnpjFornecedor: cnpj },
      data:  { prospeccaoTier: s.tier, prospeccaoScore: s.score },
    }).catch(() => {});
  }
  return counts;
}

export interface SyncContratosOptions {
  /** Orçamento de tempo em ms. Local: Infinity. Vercel: ~280_000. */
  timeBudgetMs?: number;
  /** Pula passos 3-4 (só cache rápido) */
  skipEnrich?: boolean;
  /** Máx páginas PNCP (100 contratos/página) */
  maxPaginas?: number;
  /** Orçamento do passo PDF em ms */
  maxPdfMs?: number;
  /** Orçamento do passo enrich em ms */
  maxEnrichMs?: number;
  /** Máx linhas a parsear PDF */
  maxPdfRows?: number;
  /** Só grava docs elegíveis pra prospecção (tipo, valor, qualidade) —
   *  economia de disco: Neon vira fila pronta, não depósito */
  apenasElegiveis?: boolean;
  /** Recorte de tipos no modo elegível: "atas,empenhos,contratos,outros" */
  tiposParam?: string;
  /** Early-stop: para de paginar quando já gravou N elegíveis (modo apenasElegiveis) */
  alvoElegiveis?: number;
  /** Early-stop: para passos PDF/enrich quando N CNPJs já têm email */
  alvoEmails?: number;
  /** Retomada: pula o download das páginas e vai direto aos passos PDF/enrich
   *  sobre o que já está no cache (útil após rate-limit do PNCP) */
  pularFetch?: boolean;
  /** Faixa de valor no modo elegível (default 5000–500000) */
  valorMinimo?: number;
  valorMaximo?: number;
  /** Marca prospeccaoTier/Score ao final do sync (default: true) */
  marcarTiers?: boolean;
  /** Loga progresso por página/etapa no console (painel local) */
  verbose?: boolean;
}

export interface SyncContratosResult {
  ok: boolean;
  data: string;
  totalRegistros: number;
  totalPaginas: number;
  inseridos: number;
  ignorados: number;
  erros: number;
  pdfParsed: number;
  pdfErros: number;
  itemsFetched: number;
  enrichidos: number;
  enrichErros: number;
  enrichPendentes: number;
  incompleto: boolean;
  msg?: string;
}

function pncpContratoUrl(ctrl: string | null | undefined): string | null {
  if (!ctrl) return null;
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}`;
}

function toYYYYMMDD(d: Date) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchPagina(dataFmt: string, pagina: number): Promise<{ data: any[]; totalPaginas: number; totalRegistros: number } | null> {
  const url = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataFmt}&dataFinal=${dataFmt}&pagina=${pagina}&tamanhoPagina=100`;
  // Tenta até 3 vezes — PNCP pode estar lento/instável
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 204) return { data: [], totalPaginas: 0, totalRegistros: 0 };
      if (!res.ok) { if (tentativa < 3) { await delay(2000); continue; } return null; }
      const j = await res.json().catch(() => null);
      if (!j) { if (tentativa < 3) { await delay(2000); continue; } return null; }
      return {
        data:           j.data          ?? [],
        totalPaginas:   j.totalPaginas  ?? 1,
        totalRegistros: j.totalRegistros ?? 0,
      };
    } catch {
      if (tentativa < 3) { await delay(2000); continue; }
      return null;
    }
  }
  return null;
}

export async function syncPncpContratos(dataISO: string, opts: SyncContratosOptions = {}): Promise<SyncContratosResult> {
  const {
    timeBudgetMs = 280_000,
    skipEnrich   = false,
    maxPaginas   = 200,
    maxPdfMs     = 60_000,
    maxEnrichMs  = 60_000,
    maxPdfRows   = 15,
    apenasElegiveis = false,
    tiposParam,
    valorMinimo = 5000,
    valorMaximo = 500000,
    alvoElegiveis,
    alvoEmails,
    pularFetch = false,
    verbose = false,
  } = opts;

  const tiposSel = tiposParam
    ? new Set(tiposParam.split(",").map((s) => s.trim()).filter((s) => ["atas", "empenhos", "contratos", "outros"].includes(s)))
    : null;
  const tiposSelEfetivo = tiposSel && tiposSel.size > 0 && tiposSel.size < 4 ? tiposSel : null;

  const startTime = Date.now();
  const overBudget = () => Date.now() - startTime > timeBudgetMs;
  const vlog = (msg: string) => {
    if (!verbose) return;
    const s = Math.round((Date.now() - startTime) / 1000);
    console.log(`  [sync ${s}s] ${msg}`);
  };

  const dataAlvo = new Date(dataISO + "T12:00:00");
  const dataFmt  = toYYYYMMDD(dataAlvo);

  const empty: SyncContratosResult = {
    ok: true, data: dataISO, totalRegistros: 0, totalPaginas: 0,
    inseridos: 0, ignorados: 0, erros: 0,
    pdfParsed: 0, pdfErros: 0, itemsFetched: 0,
    enrichidos: 0, enrichErros: 0, enrichPendentes: 0,
    incompleto: false,
  };

  // Descobrir total de páginas (pulado em modo retomada)
  const primeira = pularFetch ? null : await fetchPagina(dataFmt, 1);
  if (!pularFetch) {
    if (!primeira) {
      return { ...empty, ok: false, msg: "PNCP não respondeu na página 1" };
    }
    if (primeira.data.length === 0) {
      return { ...empty, msg: "Sem dados no PNCP para esta data" };
    }
  }

  const totalPaginas   = primeira?.totalPaginas ?? 0;
  const totalRegistros = primeira?.totalRegistros ?? 0;
  vlog(pularFetch
    ? "retomada — pulando download, usando registros já no cache"
    : `PNCP: ${totalRegistros} registros em ${totalPaginas} páginas${maxPaginas < totalPaginas ? ` (limitado a ${maxPaginas})` : ""}`);

  let inseridos  = 0;
  let ignorados  = 0;
  let erros      = 0;

  // Bulk upsert via SQL raw — 1 round-trip ao DB por lote (vs 200 com Prisma upsert)
  const BULK_BATCH = 500;
  const upsertLote = async (itemsAll: any[]) => {
    // Modo seletivo: descarta antes de gravar — só entra no cache o que
    // pode virar email (qualidade + faixa de valor + tipos escolhidos)
    const items = apenasElegiveis
      ? itemsAll.filter((c) => itemElegivel(c, tiposSelEfetivo, valorMinimo, valorMaximo))
      : itemsAll;
    ignorados += itemsAll.length - items.length;
    for (let i = 0; i < items.length; i += BULK_BATCH) {
      if (overBudget()) break;
      const batch = items.slice(i, i + BULK_BATCH).filter((c) => c.numeroControlePNCP);
      if (batch.length === 0) continue;

      const values: any[] = [];
      const placeholders: string[] = [];
      let paramIdx = 1;

      for (const c of batch) {
        const cls = classifyContrato({
          objeto:        c.objetoContrato ?? null,
          valorGlobal:   c.valorGlobal    ?? null,
          cnae:          null,
          cnaeDescricao: null,
        });

        values.push(
          randomUUID(),
          c.numeroControlePNCP,
          c.dataPublicacaoPncp ? new Date(c.dataPublicacaoPncp) : dataAlvo,
          c.tipoContrato?.id          ?? null,
          c.tipoContrato?.nome         ?? null,
          c.niFornecedor?.replace(/\D/g, "") ?? null,
          c.nomeRazaoSocialFornecedor  ?? null,
          c.orgaoEntidade?.cnpj        ?? null,
          c.orgaoEntidade?.razaoSocial ?? null,
          c.orgaoEntidade?.ufSigla     ?? c.unidadeOrgao?.ufSigla ?? null,
          c.unidadeOrgao?.municipioNome ?? null,
          c.objetoContrato             ?? null,
          c.valorGlobal                ?? null,
          c.dataVigenciaInicio ? new Date(c.dataVigenciaInicio) : null,
          c.dataVigenciaFim   ? new Date(c.dataVigenciaFim)   : null,
          c.numeroContratoEmpenho      ?? null,
          c.numeroControlePncpCompra   ?? null,
          c.processo                   ?? null,
          pncpContratoUrl(c.numeroControlePNCP),
          cls.segmento        ?? null,
          cls.categoriaObjeto ?? null,
          cls.faixaValor      ?? null,
        );

        placeholders.push(
          `($${paramIdx},$${paramIdx+1},$${paramIdx+2},$${paramIdx+3},$${paramIdx+4},$${paramIdx+5},$${paramIdx+6},$${paramIdx+7},$${paramIdx+8},$${paramIdx+9},$${paramIdx+10},$${paramIdx+11},$${paramIdx+12},$${paramIdx+13},$${paramIdx+14},$${paramIdx+15},$${paramIdx+16},$${paramIdx+17},$${paramIdx+18},$${paramIdx+19},$${paramIdx+20},$${paramIdx+21})`
        );
        paramIdx += 22;
      }

      const sql = `
        INSERT INTO "PncpContratoCache" (
          "id", "numeroControlePNCP", "dataPublicacao", "tipoContratoId", "tipoContratoNome",
          "cnpjFornecedor", "nomeFornecedor", "cnpjOrgao", "nomeOrgao", "ufOrgao",
          "municipioOrgao", "objeto", "valorGlobal", "dataVigenciaInicio", "dataVigenciaFim",
          "numeroContratoEmpenho", "numeroControlePncpCompra", "processo", "urlContrato",
          "segmento", "categoriaObjeto", "faixaValor"
        )
        VALUES ${placeholders.join(",")}
        ON CONFLICT ("numeroControlePNCP") DO UPDATE SET
          "tipoContratoId"          = EXCLUDED."tipoContratoId",
          "tipoContratoNome"        = EXCLUDED."tipoContratoNome",
          "cnpjFornecedor"          = EXCLUDED."cnpjFornecedor",
          "nomeFornecedor"          = EXCLUDED."nomeFornecedor",
          "cnpjOrgao"               = EXCLUDED."cnpjOrgao",
          "nomeOrgao"               = EXCLUDED."nomeOrgao",
          "ufOrgao"                 = EXCLUDED."ufOrgao",
          "municipioOrgao"          = EXCLUDED."municipioOrgao",
          "objeto"                  = EXCLUDED."objeto",
          "valorGlobal"             = EXCLUDED."valorGlobal",
          "dataVigenciaInicio"      = EXCLUDED."dataVigenciaInicio",
          "dataVigenciaFim"         = EXCLUDED."dataVigenciaFim",
          "numeroContratoEmpenho"   = EXCLUDED."numeroContratoEmpenho",
          "numeroControlePncpCompra" = EXCLUDED."numeroControlePncpCompra",
          "processo"                = EXCLUDED."processo",
          "urlContrato"             = EXCLUDED."urlContrato"
      `;

      try {
        await prisma.$executeRawUnsafe(sql, ...values);
        inseridos += batch.length;
      } catch (e) {
        // Fallback: tenta em lotes menores de 50
        for (let j = 0; j < batch.length; j += 50) {
          const subBatch = batch.slice(j, j + 50);
          const subValues: any[] = [];
          const subPlaceholders: string[] = [];
          let pIdx = 1;
          for (const c of subBatch) {
            const cls = classifyContrato({ objeto: c.objetoContrato ?? null, valorGlobal: c.valorGlobal ?? null, cnae: null, cnaeDescricao: null });
            subValues.push(
              randomUUID(), c.numeroControlePNCP,
              c.dataPublicacaoPncp ? new Date(c.dataPublicacaoPncp) : dataAlvo,
              c.tipoContrato?.id ?? null, c.tipoContrato?.nome ?? null,
              c.niFornecedor?.replace(/\D/g, "") ?? null, c.nomeRazaoSocialFornecedor ?? null,
              c.orgaoEntidade?.cnpj ?? null, c.orgaoEntidade?.razaoSocial ?? null,
              c.orgaoEntidade?.ufSigla ?? c.unidadeOrgao?.ufSigla ?? null,
              c.unidadeOrgao?.municipioNome ?? null, c.objetoContrato ?? null,
              c.valorGlobal ?? null,
              c.dataVigenciaInicio ? new Date(c.dataVigenciaInicio) : null,
              c.dataVigenciaFim ? new Date(c.dataVigenciaFim) : null,
              c.numeroContratoEmpenho ?? null, c.numeroControlePncpCompra ?? null,
              c.processo ?? null, pncpContratoUrl(c.numeroControlePNCP),
              cls.segmento ?? null, cls.categoriaObjeto ?? null, cls.faixaValor ?? null
            );
            subPlaceholders.push(`($${pIdx},$${pIdx+1},$${pIdx+2},$${pIdx+3},$${pIdx+4},$${pIdx+5},$${pIdx+6},$${pIdx+7},$${pIdx+8},$${pIdx+9},$${pIdx+10},$${pIdx+11},$${pIdx+12},$${pIdx+13},$${pIdx+14},$${pIdx+15},$${pIdx+16},$${pIdx+17},$${pIdx+18},$${pIdx+19},$${pIdx+20},$${pIdx+21})`);
            pIdx += 22;
          }
          const subSql = `INSERT INTO "PncpContratoCache" ("id","numeroControlePNCP","dataPublicacao","tipoContratoId","tipoContratoNome","cnpjFornecedor","nomeFornecedor","cnpjOrgao","nomeOrgao","ufOrgao","municipioOrgao","objeto","valorGlobal","dataVigenciaInicio","dataVigenciaFim","numeroContratoEmpenho","numeroControlePncpCompra","processo","urlContrato","segmento","categoriaObjeto","faixaValor") VALUES ${subPlaceholders.join(",")} ON CONFLICT ("numeroControlePNCP") DO UPDATE SET "tipoContratoId"=EXCLUDED."tipoContratoId","tipoContratoNome"=EXCLUDED."tipoContratoNome","cnpjFornecedor"=EXCLUDED."cnpjFornecedor","nomeFornecedor"=EXCLUDED."nomeFornecedor","cnpjOrgao"=EXCLUDED."cnpjOrgao","nomeOrgao"=EXCLUDED."nomeOrgao","ufOrgao"=EXCLUDED."ufOrgao","municipioOrgao"=EXCLUDED."municipioOrgao","objeto"=EXCLUDED."objeto","valorGlobal"=EXCLUDED."valorGlobal","dataVigenciaInicio"=EXCLUDED."dataVigenciaInicio","dataVigenciaFim"=EXCLUDED."dataVigenciaFim","numeroContratoEmpenho"=EXCLUDED."numeroContratoEmpenho","numeroControlePncpCompra"=EXCLUDED."numeroControlePncpCompra","processo"=EXCLUDED."processo","urlContrato"=EXCLUDED."urlContrato"`;
          try {
            await prisma.$executeRawUnsafe(subSql, ...subValues);
            inseridos += subBatch.length;
          } catch {
            erros += subBatch.length;
          }
        }
      }
    }
  };

  if (primeira) {
    await upsertLote(primeira.data);
    const limitePaginas = Math.min(totalPaginas, maxPaginas);
    vlog(`página 1/${limitePaginas} — ${primeira.data.length} lidos · ${inseridos} gravados`);

    // Páginas restantes — sequencial com delay (PNCP bloqueia reqs simultâneas com 429)
    const paginasRestantes = Array.from({ length: limitePaginas - 1 }, (_, i) => i + 2);
    for (const pg of paginasRestantes) {
      if (overBudget()) break;
      // Early-stop: pool elegível já sustenta o lote pedido
      if (apenasElegiveis && alvoElegiveis && inseridos >= alvoElegiveis) {
        vlog(`alvo atingido (${inseridos} >= ${alvoElegiveis} elegíveis) — parando na página ${pg - 1}/${limitePaginas}`);
        break;
      }
      const r = await fetchPagina(dataFmt, pg);
      if (!r) { erros++; vlog(`página ${pg}/${limitePaginas} — FALHOU`); continue; }
      await upsertLote(r.data);
      vlog(`página ${pg}/${limitePaginas} — ${r.data.length} lidos · ${inseridos} gravados · ${ignorados} filtrados`);
      await delay(1000); // respeita rate limit do PNCP
    }
  } else {
    inseridos = await prisma.pncpContratoCache.count({
      where: { dataPublicacao: { gte: new Date(dataISO + "T00:00:00.000Z"), lte: new Date(dataISO + "T23:59:59.999Z") } },
    });
    vlog(`${inseridos} registros já no cache para ${dataISO}`);
  }

  const agora          = new Date();
  const dataInicioAlvo = new Date(dataISO + "T00:00:00.000Z");
  const dataFimAlvo    = new Date(dataISO + "T23:59:59.999Z");

  const result: SyncContratosResult = {
    ...empty,
    totalRegistros,
    totalPaginas: Math.min(totalPaginas, maxPaginas),
    inseridos, ignorados, erros,
  };

  // ── Passo 2: Parseia PDFs do dia (fonte primária — documento oficial) ─────
  if (skipEnrich || overBudget()) {
    result.incompleto = overBudget();
    result.msg = "Cache-only mode (skipEnrich)";
    return result;
  }

  const inicioPasso2 = Date.now();
  const semPdfParse = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: dataInicioAlvo, lte: dataFimAlvo },
      pdfParsedAt:    null,
    },
    select: { id: true, numeroControlePNCP: true, cnpjFornecedor: true, numeroControlePncpCompra: true },
    take: maxPdfRows,
  });

  // CNPJs do dia que já têm email — meta de early-stop pros passos PDF/enrich
  const cnpjsComEmail = new Set<string>();
  if (alvoEmails) {
    const jaCom = await prisma.pncpContratoCache.findMany({
      where: {
        dataPublicacao:  { gte: dataInicioAlvo, lte: dataFimAlvo },
        cnpjFornecedor:  { not: null },
        OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
      },
      select:   { cnpjFornecedor: true },
      distinct: ["cnpjFornecedor"],
    });
    for (const r of jaCom) if (r.cnpjFornecedor) cnpjsComEmail.add(r.cnpjFornecedor);
    vlog(`meta: ${alvoEmails} CNPJs com email — já tem ${cnpjsComEmail.size}`);
  }
  const metaAtingida = () => !!(alvoEmails && cnpjsComEmail.size >= alvoEmails);

  vlog(`PDFs: ${semPdfParse.length} documentos pendentes`);

  let pdfIdx = 0;
  for (const row of semPdfParse) {
    if (overBudget() || Date.now() - inicioPasso2 > maxPdfMs) break;
    if (metaAtingida()) { vlog(`PDF: meta de emails atingida (${cnpjsComEmail.size} CNPJs)`); break; }
    pdfIdx++;

    if (row.numeroControlePNCP) {
      try {
        const pdfData = await extractPncpPdfData(row.numeroControlePNCP, row.cnpjFornecedor);
        vlog(`PDF ${pdfIdx}/${semPdfParse.length} — ${pdfData.tipoDocumento ?? "?"} · email: ${pdfData.email ? "sim" : "não"}`);
        await prisma.pncpContratoCache.update({
          where: { id: row.id },
          data: {
            pdfTipoDocumento:   pdfData.tipoDocumento,
            pdfEmailExtraido:   pdfData.email,
            pdfNumeroDocumento: pdfData.numeroDocumento,
            pdfVigenciaInicio:  pdfData.vigenciaInicio,
            pdfVigenciaFim:     pdfData.vigenciaFim,
            pdfParsedAt:        agora,
            // Grava email do PDF diretamente em emailFornecedor
            ...(pdfData.email ? { emailFornecedor: pdfData.email } : {}),
          },
        });
        if (pdfData.email && row.cnpjFornecedor) cnpjsComEmail.add(row.cnpjFornecedor);
        result.pdfParsed++;
      } catch {
        result.pdfErros++;
      }
    }

    if (row.numeroControlePncpCompra) {
      try {
        const itens = await fetchPncpCompraItens(row.numeroControlePncpCompra);
        if (itens && itens.length > 0) {
          await prisma.pncpContratoCache.update({
            where: { id: row.id },
            data:  { itensCompra: itens, totalItensCompra: itens.length, itensFetchedAt: agora },
          });
          result.itemsFetched++;
        }
      } catch { /* silencia */ }
    }
  }

  // ── Passo 3: APIs externas para CNPJs sem email após PDF ──────────────────
  const inicioPasso3 = Date.now();

  const semEmail = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao:   { gte: dataInicioAlvo, lte: dataFimAlvo },
      cnpjFornecedor:   { not: null },
      emailFornecedor:  null,
      pdfEmailExtraido: null,
    },
    select:   { cnpjFornecedor: true },
    distinct: ["cnpjFornecedor"],
  });

  result.enrichPendentes = semEmail.length;
  vlog(`Enrich: ${semEmail.length} CNPJs sem email`);

  let enrichIdx = 0;
  for (const { cnpjFornecedor: cnpj } of semEmail) {
    if (overBudget() || Date.now() - inicioPasso3 > maxEnrichMs) break;
    if (metaAtingida()) { vlog(`enrich: meta de emails atingida (${cnpjsComEmail.size} CNPJs)`); break; }
    enrichIdx++;
    const dados = await enrichCnpj(cnpj!);
    if (dados?.email && cnpj) cnpjsComEmail.add(cnpj);
    vlog(`enrich ${enrichIdx}/${semEmail.length} ${cnpj} — ${dados?.email ? "email ✓" : "sem email"}`);
    try {
      const enrichData: any = { enrichedAt: agora };
      if (dados?.email)         enrichData.emailFornecedor         = dados.email;
      if (dados?.telefone)      enrichData.telefoneFornecedor      = dados.telefone;
      if (dados?.nomeFantasia)  enrichData.nomeFantasiaFornecedor  = dados.nomeFantasia;
      if (dados?.porte)         enrichData.porteFornecedor         = dados.porte;
      if (dados?.cnae)          enrichData.cnaeFornecedor          = dados.cnae;
      if (dados?.cnaeDescricao) enrichData.cnaeDescricaoFornecedor = dados.cnaeDescricao;
      await prisma.pncpContratoCache.updateMany({
        where: dados?.email
          ? { cnpjFornecedor: cnpj }
          : { cnpjFornecedor: cnpj, emailFornecedor: null },
        data: enrichData,
      });
      // Atualiza segmento se CNAE ficou disponível agora
      if (dados?.cnae || dados?.cnaeDescricao) {
        const registros = await prisma.pncpContratoCache.findMany({
          where: { cnpjFornecedor: cnpj },
          select: { id: true, objeto: true, valorGlobal: true },
        });
        for (const r of registros) {
          const cls = classifyContrato({ objeto: r.objeto, valorGlobal: r.valorGlobal, cnae: dados?.cnae, cnaeDescricao: dados?.cnaeDescricao });
          await prisma.pncpContratoCache.update({ where: { id: r.id }, data: cls }).catch(() => {});
        }
      }
      result.enrichidos++;
    } catch {
      result.enrichErros++;
    }
  }

  result.enrichPendentes = Math.max(0, semEmail.length - result.enrichidos);

  // Marca tier/score nos CNPJs do dia — o envio lê a coluna direto
  if (opts.marcarTiers !== false && !overBudget()) {
    vlog("marcando tiers...");
    try { await marcarProspeccaoTiers(dataISO); } catch { /* best-effort */ }
  }
  result.incompleto = overBudget();
  vlog(`fim — ${inseridos} gravados · ${ignorados} filtrados · ${result.pdfParsed} PDFs · ${result.enrichidos} enrich · ${cnpjsComEmail.size || "?"} CNPJs com email${result.incompleto ? " · INCOMPLETO (budget)" : ""}`);
  return result;
}

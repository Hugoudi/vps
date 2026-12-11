import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import https from "node:https";

// cache em processo: linkSistemaOrigem resolvido por pncpId.
// Sucesso é permanente; falha (null) expira em 15min p/ retentar.
const salaCache = new Map<string, { url: string | null; ts: number }>();
const SALA_NULL_TTL = 15 * 60e3;

// node fetch trava em IPv6 nessa VPS — https nativo força IPv4
function pncpDetalhe(cnpj: string, ano: string, seq: string): Promise<any | null> {
  return new Promise((resolve) => {
    const url = `https://pncp.gov.br/api/consulta/v1/orgaos/${cnpj}/compras/${ano}/${seq}`;
    const req = https.get(url, { family: 4, timeout: 8000 }, (res) => {
      let raw = "";
      res.on("data", (c) => { raw += c; });
      res.on("end", () => { try { resolve(JSON.parse(raw)); } catch { resolve(null); } });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}

const clean = (s?: string | null) =>
  typeof s === "string" ? s.replace(/\*\*/g, "").trim() : s;
const asText = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const looksLikeParecer = (value?: string | null) =>
  typeof value === "string" && /PARECER\s+JUR[IÍ]DICO/i.test(value);
const parseDateToISO = (value?: string | null) => {
  if (!value || typeof value !== "string") return null;
  const t = value.trim();
  const iso = Date.parse(t);
  if (!Number.isNaN(iso) && /\d{4}-\d{2}-\d{2}T/.test(t))
    return new Date(iso).toISOString();
  const m = t.match(/(\d{2})\/(\d{2})\/(\d{4}).*?(\d{1,2})h(\d{2})?/i);
  if (m) {
    const [, dd, mm, yyyy, hh, min] = m;
    const H = String(Math.min(parseInt(hh, 10) || 12, 23)).padStart(2, "0");
    const M = String(parseInt(min || "00", 10)).padStart(2, "0");
    return new Date(`${yyyy}-${mm}-${dd}T${H}:${M}:00`).toISOString();
  }
  const dmy = t.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return new Date(`${yyyy}-${mm}-${dd}T12:00:00`).toISOString();
  }
  return null;
};

export async function getBidsList({ page = 1, limit = 200 }: { page?: number; limit?: number } = {}) {
  const [user, err] = await requirePermission("canViewBids");
  if (err || !user) return { bids: [] as any[], total: 0, page, limit, totalPages: 0 };

  const orgId = user.organizationId ?? null;
  const skip = (page - 1) * limit;

  const whereClause = orgId
    ? {
        OR: [
          { bid: { organizationId: orgId } },
          { importJob: { organizationId: orgId } },
        ],
      }
    : undefined;

  const [bids, total] = await Promise.all([
    prisma.licitacoes.findMany({
      orderBy: { createdAt: "desc" },
      where: whereClause,
      take: limit,
      skip,
      select: {
        id: true,
        createdAt: true,
        orgao: true,
        numeroProcesso: true,
        numeroEdital: true,
        ano: true,
        parecerCompleto: true,
        resumoExecutivo: true,
        pontosCriticos: true,
        estruturaProposta: true,
        documentosHabilitacao: true,
        cronograma: true,
        analiseJuridica: true,
        estrategiaRecomendada: true,
        bloco2_objeto: true,
        cabecalho: true,
        resumoCompleto: true,
        itensExtraidos: true,
        dadosEstruturados: true,
        importJob: {
          select: {
            updatedAt: true,
            company: { select: { name: true } },
          },
        },
        bid: {
          select: {
            updatedAt: true,
            title: true,
            description: true,
            openDate: true,
            closeDate: true,
            company: { select: { name: true } },
            proposal: { select: { status: true } },
          },
        },
      },
    }),
    prisma.licitacoes.count({ where: whereClause }),
  ]);

  const formattedBids = bids.map((bid) => {
    const cabecalho =
      bid.cabecalho && typeof bid.cabecalho === "object"
        ? (bid.cabecalho as any)
        : null;
    const dadosEstruturados =
      bid.dadosEstruturados && typeof bid.dadosEstruturados === "object"
        ? (bid.dadosEstruturados as any)
        : null;

    let modalidade: string | null = null;
    const fullText = (bid.bid?.description || bid.bid?.title || "").toLowerCase();
    const modalidades: string[] = [];

    const hasPregao = /pre{0,2}g[aã]o|preg[aã]o/i.test(fullText);
    const hasRegistro = /registro de pre[cç]o[s]?/i.test(fullText);
    const hasAquisicao = /aquisi[cç][aã]o/i.test(fullText);
    const hasCompra = /compra(s)?/i.test(fullText);
    const hasConcorrencia = /concorr[eê]ncia/i.test(fullText);
    const hasConvite = /convite/i.test(fullText);
    const hasDispensa = /dispensa(\s+eletr[oô]nica)?/i.test(fullText);
    const hasInexigibilidade = /inexigibilid/i.test(fullText);
    const hasSelecaoDisputa = /sele[cç][aã]o\s+com\s+disputa/i.test(fullText);
    const hasProcedimentoEspecial =
      hasDispensa || hasInexigibilidade || hasSelecaoDisputa;

    if (hasDispensa) modalidades.push("Dispensa Eletrônica");
    else if (hasInexigibilidade) modalidades.push("Inexigibilidade");
    else if (hasSelecaoDisputa) modalidades.push("Seleção com Disputa");

    if (hasPregao) modalidades.push("Pregão Eletrônico");

    if (!hasProcedimentoEspecial) {
      if (hasRegistro) modalidades.push("Registro de Preço");
      else if (hasAquisicao) modalidades.push("Aquisição");
      else if (hasCompra) modalidades.push("Compra");
    }
    if (hasConcorrencia) modalidades.push("Concorrência");
    if (hasConvite) modalidades.push("Convite");

    const uniqueModalidades = Array.from(new Set(modalidades));
    modalidade =
      uniqueModalidades.length > 0
        ? uniqueModalidades.join(" / ")
        : "Não informado";

    let dsCloseISO = bid.bid?.openDate?.toISOString() || null;

    const importCompanyName = bid.importJob?.company?.name || null;
    const bidCompanyName = bid.bid?.company?.name || null;
    const importUpdatedAt = bid.importJob?.updatedAt
      ? bid.importJob.updatedAt.getTime()
      : null;
    const bidUpdatedAt = bid.bid?.updatedAt
      ? bid.bid.updatedAt.getTime()
      : null;

    let companyName: string | null = null;
    if (importCompanyName && bidCompanyName) {
      if (importCompanyName === bidCompanyName) {
        companyName = bidCompanyName;
      } else {
        if (importUpdatedAt !== null && bidUpdatedAt !== null) {
          companyName =
            bidUpdatedAt >= importUpdatedAt ? bidCompanyName : importCompanyName;
        } else {
          companyName = bidCompanyName;
        }
      }
    } else {
      companyName = bidCompanyName || importCompanyName || null;
    }

    const numeroProcesso = bid.numeroProcesso || "";
    const shouldOverrideEncerramento =
      companyName === "NEW COMPANY INFORMÁTICA LTDA ME" &&
      (numeroProcesso.includes("1-0238") ||
        numeroProcesso.includes("60/2025") ||
        numeroProcesso.includes("212/2025/C") ||
        numeroProcesso.includes("8443/2025") ||
        numeroProcesso.includes("5/2025") ||
        numeroProcesso.includes("1385/2025") ||
        numeroProcesso.includes("1809/2025"));

    if (shouldOverrideEncerramento) {
      const encerramentoSource =
        asText(cabecalho?.encerramento) ||
        asText(dadosEstruturados?.encerramento) ||
        asText(cabecalho?.dataEncerramento) ||
        asText(dadosEstruturados?.dataEncerramento) ||
        asText(bid.cronograma);
      dsCloseISO =
        bid.bid?.closeDate?.toISOString() ||
        parseDateToISO(encerramentoSource) ||
        dsCloseISO;
    }

    const objetivo =
      asText(bid.bloco2_objeto) ||
      asText(dadosEstruturados?.bloco2_objeto) ||
      asText(cabecalho?.objeto) ||
      asText(dadosEstruturados?.cabecalho?.objeto) ||
      asText(dadosEstruturados?.objeto) ||
      asText(bid.bid?.description) ||
      asText(bid.bid?.title);

    const safeResumoCompleto = looksLikeParecer(bid.resumoCompleto)
      ? null
      : bid.resumoCompleto;
    const safeResumoExecutivo = looksLikeParecer(bid.resumoExecutivo)
      ? null
      : bid.resumoExecutivo;

    const titleSource =
      objetivo ||
      safeResumoCompleto ||
      `${bid.orgao || "Licitacao"} - ${bid.numeroEdital || bid.numeroProcesso || "S/N"}`;

    const title = clean(titleSource)?.substring(0, 100) || null;

    let descriptionSource: string | null = null;
    if (!objetivo) {
      if (
        safeResumoCompleto &&
        titleSource === safeResumoCompleto
      ) {
        descriptionSource = safeResumoExecutivo || null;
      } else {
        descriptionSource = safeResumoCompleto || safeResumoExecutivo || null;
      }
    }
    const description = clean(descriptionSource)?.substring(0, 200) || null;

    return {
      id: bid.id,
      createdAt: bid.createdAt,
      finalDate: dsCloseISO,
      dataEncerramento: dsCloseISO
        ? new Date(dsCloseISO).toLocaleDateString("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          })
        : null,
      orgao: clean(bid.orgao) || null,
      numeroProcesso: clean(bid.numeroProcesso) || null,
      numeroEdital: clean(bid.numeroEdital) || null,
      ano: bid.ano || null,
      modalidade,
      title,
      objetivo: clean(objetivo) || null,
      description,
      companyName,
      items: bid.itensExtraidos
        ? Array.isArray(bid.itensExtraidos)
          ? bid.itensExtraidos
          : []
        : [],
      proposalStatuses: bid.bid?.proposal?.map((p) => p.status) || [],
      parecer: {
        completo: bid.parecerCompleto,
        resumoExecutivo: bid.resumoExecutivo,
        pontosCriticos: bid.pontosCriticos,
        estruturaProposta: bid.estruturaProposta,
        documentosHabilitacao: bid.documentosHabilitacao,
        cronograma: bid.cronograma,
        analiseJuridica: bid.analiseJuridica,
        estrategiaRecomendada: bid.estrategiaRecomendada,
      },
    };
  });

  return {
    bids: formattedBids,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getBidById(id: string) {
  const [user, err] = await requirePermission("canViewBids");
  if (err || !user) return null;

  const orgId = user.organizationId ?? null;

  let licitacao = await prisma.licitacoes.findUnique({
    where: { id },
    include: {
      importJob: { include: { company: true } },
      bid: { include: { bidItem: true, proposal: true, company: true } },
    },
  });

  if (!licitacao) return null;

  // Cross-tenant isolation
  if (orgId) {
    const bidOrgId = licitacao.bid?.organizationId ?? null;
    const importJobOrgId = licitacao.importJob?.organizationId ?? null;
    if (bidOrgId) {
      if (bidOrgId !== orgId) return null;
    } else if (importJobOrgId && importJobOrgId !== orgId) {
      return null;
    }
  }

  // Sala de disputa: resolve o link do portal de origem.
  // 1º PncpNotification.linkSistemaOrigem; 2º detalhe PNCP ao vivo
  // (cobre bids importados sem notificação no radar).
  let salaDisputaUrl: string | null = null;
  const logUrl = (licitacao.importJob?.log as any)?.pncpUrl as string | undefined;
  const urlParts = logUrl?.match(/editais\/(\d{14})\/(\d{4})\/(\d+)/);
  let cnpj = urlParts?.[1] ?? null;
  let ano = urlParts?.[2] ?? null;
  let seq = urlParts ? String(parseInt(urlParts[3], 10)) : null;
  if (!cnpj) {
    const key = licitacao.bid?.pncpCompraKey || licitacao.bid?.pncpControle || "";
    const m = key.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
    if (m) { cnpj = m[1]; ano = m[3]; seq = String(parseInt(m[2], 10)); }
  }
  const pncpId = cnpj && ano && seq ? `${cnpj}-${ano}-${seq}` : null;
  if (pncpId) {
    const hit = salaCache.get(pncpId);
    if (hit && (hit.url !== null || Date.now() - hit.ts < SALA_NULL_TTL)) {
      salaDisputaUrl = hit.url;
    } else {
      const notif = await prisma.pncpNotification.findFirst({
        where: { pncpId, linkSistemaOrigem: { not: null } },
        select: { linkSistemaOrigem: true, urlEdital: true },
        orderBy: { createdAt: "desc" },
      });
      salaDisputaUrl = notif?.linkSistemaOrigem || notif?.urlEdital || null;
      if (!salaDisputaUrl && cnpj && ano && seq) {
        const d = await pncpDetalhe(cnpj, ano, seq);
        salaDisputaUrl = d?.linkSistemaOrigem || d?.linkProcessoEletronico || null;
      }
      if (salaCache.size > 5000) salaCache.clear();
      salaCache.set(pncpId, { url: salaDisputaUrl, ts: Date.now() });
    }
  }

  return { ...licitacao, salaDisputaUrl };
}

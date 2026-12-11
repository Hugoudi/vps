import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

const bodySchema = z.object({
  orgao: z.string().optional(),
  numeroProcesso: z.string().optional(),
  numeroEdital: z.string().optional(),
  ano: z.number().optional(),
  summary: z.string().optional(),
  extractedData: z.any().optional(),
  companyId: z.string().optional(),
  pncpUrl: z.string().optional(),
});

const extractObjetivo = (data: any) => {
  if (!data) return null;
  const candidate =
    data?.bloco2_objeto?.descricaoLiteral ||
    data?.bloco2_objeto ||
    data?.analise?.resumoExecutivo?.objeto ||
    data?.objeto ||
    data?.cabecalho?.objeto;
  return typeof candidate === "string" && candidate.trim() ? candidate.trim() : null;
};

const extractObjetivoFromSummary = (summary?: string | null) => {
  if (!summary || typeof summary !== "string") return null;
  const s = summary.replace(/\r\n/g, "\n");
  // Tentar capturar após "Objeto do Certame:" até antes do próximo campo comum
  const re = /Objeto\s+do\s+Certame:\s*([\s\S]*?)(?:\n\s*(Valor\s+Estimado|Data\s+de\s+Publica|Data\/Hora|Portal\s+Eletrônico|Modalidade|Número\s+do\s+Edital|Número\s+do\s+Processo)\b|$)/i;
  const m = s.match(re);
  if (m && m[1]) {
    const texto = m[1].trim();
    // Limpar quebras extras e asteriscos
    return texto.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  }
  return null;
};

const parseSummaryFields = (summary?: string | null) => {
  if (!summary || typeof summary !== "string") return {} as any;
  const s = summary.replace(/\r\n/g, "\n");
  const get = (label: string) => {
    const re = new RegExp(label + ":\\s*([^\n]*)", "i");
    const m = s.match(re);
    return m && m[1] ? m[1].trim() : null;
  };
  const orgao = get("Órgão\\s+Respons\u00e1vel") || get("Órgão");
  const numeroProcesso = get("Número\\s+do\\s+Processo");
  const numeroEdital = get("Número\\s+do\\s+Edital") || get("Número");
  const modalidade = get("Modalidade\\s+de\\s+Licitação") || get("Modalidade\\s+de\\s+Licita\\S+o") || get("Modalidade");
  const portalEletronico = get("Portal\\s+Eletrônico") || get("Portal");
  const valorEstimadoTotal = get("Valor\\s+Estimado\\s+Total") || get("Valor\\s+Estimado");
  const dataPublicacaoTexto = get("Data\\s+de\\s+Publicação");
  // Data/Hora Sessão Pública pode ter tempo
  const dataHoraSessaoTexto = get("Data\\/Hora\\s+Sessão\\s+Pública") || get("Data\\s*\/\\s*Hora\\s+Sessão\\s+Pública");

  // Normalizar datas para ISO quando possível (dd/mm/yyyy e horário "às 10h00min")
  const toISO = (text?: string | null) => {
    if (!text) return null;
    const t = text.trim();
    const m = t.match(/(\d{2})\/(\d{2})\/(\d{4}).*?(\d{1,2})h(\d{2})?/i);
    if (m) {
      const [_, dd, mm, yyyy, hh, min] = m;
      const H = String(Math.min(parseInt(hh, 10) || 12, 23)).padStart(2, '0');
      const M = String(parseInt(min || '00', 10)).padStart(2, '0');
      return new Date(`${yyyy}-${mm}-${dd}T${H}:${M}:00`).toISOString();
    }
    const dmy = t.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (dmy) {
      const [_, dd, mm, yyyy] = dmy;
      return new Date(`${yyyy}-${mm}-${dd}T12:00:00`).toISOString();
    }
    return null;
  };

  const dataPublicacaoISO = toISO(dataPublicacaoTexto);
  const dataHoraSessaoISO = toISO(dataHoraSessaoTexto);

  // Ano a partir do número do edital ou processos
  let ano: number | undefined = undefined;
  const yearMatch = s.match(/\b(20\d{2})\b/);
  if (yearMatch) ano = parseInt(yearMatch[1], 10);

  // Objeto já tratado por extractObjetivoFromSummary
  return {
    cabecalho: {
      orgao: orgao || undefined,
      numeroProcesso: numeroProcesso || undefined,
      numeroEdital: numeroEdital || undefined,
      ano,
      modalidade: modalidade || undefined,
      portalEletronico: portalEletronico || undefined,
    },
    objeto: extractObjetivoFromSummary(summary) || undefined,
    valorEstimadoTotal: valorEstimadoTotal || undefined,
    dataPublicacao: dataPublicacaoISO || dataPublicacaoTexto || undefined,
    dataEncerramento: dataHoraSessaoISO || undefined,
    analise: {
      resumoExecutivo: {
        objeto: extractObjetivoFromSummary(summary) || undefined,
        valorEstimadoTotal: valorEstimadoTotal || undefined,
        portalEletronico: portalEletronico || undefined,
        dataHoraSessao: dataHoraSessaoTexto || undefined,
      }
    }
  } as any;
};

const cleanField = (value?: string | null) => {
  if (!value || typeof value !== "string") return null;
  const cleaned = value.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.toLowerCase() === "não informado") return null;
  return cleaned;
};

const ptSerialize = (v: any): string => {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map((x: any) => typeof x === "string" ? `- ${x}` : `- ${JSON.stringify(x)}`).join("\n");
  return Object.entries(v).map(([k, val]) => `${k}: ${typeof val === "object" ? JSON.stringify(val) : val}`).join("\n");
};

const extractBlocos = (extractedData: any) => {
  if (!extractedData) return {};
  const analise = extractedData.analise || {};
  const pt = analise.parecer_tecnico || {};

  // Habilitação jurídica consolidada a partir do bloco_4_habilitacao (formato parecer_tecnico)
  const habJuridicaFromPt = pt.bloco_4_habilitacao
    ? [
        pt.bloco_4_habilitacao.juridica ? "Habilitação Jurídica:\n" + ptSerialize(pt.bloco_4_habilitacao.juridica) : "",
        pt.bloco_4_habilitacao.fiscal_trabalhista ? "Fiscal/Trabalhista:\n" + ptSerialize(pt.bloco_4_habilitacao.fiscal_trabalhista) : "",
        pt.bloco_4_habilitacao.declaracoes ? "Declarações:\n" + ptSerialize(pt.bloco_4_habilitacao.declaracoes) : "",
      ].filter(Boolean).join("\n\n")
    : "";

  return {
    bloco1_identificacao: ptSerialize(analise.bloco1_identificacao) || ptSerialize(pt.bloco_1_resumo_executivo) || null,
    bloco3_habilitacao_juridica: ptSerialize(analise.bloco3_habilitacao_juridica) || habJuridicaFromPt || null,
    bloco4_qualificacao_economica: ptSerialize(analise.bloco4_qualificacao_economica) || ptSerialize(pt.bloco_4_habilitacao?.economica) || null,
    bloco5_qualificacao_tecnica: ptSerialize(analise.bloco5_qualificacao_tecnica) || ptSerialize(pt.bloco_3_estruturacao_proposta) || null,
    bloco6_sancoes: ptSerialize(analise.bloco6_sancoes) || ptSerialize(pt.bloco_6_analise_juridica_estrategica) || null,
    bloco7_pagamento: ptSerialize(analise.bloco7_pagamento) || ptSerialize(analise.bloco7_proposta) || ptSerialize(pt.bloco_7_sugestoes_taticas) || null,
    bloco8_alertas: ptSerialize(analise.bloco8_alertas) || ptSerialize(pt.bloco_2_pontos_criticos) || null,
  };
};

export async function POST(req: Request) {
  try {
    const [user, permErr] = await requirePermission("canCreateBids");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;

    const json = await req.json();
    const data = bodySchema.parse(json);
    
    console.log("📥 POST /api/import-jobs", {
      orgao: data.orgao,
      numeroProcesso: data.numeroProcesso,
      numeroEdital: data.numeroEdital,
      ano: data.ano,
      hasSummary: !!data.summary,
      hasExtractedData: !!data.extractedData,
    });

    // Criar ImportJob primeiro
    const job = await prisma.importJob.create({
      data: {
        orgao: data.orgao || 'A definir',
        numeroProcesso: data.numeroProcesso,
        numeroEdital: data.numeroEdital,
        ano: data.ano,
        status: "CONFIRMED",
        log: data.summary
          ? { summary: data.summary, extractedData: data.extractedData, pncpUrl: data.pncpUrl }
          : data.pncpUrl ? { pncpUrl: data.pncpUrl } : undefined,
        companyId: data.companyId,
        organizationId: orgId,
      },
    });

    // Criar registro em Licitacoes com os dados estruturados
    let orgao = data.orgao;
    let numeroProcesso = data.numeroProcesso;
    let numeroEdital = data.numeroEdital;
    let ano = data.ano;
    let cabecalho: any = null;

    // Se extractedData tem cabeçalho com dados, usar também
    if (data.extractedData?.cabecalho) {
      cabecalho = data.extractedData.cabecalho;
      orgao = orgao || cabecalho.orgao;
      numeroProcesso = numeroProcesso || cabecalho.numeroProcesso;
      numeroEdital = numeroEdital || cabecalho.numeroEdital;
      ano = ano || (cabecalho.ano ? parseInt(cabecalho.ano, 10) : undefined);
    }

    // Campos adicionais do extractedData (modalidade, valor)
    const modalidadeDadosEstruturados =
      cleanField(data.extractedData?.cabecalho?.modalidade) ||
      cleanField(data.extractedData?.analise?.resumoExecutivo?.modalidade);
    const valorEstimadoDadosEstruturados =
      cleanField(data.extractedData?.cabecalho?.valorEstimado) ||
      cleanField(data.extractedData?.analise?.resumoExecutivo?.valorEstimadoTotal);

    // Se ainda estiver vazio, tenta extrair do resumoCompleto
    if (data.summary) {
      if (!orgao) {
        const orgaoMatch = data.summary.match(/Órgão Responsável:?\s*\[?([^\]\n]*)\]?/i);
        if (orgaoMatch) orgao = orgaoMatch[1].trim();
      }
      if (!numeroEdital) {
        const numeroEditalMatch = data.summary.match(/Número do Edital:?\s*\[?([^\]\n]*)\]?/i);
        if (numeroEditalMatch) numeroEdital = numeroEditalMatch[1].trim();
      }
      if (!numeroProcesso) {
        const numeroProcessoMatch = data.summary.match(/Número do Processo:?\s*\[?([^\]\n]*)\]?/i);
        if (numeroProcessoMatch) numeroProcesso = numeroProcessoMatch[1].trim();
      }
      if (!ano) {
        const anoMatch = data.summary.match(/\b(20\d{2})\b/);
        if (anoMatch) ano = parseInt(anoMatch[1], 10);
      }
    }

    const parsed = parseSummaryFields(data.summary);

    orgao = cleanField(orgao) || undefined;
    numeroProcesso = cleanField(numeroProcesso) || undefined;
    numeroEdital = cleanField(numeroEdital) || undefined;
    const parsedOrgao = cleanField(parsed.cabecalho?.orgao) || undefined;
    const parsedProcesso = cleanField(parsed.cabecalho?.numeroProcesso) || undefined;
    const parsedEdital = cleanField(parsed.cabecalho?.numeroEdital) || undefined;
    const parsedModalidade = cleanField(parsed.cabecalho?.modalidade) || undefined;
    const parsedValor = cleanField(parsed.valorEstimadoTotal) || undefined;

    const licData: any = {
      importJobId: job.id,
      orgao: orgao || parsedOrgao,
      numeroProcesso: numeroProcesso || parsedProcesso,
      numeroEdital: numeroEdital || parsedEdital,
      ano: ano || parsed.cabecalho?.ano,
      bloco2_objeto: extractObjetivo(data.extractedData) || parsed.objeto,
      resumoCompleto: data.summary,
      // Blocos de análise extraídos pela IA
      ...extractBlocos(data.extractedData),
      dadosEstruturados: {
        ...(data.extractedData || {}),
        ...parsed,
        cabecalho: {
          ...(data.extractedData?.cabecalho || {}),
          ...(parsed.cabecalho || {}),
          orgao: orgao || parsedOrgao,
          numeroProcesso: numeroProcesso || parsedProcesso,
          numeroEdital: numeroEdital || parsedEdital,
          ano: ano || parsed.cabecalho?.ano,
          modalidade: modalidadeDadosEstruturados || parsedModalidade,
          valorEstimado: valorEstimadoDadosEstruturados || parsedValor,
        },
        analise: {
          ...(data.extractedData?.analise || {}),
          resumoExecutivo: {
            ...(data.extractedData?.analise?.resumoExecutivo || {}),
            modalidade: modalidadeDadosEstruturados || parsedModalidade,
            valorEstimadoTotal: valorEstimadoDadosEstruturados || parsedValor,
            orgao: orgao || parsedOrgao,
          },
        },
      },
      itensExtraidos: data.extractedData?.itens || null,
      cabecalho: {
        ...(cabecalho || {}),
        ...(parsed.cabecalho || {}),
        orgao: orgao || parsedOrgao || null,
        numeroProcesso: numeroProcesso || parsedProcesso || null,
        numeroEdital: numeroEdital || parsedEdital || null,
        ano: ano || parsed.cabecalho?.ano || null,
        modalidade: modalidadeDadosEstruturados || parsedModalidade || null,
        valorEstimado: valorEstimadoDadosEstruturados || parsedValor || null,
      },
    };

    console.log("📝 Salvando Licitação com:", {
      orgao: licData.orgao,
      numeroProcesso: licData.numeroProcesso,
      numeroEdital: licData.numeroEdital,
      ano: licData.ano,
      modalidade: licData.cabecalho?.modalidade,
      valorEstimado: licData.cabecalho?.valorEstimado,
    });

    const licitacao = await prisma.licitacoes.create({
      data: licData,
    });

    // Atualizar ImportJob com o licitacaoId para manter relação bidirecional consistente
    await prisma.importJob.update({
      where: { id: job.id },
      data: { licitacaoId: licitacao.id },
    });

    console.log("✅ Licitação criada:", licitacao.id);
    console.log("✅ ImportJob atualizado com licitacaoId:", licitacao.id);

    return NextResponse.json({ job: { ...job, licitacaoId: licitacao.id } });
  } catch (error: any) {
    console.error("create import job error", error);
    const msg = error?.message || String(error);
    return NextResponse.json({ error: `Invalid payload: ${msg.slice(0, 300)}` }, { status: 400 });
  }
}

export async function GET() {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const orgId = user.organizationId ?? null;

    const jobs = await prisma.importJob.findMany({
      where: orgId ? { organizationId: orgId } : undefined,
      select: {
        id: true,
        orgao: true,
        numeroProcesso: true,
        numeroEdital: true,
        ano: true,
        status: true,
        createdAt: true,
        company: {
          select: {
            id: true,
            name: true,
            cnpj: true,
          },
        },
        Licitacoes: {
          select: {
            id: true,
            numeroProcesso: true,
            bloco2_objeto: true,
            cabecalho: true,
            dadosEstruturados: true,
            bid: {
              select: {
                description: true,
                title: true,
                openDate: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    console.log("📋 GET /api/import-jobs - Total:", jobs.length);
    return NextResponse.json({ jobs });
  } catch (error) {
    console.error("fetch import jobs error", error);
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const [, permErr] = await requirePermission("canDeleteBids");
    if (permErr) return permErr;

    const { searchParams } = new URL(req.url);
    const idFromQuery = searchParams.get("id");
    const body = await req.json().catch(() => null);
    const id = idFromQuery || body?.id;

    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }

    // Deletar na ordem correta respeitando as FK constraints:
    // ProposalItems → Proposals → BidItems → Bids → Licitacoes → FileAssets → ImportJob

    // Busca as licitações vinculadas ao job
    const licitacoes = await prisma.licitacoes.findMany({
      where: { importJobId: id },
      select: { id: true },
    });
    const licitacaoIds = licitacoes.map((l) => l.id);

    if (licitacaoIds.length > 0) {
      // Busca os Bids vinculados
      const bids = await prisma.bid.findMany({
        where: { licitacaoId: { in: licitacaoIds } },
        select: { id: true },
      });
      const bidIds = bids.map((b) => b.id);

      if (bidIds.length > 0) {
        // Busca as Proposals vinculadas
        const proposals = await prisma.proposal.findMany({
          where: { bidId: { in: bidIds } },
          select: { id: true },
        });
        const proposalIds = proposals.map((p) => p.id);

        if (proposalIds.length > 0) {
          await prisma.proposalItem.deleteMany({ where: { proposalId: { in: proposalIds } } });
          await prisma.proposal.deleteMany({ where: { id: { in: proposalIds } } });
        }

        await prisma.bidItem.deleteMany({ where: { bidId: { in: bidIds } } });
        await prisma.bid.deleteMany({ where: { id: { in: bidIds } } });
      }

      await prisma.licitacoes.deleteMany({ where: { id: { in: licitacaoIds } } });
    }

    await prisma.fileAsset.deleteMany({ where: { importJobId: id } });
    await prisma.importJob.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("delete import job error", error);
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 });
  }
}

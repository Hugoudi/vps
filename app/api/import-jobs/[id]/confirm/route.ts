import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { saveParecer } from "@/lib/parecer";
import { BidParseSchema, LLMProvider } from "@/lib/llm";
import { getOpenAIKey } from "@/lib/settings";
import { requirePermission } from "@/lib/auth";
import { createMagicSession } from "@/lib/magic-link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cleanField = (value?: string | null) => {
  if (!value || typeof value !== "string") return null;
  const cleaned = value.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.toLowerCase() === "não informado") return null;
  return cleaned;
};

const toDate = (value?: string | null) => {
  if (!value || typeof value !== "string") return undefined;
  const d = new Date(value);
  return isNaN(d.getTime()) ? undefined : d;
};

const toArray = (value: unknown): any[] => (Array.isArray(value) ? value : []);

const buildParsedFallback = (job: any, extracted: any) => {
  const cabecalho = extracted?.cabecalho || {};
  const itens = toArray(extracted?.itens).map((item: any, index: number) => ({
    numero: cleanField(item?.numero || item?.item || String(index + 1)) || String(index + 1),
    descricaoTecnica:
      cleanField(item?.descricaoTecnica || item?.descricao || item?.description) || `Item ${index + 1}`,
    quantidade: Number(item?.quantidade || item?.quantity || 1) || 1,
    unidade: cleanField(item?.unidade || item?.unit) || "UN",
    valorUnitarioEstimado:
      cleanField(item?.valorUnitarioEstimado || item?.valorUnitario || item?.referencePrice) || null,
    valorTotalEstimado: cleanField(item?.valorTotalEstimado || item?.valorTotal) || null,
  }));

  const fallback = {
    orgao: cleanField(job.orgao) || cleanField(cabecalho?.orgao) || "Órgão não informado",
    numeroProcesso: cleanField(job.numeroProcesso) || cleanField(cabecalho?.numeroProcesso) || undefined,
    numeroEdital: cleanField(job.numeroEdital) || cleanField(cabecalho?.numeroEdital) || undefined,
    ano: job.ano ?? (cabecalho?.ano ? Number(cabecalho.ano) : undefined),
    title:
      cleanField(extracted?.objeto) ||
      cleanField(extracted?.analise?.resumoExecutivo?.objeto) ||
      cleanField(job.numeroEdital) ||
      "Edital",
    description:
      cleanField(extracted?.bloco2_objeto?.descricaoLiteral) ||
      cleanField(extracted?.bloco2_objeto) ||
      cleanField(extracted?.objeto) ||
      "",
    dataAbertura:
      cleanField(extracted?.dataPublicacao) ||
      cleanField(extracted?.analise?.resumoExecutivo?.dataHoraSessao) ||
      undefined,
    dataEncerramento:
      cleanField(extracted?.dataEncerramento) ||
      cleanField(extracted?.cabecalho?.dataHorarioSessao) ||
      undefined,
    items: itens,
    analise: extracted?.analise || {},
  };

  return BidParseSchema.parse(fallback);
};

const parseNumeric = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  const raw = String(value).trim();
  if (!raw) return null;

  const sanitized = raw
    .replace(/R\$/gi, "")
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(/,/g, ".");

  const parsed = Number.parseFloat(sanitized);
  return Number.isFinite(parsed) ? parsed : null;
};

const parseQuantity = (value: unknown): number => {
  const parsed = parseNumeric(value);
  if (parsed === null || parsed <= 0) return 1;
  return parsed;
};

const normalizeText = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, " ").trim();
};

const extractItemsForBid = (parsed: any, extracted: any): Array<{
  description: string;
  quantity: number;
  unit: string | null;
  referencePrice: number | null;
}> => {
  const fromParsed = Array.isArray(parsed?.items) ? parsed.items : [];
  const fromExtracted = Array.isArray(extracted?.itens) ? extracted.itens : [];

  const combined = fromParsed.length > 0 ? fromParsed : fromExtracted;
  const dedup = new Map<string, { description: string; quantity: number; unit: string | null; referencePrice: number | null }>();

  for (const item of combined) {
    const description = normalizeText(item?.descricaoTecnica || item?.description || item?.descricao);
    if (!description) continue;

    const quantity = parseQuantity(item?.quantidade ?? item?.quantity);
    const unitRaw = normalizeText(item?.unidade || item?.unit).toUpperCase();
    const unit = unitRaw || null;
    const referencePrice = parseNumeric(item?.valorUnitarioEstimado ?? item?.valorUnitario ?? item?.referencePrice);

    const key = `${description.toLowerCase()}|${quantity}|${unit || ""}|${referencePrice ?? ""}`;
    if (!dedup.has(key)) {
      dedup.set(key, {
        description,
        quantity,
        unit,
        referencePrice,
      });
    }
  }

  return Array.from(dedup.values());
};

const extractItemsFromText = (text: string): Array<{
  numero: string;
  descricao: string;
  quantidade: string;
  unidade?: string;
  valorUnitario?: string;
  origem: string;
}> => {
  const content = String(text || "").replace(/\r/g, "\n");
  if (!content.trim()) return [];

  const items: Array<{
    numero: string;
    descricao: string;
    quantidade: string;
    unidade?: string;
    valorUnitario?: string;
    origem: string;
  }> = [];

  const pipeTableRegex = /\|\s*(\d{1,3})\s*\|\s*([^\|]*?)\s*\|\s*([^\|]{10,220}?)\s*\|\s*([^\|]{1,10}?)\s*\|\s*(\d+(?:[.,]\d+)?)\s*\|\s*(?:R\$\s*)?([\d.,]+)\s*\|\s*(?:R\$\s*)?([\d.,]+)?\s*\|/gm;
  let match: RegExpExecArray | null;
  while ((match = pipeTableRegex.exec(content)) !== null) {
    items.push({
      numero: String(match[1] || "").trim(),
      descricao: String(match[3] || "").trim(),
      unidade: String(match[4] || "").trim(),
      quantidade: String(match[5] || "1").trim(),
      valorUnitario: String(match[6] || "").trim(),
      origem: "regex_tabela",
    });
  }

  const numberedLineRegex = /(?:^|\n)\s*(?:item\s*)?(\d{1,3})\s*[-–.)]\s*([^\n]{20,260})/gim;
  while ((match = numberedLineRegex.exec(content)) !== null) {
    const numero = String(match[1] || "").trim();
    const descricaoRaw = String(match[2] || "").trim();
    if (!descricaoRaw) continue;
    if (/^(na hipótese|o valor|caso o|são obrigações|comunicar|o descumprimento|no caso|local de|o termo|nenhum|das\b|da\b|em caso|a presente|a listagem|a subcontratação|do descumprimento|será|este|parágrafo|artigo|§)/i.test(descricaoRaw)) continue;

    const qtd = descricaoRaw.match(/(?:qtd(?:e)?|quantidade)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)/i)?.[1] || "1";
    const unidade = descricaoRaw.match(/\b(UN|UND|UNID|KG|G|L|LT|M|M2|M3|PCT|PC|PÇ|CX)\b/i)?.[1]?.toUpperCase();
    const valorUnitario = descricaoRaw.match(/(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/)?.[1];

    items.push({
      numero,
      descricao: descricaoRaw,
      quantidade: qtd,
      unidade,
      valorUnitario,
      origem: "regex_linha",
    });
  }

  const dedup = new Map<string, {
    numero: string;
    descricao: string;
    quantidade: string;
    unidade?: string;
    valorUnitario?: string;
    origem: string;
  }>();

  for (const item of items) {
    const descricao = normalizeText(item.descricao);
    if (descricao.length < 12) continue;
    const key = `${(item.numero || "").trim()}|${descricao.toLowerCase()}`;
    if (!dedup.has(key)) {
      dedup.set(key, {
        ...item,
        descricao,
      });
    }
  }

  return Array.from(dedup.values());
};

const ensureImportedItems = async (input: {
  parsed: any;
  extracted: any;
  summary?: string;
  fileTexts?: string[];
  logContext?: { organizationId?: string; userId?: string };
}): Promise<any[]> => {
  const parsedItems = toArray(input.parsed?.items);
  const extractedItems = toArray(input.extracted?.itens);
  const existing = parsedItems.length > 0 ? parsedItems : extractedItems;
  if (existing.length > 0) return existing;

  const textCandidates = [
    typeof input.summary === "string" ? input.summary : "",
    typeof input.extracted?.parecer_completo === "string" ? input.extracted.parecer_completo : "",
    ...(Array.isArray(input.fileTexts) ? input.fileTexts : []),
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .map((value) => value.slice(0, 500_000));

  const regexItems = textCandidates.flatMap((text) => extractItemsFromText(text));
  if (regexItems.length > 0) {
    return regexItems
      .map((item, index) => {
        const descricaoTecnica = cleanField(item.descricao);
        if (!descricaoTecnica) return null;

        return {
          numero: cleanField(item.numero) || String(index + 1),
          descricaoTecnica,
          quantidade: parseQuantity(item.quantidade),
          unidade: cleanField(item.unidade) || "UN",
          valorUnitarioEstimado: cleanField(item.valorUnitario) || null,
          origem: item.origem,
        };
      })
      .filter(Boolean) as any[];
  }

  try {
    const apiKey = await getOpenAIKey();
    if (!apiKey || textCandidates.length === 0) return [];

    const sourceText = textCandidates.join("\n\n").slice(0, 180_000);
    const llm = new LLMProvider(apiKey, input.logContext);
    const aiParsed = await llm.parseBidFromText(sourceText, {
      systemPrompt: `Você é um extrator de itens de edital. Extraia SOMENTE itens que estejam explicitamente no texto fornecido. Proibido inventar itens. Se não houver item identificável, retorne items: []. Responda JSON válido.`,
      userPromptTemplate: `Extraia os itens da tabela do edital abaixo e retorne no formato JSON com campo items.\n\n{{TEXT}}`,
    });

    const aiItems = toArray(aiParsed?.items)
      .map((item: any, index: number) => {
        const descricaoTecnica = cleanField(item?.descricaoTecnica || item?.description || item?.descricao);
        if (!descricaoTecnica) return null;

        return {
          numero: cleanField(item?.numero || item?.item) || String(index + 1),
          descricaoTecnica,
          quantidade: parseQuantity(item?.quantidade ?? item?.quantity),
          unidade: cleanField(item?.unidade || item?.unit) || "UN",
          valorUnitarioEstimado: cleanField(item?.valorUnitarioEstimado || item?.valorUnitario || item?.referencePrice) || null,
          origem: "ia_extracao_itens",
        };
      })
      .filter(Boolean) as any[];

    return aiItems;
  } catch (error) {
    console.warn("⚠️ Falha na extração de itens via IA no confirm:", error);
  }

  return [];
};

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canCreateBids");
    if (permErr) return permErr;
    const { id } = await params;
    const job = await prisma.importJob.findUnique({
      where: { id },
      include: {
        Licitacoes: true,
        fileAsset: {
          select: {
            textExtracted: true,
          },
        },
      },
    });
    if (!job) return NextResponse.json({ error: "Job não encontrado" }, { status: 404 });

    const logData = job.log && typeof job.log === "object" ? (job.log as any) : {};
    let extracted = logData.extractedData || {};
    const resumoCompleto = typeof logData.summary === "string" ? logData.summary : undefined;
    const parsed = job.log
      ? BidParseSchema.safeParse((job.log as any).parsed ?? job.log).data || buildParsedFallback(job, extracted)
      : buildParsedFallback(job, extracted);

    const forcedItems = await ensureImportedItems({
      parsed,
      extracted,
      summary: resumoCompleto,
      fileTexts: (job.fileAsset || []).map((asset) => asset.textExtracted || ""),
      logContext: { organizationId: user.organizationId ?? undefined, userId: user.id },
    });

    if (forcedItems.length > 0) {
      extracted = {
        ...extracted,
        itens: forcedItems,
      };
    }

    const faithfulItems = extractItemsForBid(parsed, extracted);
    if (faithfulItems.length === 0) {
      return NextResponse.json(
        {
          error: "Nenhum item fiel ao edital foi extraído. Revise o PDF/extração antes de confirmar.",
          code: "NO_FAITHFUL_ITEMS",
        },
        { status: 422 }
      );
    }

    const cabecalho = {
      orgao: cleanField(parsed.orgao),
      numeroProcesso: cleanField(parsed.numeroProcesso),
      numeroEdital: cleanField(parsed.numeroEdital),
      ano: parsed.ano ?? null,
    } as any;

    let bidId = job.licitacaoId ?? job.Licitacoes?.id ?? null;
    if (!bidId) {
      // attempt dedup again
      const existing = await prisma.licitacoes.findFirst({
        where: {
          OR: [
            parsed.numeroProcesso
              ? { orgao: parsed.orgao, numeroProcesso: parsed.numeroProcesso }
              : undefined,
            parsed.numeroEdital && parsed.ano
              ? { orgao: parsed.orgao, numeroEdital: parsed.numeroEdital, ano: parsed.ano }
              : undefined,
          ].filter(Boolean) as any,
        },
      });
      bidId = existing?.id ?? null;
    }

    let bid;
    let isExisting = false;
    if (bidId) {
      bid = await prisma.licitacoes.findUnique({
        where: { id: bidId },
      }) as any;
      isExisting = !!bid;
    }

    if (!bid) {
      bid = await prisma.licitacoes.upsert({
        where: { importJobId: id },
        update: {},
        create: {
          importJobId: id,
          orgao: cabecalho.orgao,
          numeroProcesso: cabecalho.numeroProcesso,
          numeroEdital: cabecalho.numeroEdital,
          ano: parsed.ano ?? null,
          resumoCompleto: resumoCompleto,
          dadosEstruturados: {
            ...extracted,
            analise: parsed.analise || extracted?.analise,
            cabecalho,
          },
          itensExtraidos: extracted?.itens || null,
          cabecalho,
        },
      });
    }

    // Atualizar licitação com dados consolidados do parse
    await prisma.licitacoes.update({
      where: { id: bid.id },
      data: {
        orgao: cabecalho.orgao,
        numeroProcesso: cabecalho.numeroProcesso,
        numeroEdital: cabecalho.numeroEdital,
        ano: parsed.ano ?? undefined,
        resumoCompleto: resumoCompleto,
        dadosEstruturados: {
          ...extracted,
          analise: parsed.analise || extracted?.analise,
          cabecalho,
        },
        itensExtraidos: extracted?.itens || null,
        cabecalho,
      },
    });

    const openDate =
      toDate(parsed.dataAbertura) ||
      toDate(extracted?.dataPublicacao) ||
      toDate(extracted?.analise?.resumoExecutivo?.dataHoraSessao);
    const closeDate = toDate(parsed.dataEncerramento) || toDate(extracted?.dataEncerramento);

    const title =
      cleanField(parsed.title) ||
      cleanField(extracted?.objeto) ||
      cleanField(parsed.analise?.resumoExecutivo?.objeto) ||
      cleanField(extracted?.analise?.resumoExecutivo?.objeto) ||
      `Proposta - ${cabecalho.numeroEdital || "S/N"}`;

    const description =
      cleanField(parsed.description) ||
      cleanField(extracted?.bloco2_objeto?.descricaoLiteral) ||
      cleanField(extracted?.bloco2_objeto) ||
      undefined;

    const persistedBid = await prisma.bid.upsert({
      where: { licitacaoId: bid.id },
      update: {
        orgao: cabecalho.orgao || "Órgão",
        numeroProcesso: cabecalho.numeroProcesso || undefined,
        numeroEdital: cabecalho.numeroEdital || undefined,
        ano: parsed.ano ?? undefined,
        title,
        description,
        openDate,
        closeDate,
        companyId: job.companyId || undefined,
        organizationId: user.organizationId ?? undefined,
      },
      create: {
        licitacaoId: bid.id,
        orgao: cabecalho.orgao || "Órgão",
        numeroProcesso: cabecalho.numeroProcesso || undefined,
        numeroEdital: cabecalho.numeroEdital || undefined,
        ano: parsed.ano ?? undefined,
        title,
        description,
        openDate,
        closeDate,
        companyId: job.companyId || undefined,
        organizationId: user.organizationId ?? undefined,
      },
    });

    // Criar ou atualizar BidItems
    const itemsToPersist = faithfulItems;
    console.log(`Processando ${itemsToPersist.length} itens para BidItem`);

    if (itemsToPersist.length > 0) {
      const existingBidItems = await prisma.bidItem.findMany({
        where: { bidId: persistedBid.id },
        select: { description: true, quantity: true, unit: true, referencePrice: true },
      });

      const existingKeys = new Set(
        existingBidItems.map((item) =>
          `${normalizeText(item.description).toLowerCase()}|${item.quantity}|${(item.unit || "").toUpperCase()}|${item.referencePrice ?? ""}`
        )
      );

      const missingItems = itemsToPersist.filter((item) => {
        const key = `${normalizeText(item.description).toLowerCase()}|${item.quantity}|${(item.unit || "").toUpperCase()}|${item.referencePrice ?? ""}`;
        return !existingKeys.has(key);
      });

      if (missingItems.length > 0) {
        await prisma.bidItem.createMany({
          data: missingItems.map((item) => ({
            bidId: persistedBid.id,
            description: item.description,
            quantity: item.quantity,
            unit: item.unit,
            referencePrice: item.referencePrice,
          })),
        });
      }

      console.log(`✅ BidItems criados: ${missingItems.length} (já existentes: ${itemsToPersist.length - missingItems.length})`);
    }

    // Garantir uma proposta rascunho vinculada ao bid importado.
    // A tela /proposals lista registros de Proposal, não apenas Bid/Licitação.
    const persistedBidItems = await prisma.bidItem.findMany({
      where: { bidId: persistedBid.id },
      orderBy: { id: "asc" },
    });

    let proposal = await prisma.proposal.findFirst({
      where: { bidId: persistedBid.id },
      include: {
        proposalItem: {
          select: { id: true, bidItemId: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    if (!proposal) {
      proposal = await prisma.proposal.create({
        data: {
          bidId: persistedBid.id,
          status: "EM_PREPARACAO",
          observacao: "Proposta criada automaticamente a partir da importação do edital.",
          proposalItem: persistedBidItems.length > 0 ? {
            create: persistedBidItems.map((item) => ({
              bidItemId: item.id,
              codigoItem: null,
              descricaoItem: item.description,
              quantidadeItem: item.quantity,
              valorOrcado: item.referencePrice,
              valorUnitario: item.referencePrice,
              valorCotacao: item.referencePrice,
              valorTotal: item.referencePrice !== null && item.referencePrice !== undefined
                ? item.referencePrice * item.quantity
                : null,
            })),
          } : undefined,
        },
        include: {
          proposalItem: {
            select: { id: true, bidItemId: true },
          },
        },
      });
    } else if (persistedBidItems.length > 0) {
      const existingProposalBidItemIds = new Set(
        proposal.proposalItem
          .map((item) => item.bidItemId)
          .filter((value): value is string => Boolean(value))
      );

      const missingProposalItems = persistedBidItems.filter((item) => !existingProposalBidItemIds.has(item.id));
      if (missingProposalItems.length > 0) {
        await prisma.proposalItem.createMany({
          data: missingProposalItems.map((item) => ({
            proposalId: proposal!.id,
            bidItemId: item.id,
            codigoItem: null,
            descricaoItem: item.description,
            quantidadeItem: item.quantity,
            valorOrcado: item.referencePrice,
            valorUnitario: item.referencePrice,
            valorCotacao: item.referencePrice,
            valorTotal: item.referencePrice !== null && item.referencePrice !== undefined
              ? item.referencePrice * item.quantity
              : null,
          })),
        });
      }
    }

    const finalBidId = bid.id;

    // Salvar parecer jurídico estruturado na Licitação
    if (job.log && typeof job.log === 'object') {
      const logData = job.log as any;
      if (logData.extractedData) {
        try {
          // Suporte ao formato parecer_tecnico (blocos aninhados) gerado pelo AI
          const pt = logData.extractedData?.analise?.parecer_tecnico || {};
          const analiseStd = logData.extractedData?.analise || {};
          const ptStr = (v: any): string => {
            if (!v) return "";
            if (typeof v === "string") return v;
            if (Array.isArray(v)) return v.map((x: any) => typeof x === "string" ? `- ${x}` : `- ${JSON.stringify(x)}`).join("\n");
            return Object.entries(v).map(([k, val]) => `${k}: ${typeof val === "object" ? JSON.stringify(val) : val}`).join("\n");
          };

          // Montar bloco3 (Habilitação Jurídica) a partir do formato parecer_tecnico
          const habJuridicaFromPt = pt.bloco_4_habilitacao
            ? [
                pt.bloco_4_habilitacao.juridica ? "Habilitação Jurídica:\n" + ptStr(pt.bloco_4_habilitacao.juridica) : "",
                pt.bloco_4_habilitacao.fiscal_trabalhista ? "Fiscal/Trabalhista:\n" + ptStr(pt.bloco_4_habilitacao.fiscal_trabalhista) : "",
                pt.bloco_4_habilitacao.declaracoes ? "Declarações:\n" + ptStr(pt.bloco_4_habilitacao.declaracoes) : "",
              ].filter(Boolean).join("\n\n")
            : "";

          await saveParecer(id, {
            parecerCompleto: logData.summary || "",
            resumoExecutivo: logData.extractedData.resumoExecutivo || ptStr(pt.bloco_1_resumo_executivo) || "",
            pontosCriticos: (logData.extractedData.pontosCriticos && !logData.extractedData.pontosCriticos.startsWith("0 itens") && !logData.extractedData.pontosCriticos.match(/^\d+ itens extraídos/))
              ? logData.extractedData.pontosCriticos
              : ptStr(pt.bloco_2_pontos_criticos) || "",
            estruturaProposta: ptStr(logData.extractedData.estruturaProposta) || ptStr(pt.bloco_3_estruturacao_proposta) || "",
            documentosHabilitacao: logData.extractedData.documentosHabilitacao || ptStr(pt.bloco_4_habilitacao) || "",
            cronograma: logData.extractedData.checklist || ptStr(pt.bloco_5_checklist_participacao) || "",
            analiseJuridica: logData.extractedData.analiseJuridica || ptStr(pt.bloco_6_analise_juridica_estrategica) || "",
            estrategiaRecomendada: logData.extractedData.sugestoesTaticas || ptStr(pt.bloco_7_sugestoes_taticas) || "",
            bloco2_objeto:
              (
                logData.extractedData?.bloco2_objeto?.descricaoLiteral ||
                logData.extractedData?.bloco2_objeto ||
                logData.extractedData?.analise?.resumoExecutivo?.objeto ||
                pt.bloco_1_resumo_executivo?.objeto ||
                logData.extractedData?.objeto ||
                logData.extractedData?.cabecalho?.objeto
              ) || (typeof logData.summary === 'string' ? (logData.summary.match(/Objeto\s+do\s+Certame:\s*([\s\S]*?)(?:\n\s*(Valor\s+Estimado|Data\s+de\s+Publica|Data\/Hora|Portal\s+Eletrônico|Modalidade|Número\s+do\s+Edital|Número\s+do\s+Processo)\b|$)/i)?.[1] || '') : ''),
            // Blocos ausentes: extraídos do formato analise.bloco* (prompt padrão) ou parecer_tecnico (prompt customizado)
            bloco1_identificacao: ptStr(analiseStd.bloco1_identificacao) || ptStr(pt.bloco_1_resumo_executivo) || "",
            bloco3_habilitacao_juridica: ptStr(analiseStd.bloco3_habilitacao_juridica) || habJuridicaFromPt || "",
            bloco4_qualificacao_economica: ptStr(analiseStd.bloco4_qualificacao_economica) || ptStr(pt.bloco_4_habilitacao?.economica) || "",
            bloco5_qualificacao_tecnica: ptStr(analiseStd.bloco5_qualificacao_tecnica) || ptStr(pt.bloco_3_estruturacao_proposta?.requisitos_tecnicos) || ptStr(pt.bloco_3_estruturacao_proposta) || "",
            bloco6_sancoes: ptStr(analiseStd.bloco6_sancoes) || ptStr(pt.bloco_6_analise_juridica_estrategica) || "",
            bloco7_pagamento: ptStr(analiseStd.bloco7_pagamento) || ptStr(analiseStd.bloco7_proposta) || ptStr(pt.bloco_7_sugestoes_taticas) || "",
            bloco8_alertas: ptStr(analiseStd.bloco8_alertas) || ptStr(pt.bloco_2_pontos_criticos) || "",
          });
          console.log("✅ Parecer jurídico salvo com sucesso");
        } catch (parecerError) {
          console.error("⚠️ Erro ao salvar parecer:", parecerError);
        }
      }
    }

    await prisma.importJob.update({
      where: { id },
      data: {
        status: "CONFIRMED",
        licitacaoId: finalBidId,
      }
    });

    // Entrega da análise no WhatsApp — enfileira pra fila local que o
    // wa-evo-service drena (Vercel não alcança a Evolution local).
    // O usuário recebe resumo + riscos + magic link pra leitura completa.
    if (user.organizationId) {
      try {
        const waUser = await prisma.user.findFirst({
          where: { organizationId: user.organizationId, whatsappNumber: { not: null }, isActive: true },
          select: { id: true, email: true },
          orderBy: { createdAt: "asc" },
        });
        if (waUser?.email) {
          const lic = await prisma.licitacoes.findUnique({
            where: { id: finalBidId },
            select: { resumoExecutivo: true, pontosCriticos: true, bloco2_objeto: true },
          });
          const build = await createMagicSession(waUser.email);
          const base = (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br").replace(/\/$/, "");
          const bidUrl = build ? build(`/bids/${finalBidId}`) : `${base}/bids/${finalBidId}`;
          const resumo = (lic?.resumoExecutivo || lic?.bloco2_objeto || "Edital analisado.").slice(0, 600);
          const riscos = (lic?.pontosCriticos || "").slice(0, 400);
          const text =
            `📄 *Análise do edital pronta!*\n\n${resumo}\n\n` +
            (riscos ? `⚠️ *Pontos de atenção:*\n${riscos}\n\n` : "") +
            `Leitura completa: ${bidUrl}`;
          const journey =
            (await prisma.whatsJourney.findUnique({ where: { organizationId: user.organizationId } })) ??
            (await prisma.whatsJourney.create({ data: { organizationId: user.organizationId, userId: waUser.id } }));
          await prisma.whatsJourneyMessage.create({
            data: { journeyId: journey.id, step: 91, kind: "analise", text },
          });
        }
      } catch (waErr) {
        console.warn("⚠️ WhatsApp análise não enfileirada:", waErr);
      }
    }

    // Marcar notificação PNCP como importada (se o job tiver pncpUrl)
    const jobLog = job.log && typeof job.log === "object" ? (job.log as any) : {};
    const pncpUrlFromLog = jobLog.pncpUrl;
    if (pncpUrlFromLog) {
      try {
        await prisma.pncpNotification.updateMany({
          where: { pncpUrl: pncpUrlFromLog },
          data: { isImported: true, isRead: true },
        });
        console.log(`✅ Notificação PNCP marcada como importada: ${pncpUrlFromLog}`);
      } catch (e) {
        console.warn("⚠️ Erro ao marcar notificação PNCP como importada:", e);
      }
    }

    // Cross-check: certidões que vencem antes do prazo de entrega desta licitação
    let certidoesAVencer: Array<{ id: string; tipo: string; orgaoEmissor: string; dataVencimento: Date; diasRestantes: number }> = [];
    if (closeDate && user.organizationId) {
      const hoje = new Date();
      const certidoesExpirando = await prisma.certidao.findMany({
        where: {
          organizationId: user.organizationId,
          dataVencimento: { lte: closeDate },
        },
        select: { id: true, tipo: true, orgaoEmissor: true, dataVencimento: true },
        orderBy: { dataVencimento: "asc" },
      });
      certidoesAVencer = certidoesExpirando.map((c) => ({
        ...c,
        diasRestantes: Math.ceil((c.dataVencimento.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24)),
      }));
    }

    return NextResponse.json({ bidId: finalBidId, proposalId: proposal?.id ?? null, isExisting, certidoesAVencer });
  } catch (error) {
    console.error("confirm error", error);
    return NextResponse.json({ error: "Falha ao confirmar" }, { status: 500 });
  }
}

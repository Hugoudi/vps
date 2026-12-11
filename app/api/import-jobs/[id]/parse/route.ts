import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { LLMProvider } from "@/lib/llm";
import { getOpenAIKey } from "@/lib/settings";
import { requirePermission } from "@/lib/auth";
import { canUseIA } from "@/lib/plan-gates";
import { checkAiLimit } from "@/lib/ai-limit";
import { acquireSlot, releaseSlot } from "@/lib/concurrency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AI_PARSE_KEY = "ai-parse";
const AI_PARSE_MAX = 10; // máx 10 jobs de IA simultâneos no sistema

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const slot = await acquireSlot(AI_PARSE_KEY, AI_PARSE_MAX);
  if (!slot.ok) {
    return NextResponse.json(
      { error: `Sistema ocupado (${slot.current}/${slot.max} análises em andamento). Tente em instantes.` },
      { status: 429 },
    );
  }

  try {
    const [user, permErr] = await requirePermission("canCreateBids");
    if (permErr) return permErr;

    // Verificar plano: IA disponível apenas a partir do plano LICITANTE
    if (user.organizationId) {
      const org = await prisma.organization.findUnique({ where: { id: user.organizationId }, select: { plan: true } });
      if (org && !canUseIA(org.plan as any)) {
        return NextResponse.json({ error: "Análise por IA disponível a partir do plano Licitante. Faça upgrade em /config/plan." }, { status: 403 });
      }
      const aiLimit = await checkAiLimit(user.organizationId);
      if (!aiLimit.allowed) {
        return NextResponse.json({ error: `Limite de IA atingido (${aiLimit.used}/${aiLimit.limit} análises este mês). Faça upgrade do plano.`, ai_limit_reached: true, used: aiLimit.used, limit: aiLimit.limit }, { status: 429 });
      }
    }
    const { id } = await params;
    console.log(`[PARSE] Iniciando parse para ImportJob id=${id}`);
    const job = await prisma.importJob.findUnique({ where: { id }, include: { fileAsset: true } });

    if (!job) {
      console.log(`[PARSE] Job não encontrado: ${id}`);
      return NextResponse.json({ error: "Job não encontrado" }, { status: 404 });
    }
    if (!job.fileAsset.length) {
      console.log(`[PARSE] Nenhum arquivo no job: ${id}`);
      return NextResponse.json({ error: "Nenhum arquivo" }, { status: 400 });
    }

    const text = job.fileAsset.map((f) => f.textExtracted ?? "").join("\n");
    if (!text.trim()) {
      console.log(`[PARSE] Extração vazia para job: ${id}`);
      return NextResponse.json({ error: "Extração vazia" }, { status: 400 });
    }

    // Buscar prompt ativo: tenta da organização primeiro, depois o global (padrão para todos)
    const activePrompt =
      (user.organizationId
        ? await prisma.promptConfig.findFirst({ where: { isActive: true, organizationId: user.organizationId } })
        : null) ??
      await prisma.promptConfig.findFirst({ where: { isActive: true, organizationId: null } });

    if (!activePrompt) {
      console.warn(`[PARSE] ⚠️ Nenhum PromptConfig ativo encontrado. Usando prompt padrão do LLMProvider.`);
    } else {
      console.log(`[PARSE] ✓ Usando PromptConfig ativo: ${activePrompt.name} (id: ${activePrompt.id})`);
      console.log(`[PARSE] ✓ System Prompt: ${activePrompt.systemPrompt.length} caracteres`);
      console.log(`[PARSE] ✓ User Prompt Template: ${activePrompt.userPromptTemplate.length} caracteres`);
    }
    
    const customPrompt = activePrompt
      ? { 
          systemPrompt: activePrompt.systemPrompt, 
          userPromptTemplate: activePrompt.userPromptTemplate 
        }
      : undefined;

    const apiKey = await getOpenAIKey();
    if (!apiKey) {
      const errorMsg = "Chave OpenAI não configurada. Configure OPENAI_API_KEY no .env ou nas configurações do sistema.";
      console.error(`[PARSE] ${errorMsg}`);
      return NextResponse.json({ error: errorMsg }, { status: 400 });
    }
    
    const llm = new LLMProvider(apiKey, { organizationId: user.organizationId ?? undefined, userId: user.id });
    console.log(`[PARSE] Chamando LLM para análise jurídica + extração de itens (paralelo)...`);

    // Chamada 1 (skipItems=true): 100% focada na análise jurídica (8 blocos), retorna items:[]
    // Chamada 2: 100% focada na extração de itens, todos os 16 384 tokens para itens
    // Ambas em paralelo — sem custo extra de latência
    const [parsed, itemsDedicados] = await Promise.all([
      llm.parseBidFromText(text, customPrompt, true),
      llm.parseItemsOnly(text),
    ]);

    // Sempre usa os itens da chamada dedicada
    console.log(`[PARSE] Análise jurídica: OK. Itens extraídos pela chamada dedicada: ${itemsDedicados.length}.`);
    (parsed as any).items = itemsDedicados;

    console.log(`[PARSE] Dados extraídos pela IA:`, parsed);

    // Dedup lookup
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
    if (existing) {
      console.log(`[PARSE] Licitação já existente encontrada: ${existing.id}`);
    }

    const previousLog = job.log && typeof job.log === "object" ? (job.log as any) : {};
    const nextLog = { ...previousLog, parsed };

    await prisma.importJob.update({
      where: { id },
      data: {
        log: nextLog,
        status: "PARSED",
        dedupMerged: Boolean(existing),
        orgao: parsed.orgao || null,
        numeroProcesso: parsed.numeroProcesso || null,
        numeroEdital: parsed.numeroEdital || null,
        ano: parsed.ano || null,
      },
    });
    console.log(`[PARSE] ImportJob atualizado com dados extraídos.`);

    return NextResponse.json({ parsed, existingBidId: existing?.id });
  } catch (error) {
    console.error("[PARSE] Erro no parse:", error);
    return NextResponse.json({ error: "Falha no parse" }, { status: 500 });
  } finally {
    await releaseSlot(AI_PARSE_KEY);
  }
}

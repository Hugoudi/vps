import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { LLMProvider } from "@/lib/llm";
import { getOpenAIKey } from "@/lib/settings";
import { checkAiLimit } from "@/lib/ai-limit";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const [user, authErr] = await requirePermission("canAccessConfig");
  if (authErr) return authErr;

  const { id } = await params;
  const proposalItem = await prisma.proposalItem.findUnique({
    where: { id },
    include: { bidItem: true, proposal: { select: { bid: { select: { organizationId: true } } } } },
  });
  if (!proposalItem) return NextResponse.json({ error: "Item não encontrado" }, { status: 404 });
  if (!proposalItem.bidItem) return NextResponse.json({ error: "Item de edital não encontrado" }, { status: 404 });

  const orgId = (proposalItem as any).proposal?.bid?.organizationId;
  if (orgId) {
    const aiLimit = await checkAiLimit(orgId);
    if (!aiLimit.allowed) {
      return NextResponse.json({ error: `Limite de IA atingido (${aiLimit.used}/${aiLimit.limit}). Faça upgrade.`, ai_limit_reached: true }, { status: 429 });
    }
  }

  const catalog = await prisma.productCatalog.findMany({ select: { id: true, name: true, description: true } });
  const apiKey = await getOpenAIKey();
  const llm = new LLMProvider(apiKey || undefined, {
    organizationId: orgId ?? undefined,
    userId: user?.id,
  });
  const suggestion = await llm.suggestProduct({
    itemDescription: proposalItem.bidItem.description,
    catalog,
  });

  await prisma.proposalItem.update({
    where: { id },
    data: {
      iaSuggestion: suggestion,
      suggestionStatus: suggestion.status === "MATCH" ? "READY" : "NO_MATCH",
      suggestedProductId: suggestion.chosenProductId ?? null,
    },
  });

  return NextResponse.json({ suggestion });
}

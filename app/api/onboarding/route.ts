import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { upsertSetting } from "@/lib/settings";

// GET /api/onboarding — verifica progresso real no banco
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const orgId = (user as any).organizationId as string | null;
  if (!orgId) return NextResponse.json({ dismissed: true, steps: [] });

  const [dismissed, companyCount, bidCount, proposalCount, keywordCount, certidaoCount, bankAccountSetting] =
    await Promise.all([
      prisma.appSettings.findFirst({ where: { key: "onboarding_dismissed", organizationId: orgId } }),
      prisma.company.count({ where: { organizationId: orgId } }),
      prisma.bid.count({ where: { organizationId: orgId } }),
      prisma.proposal.count({ where: { bid: { organizationId: orgId } } }),
      prisma.pncpKeyword.count({ where: { organizationId: orgId } }),
      prisma.certidao.count({ where: { organizationId: orgId } }),
      prisma.appSettings.findFirst({ where: { key: "BANK_ACCOUNTS", organizationId: orgId } }),
    ]);

  const hasBankAccount = (() => {
    try {
      const arr = JSON.parse(bankAccountSetting?.value ?? "[]");
      return Array.isArray(arr) && arr.length > 0;
    } catch { return false; }
  })();

  const steps = [
    {
      id: "company",
      title: "Cadastre sua empresa",
      description: "Adicione o CNPJ e dados da sua empresa para vincular propostas e certidões.",
      href: "/companies",
      done: companyCount > 0,
    },
    {
      id: "bank_account",
      title: "Cadastre uma conta bancária",
      description: "Registre o banco e a conta da empresa para controle financeiro.",
      href: "/config/contas-bancarias",
      done: hasBankAccount,
    },
    {
      id: "certidao",
      title: "Cadastre uma certidão",
      description: "Registre suas certidões de habilitação e receba alertas antes do vencimento.",
      href: "/certidoes",
      done: certidaoCount > 0,
    },
    {
      id: "keyword",
      title: "Configure o Scanner PNCP",
      description: "Adicione palavras-chave para receber alertas automáticos de novas licitações.",
      href: "/alerts",
      done: keywordCount > 0,
    },
    {
      id: "bid",
      title: "Importe um edital",
      description: "Faça upload do PDF do edital e deixe a IA analisar em segundos.",
      href: "/imports",
      done: bidCount > 0,
    },
    {
      id: "proposal",
      title: "Crie uma proposta",
      description: "Monte a proposta com os itens extraídos pelo sistema e gere o PDF.",
      href: "/proposals",
      done: proposalCount > 0,
    },
  ];

  return NextResponse.json({
    dismissed: dismissed?.value === "true",
    steps,
    completedCount: steps.filter((s) => s.done).length,
    totalCount: steps.length,
  });
}

// POST /api/onboarding/dismiss — marca como dispensado
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const orgId = (user as any).organizationId as string | null;
  if (!orgId) return NextResponse.json({ ok: true });

  const { action } = await req.json().catch(() => ({ action: "dismiss" }));
  if (action === "dismiss") {
    await upsertSetting("onboarding_dismissed", "true", orgId);
  } else if (action === "reset") {
    await upsertSetting("onboarding_dismissed", "false", orgId);
  }

  return NextResponse.json({ ok: true });
}

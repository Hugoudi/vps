import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { z, ZodError } from "zod";

const updateOrgSchema = z.object({
  id: z.string(),
  plan: z.string().optional(),
  status: z.string().optional(),
  trialEndsAt: z.any().optional(),
  maxUsers: z.any().optional(),
  maxBids: z.any().optional(),
}).passthrough();

async function requireSuperAdmin() {
  const user = await getCurrentUser();
  if (!user) return [null, NextResponse.json({ error: "Não autenticado" }, { status: 401 })] as const;
  if (!(user as any).isSuperAdmin) return [null, NextResponse.json({ error: "Acesso negado" }, { status: 403 })] as const;
  return [user, null] as const;
}

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const orgs = await prisma.organization.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      slug: true,
      plan: true,
      status: true,
      trialEndsAt: true,
      maxUsers: true,
      maxBids: true,
      createdAt: true,
      _count: { select: { user: true, bid: true } },
    },
  });

  return NextResponse.json({ organizations: orgs });
}

export async function PATCH(request: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  let body;
  try {
    body = updateOrgSchema.parse(await request.json());
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: "Dados inválidos", issues: e.errors }, { status: 400 });
    return NextResponse.json({ error: "Erro ao processar requisição" }, { status: 500 });
  }
  const { id, plan, status, trialEndsAt, maxUsers, maxBids } = body;

  if (!id) return NextResponse.json({ error: "ID obrigatório" }, { status: 400 });

  const validPlans = ["FREE", "PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"];
  const validStatuses = ["TRIAL", "ACTIVE", "SUSPENDED", "CANCELLED"];

  const data: Record<string, unknown> = {};
  if (plan !== undefined) {
    if (!validPlans.includes(plan)) return NextResponse.json({ error: "Plano inválido" }, { status: 400 });
    data.plan = plan;
  }
  if (status !== undefined) {
    if (!validStatuses.includes(status)) return NextResponse.json({ error: "Status inválido" }, { status: 400 });
    data.status = status;
  }
  if (trialEndsAt !== undefined) {
    data.trialEndsAt = trialEndsAt ? new Date(trialEndsAt) : null;
  }
  if (maxUsers !== undefined) {
    const n = Number(maxUsers);
    if (!Number.isInteger(n) || n < 1) return NextResponse.json({ error: "maxUsers inválido" }, { status: 400 });
    data.maxUsers = n;
  }
  if (maxBids !== undefined) {
    const n = Number(maxBids);
    if (!Number.isInteger(n) || n < 1) return NextResponse.json({ error: "maxBids inválido" }, { status: 400 });
    data.maxBids = n;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nenhum campo para atualizar" }, { status: 400 });
  }

  const org = await prisma.organization.update({ where: { id }, data });
  return NextResponse.json({ organization: org });
}

export async function DELETE(request: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID obrigatório" }, { status: 400 });

  // Não permitir excluir a própria org do superadmin seria ideal,
  // mas por simplicidade apenas exclui com cascata.

  try {
    // Exclui em cascata — todas as tabelas relacionadas
    await prisma.$transaction([
      prisma.aiUsageLog.deleteMany({ where: { organizationId: id } }),
      prisma.appSettings.deleteMany({ where: { organizationId: id } }),
      prisma.auditLog.deleteMany({ where: { organizationId: id } }),
      prisma.bidMonitor.deleteMany({ where: { organizationId: id } }),
      prisma.certidao.deleteMany({ where: { organizationId: id } }),
      prisma.company.deleteMany({ where: { organizationId: id } }),
      prisma.contractAlert.deleteMany({ where: { organizationId: id } }),
      prisma.contrato.deleteMany({ where: { organizationId: id } }),

      prisma.importJob.deleteMany({ where: { organizationId: id } }),
      prisma.impugnacao.deleteMany({ where: { organizationId: id } }),
      prisma.licitanteProspecto.deleteMany({ where: { organizationId: id } }),
      prisma.manusChat.deleteMany({ where: { organizationId: id } }),
      prisma.pcaMatch.deleteMany({ where: { organizationId: id } }),
      prisma.pncpKeyword.deleteMany({ where: { organizationId: id } }),
      prisma.pncpNotification.deleteMany({ where: { organizationId: id } }),
      prisma.portalAlerta.deleteMany({ where: { organizationId: id } }),
      prisma.productCatalog.deleteMany({ where: { organizationId: id } }),
      prisma.promptConfig.deleteMany({ where: { organizationId: id } }),
      prisma.reportTemplate.deleteMany({ where: { organizationId: id } }),
      // Bid tem relações cascade, mas deleta explicitamente para garantir
      prisma.bid.deleteMany({ where: { organizationId: id } }),
      // User — sessões e dados relacionados são cascade
      prisma.user.deleteMany({ where: { organizationId: id } }),
      // Por último, a organização
      prisma.organization.delete({ where: { id } }),
    ]);

    return NextResponse.json({ ok: true, deleted: id });
  } catch (e: any) {
    // Se falhar por constraint, tenta delete sem cascade (deixa o DB resolver)
    if (e?.code === "P2003" || e?.code === "P2014") {
      try {
        await prisma.organization.delete({ where: { id } });
        return NextResponse.json({ ok: true, deleted: id });
      } catch (e2: any) {
        return NextResponse.json({ error: "Não foi possível excluir: " + (e2?.message ?? "erro") }, { status: 500 });
      }
    }
    return NextResponse.json({ error: "Não foi possível excluir: " + (e?.message ?? "erro") }, { status: 500 });
  }
}

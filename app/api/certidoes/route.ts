import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { canUseCertidoes } from "@/lib/plan-gates";

export const runtime = "nodejs";

const bodySchema = z.object({
  tipo: z.string().min(1),
  orgaoEmissor: z.string().min(1),
  numero: z.string().optional(),
  dataEmissao: z.string().optional().nullable(),
  dataVencimento: z.string(),
  diasAviso: z.array(z.number()).optional(),
  observacao: z.string().optional().nullable(),
});

// ── GET /api/certidoes ────────────────────────────────────────────────────────
export async function GET(request: Request) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const certidoes = await prisma.certidao.findMany({
      where: { organizationId: orgId },
      orderBy: { dataVencimento: "asc" },
      take: 500,
    });

    // Recalcular status dinamicamente
    const hoje = new Date();
    const result = certidoes.map((c) => {
      const diffMs = c.dataVencimento.getTime() - hoje.getTime();
      const diasRestantes = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      let status: "VALIDA" | "VENCENDO" | "VENCIDA" = "VALIDA";
      if (diasRestantes < 0) status = "VENCIDA";
      else if (diasRestantes <= 30) status = "VENCENDO";
      return { ...c, diasRestantes, status };
    });

    return NextResponse.json(result);
  } catch (err) {
    logger.error({ err }, "[certidoes] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

// ── POST /api/certidoes ───────────────────────────────────────────────────────
export async function POST(request: Request) {
  try {
    const [user, err] = await requirePermission("canCreateBids");
    if (err) return err;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });
    // Verificar plano: certidões disponíveis a partir do plano LICITANTE
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true } });
    if (org && !canUseCertidoes(org.plan as any)) {
      return NextResponse.json({ error: "Gestão de certidões disponível a partir do plano Licitante. Faça upgrade em /config/plan." }, { status: 403 });
    }
    const body = bodySchema.parse(await request.json());

    const certidao = await prisma.certidao.create({
      data: {
        organizationId: orgId,
        tipo: body.tipo,
        orgaoEmissor: body.orgaoEmissor,
        numero: body.numero ?? null,
        dataEmissao: body.dataEmissao ? new Date(body.dataEmissao) : null,
        dataVencimento: new Date(body.dataVencimento),
        diasAviso: body.diasAviso ?? [30, 15, 7, 3],
        observacao: body.observacao ?? null,
      },
    });

    await createAuditLog({
      userId: user.id,
      organizationId: user.organizationId ?? undefined,
      action: "OTHER",
      entityType: "Certidao",
      entityId: certidao.id,
      description: `Certidão criada: ${certidao.tipo}`,
    });

    return NextResponse.json(certidao, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.errors }, { status: 422 });
    }
    logger.error({ err }, "[certidoes] POST erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

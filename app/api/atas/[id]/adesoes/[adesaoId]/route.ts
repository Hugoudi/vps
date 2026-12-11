import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

/** Converte "YYYY-MM-DD" em Date de meio-dia UTC para evitar virada de dia no timezone Brasil */
function parseDateOnly(s: string): Date {
  return new Date(`${s.slice(0, 10)}T12:00:00.000Z`);
}

const UpdateSchema = z.object({
  status: z.enum(["PENDENTE", "ACEITA", "RECUSADA", "ENCERRADA"]).optional(),
  orgaoAderente: z.string().min(1).optional(),
  cnpjAderente: z.string().optional(),
  municipio: z.string().optional(),
  uf: z.string().max(2).optional(),
  responsavel: z.string().optional(),
  telefone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  numeroAutorizacao: z.string().optional(),
  observacao: z.string().optional(),
  dataAceite: z.string().optional(),
  dataEncerramento: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; adesaoId: string }> }
) {
  const [, authErr] = await requirePermission("canEditAtas");
  if (authErr) return authErr;

  const { adesaoId } = await params;

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const { dataAceite, dataEncerramento, email, ...rest } = parsed.data;

  const updated = await prisma.ataAdesao.update({
    where: { id: adesaoId },
    data: {
      ...rest,
      email: email || null,
      ...(dataAceite ? { dataAceite: parseDateOnly(dataAceite) } : {}),
      ...(dataEncerramento ? { dataEncerramento: parseDateOnly(dataEncerramento) } : {}),
    },
    include: {
      ataAdesaoItem: { include: { ataItem: { include: { bidItem: true } } } },
    },
  });

  return NextResponse.json(updated);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; adesaoId: string }> }
) {
  const [, authErr] = await requirePermission("canDeleteAtas");
  if (authErr) return authErr;

  const { adesaoId } = await params;

  await prisma.ataAdesao.delete({ where: { id: adesaoId } });

  return NextResponse.json({ ok: true });
}

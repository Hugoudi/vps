/**
 * PATCH  /api/licitantes/[id]  — atualiza status, notas, tags, responsável
 * DELETE /api/licitantes/[id]  — remove (soft-delete)
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  status:      z.enum(["NOVO","CONTATADO","INTERESSADO","NEGOCIANDO","CONVERTIDO","DESCARTADO"]).optional(),
  notes:       z.string().optional().nullable(),
  tags:        z.array(z.string()).optional(),
  responsavel: z.string().optional().nullable(),
  email:       z.string().email().optional().nullable(),
  telefone:    z.string().optional().nullable(),
  site:        z.string().optional().nullable(),
  contatadoEm: z.string().optional().nullable(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body ?? {});
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 422 });

  const existing = await prisma.licitanteProspecto.findFirst({
    where: { id, organizationId: user.organizationId! },
  });
  if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

  const data = parsed.data;
  const updateData: any = { updatedAt: new Date() };

  if (data.status !== undefined)      updateData.status      = data.status;
  if (data.notes !== undefined)       updateData.notes       = data.notes;
  if (data.tags !== undefined)        updateData.tags        = data.tags;
  if (data.responsavel !== undefined) updateData.responsavel = data.responsavel;
  if (data.email !== undefined)       updateData.email       = data.email;
  if (data.telefone !== undefined)    updateData.telefone    = data.telefone;
  if (data.site !== undefined)        updateData.site        = data.site;
  if (data.contatadoEm !== undefined) {
    updateData.contatadoEm = data.contatadoEm ? new Date(data.contatadoEm) : null;
  }
  if (data.status === "CONTATADO" && !existing.contatadoEm && !data.contatadoEm) {
    updateData.contatadoEm = new Date();
  }

  const updated = await prisma.licitanteProspecto.update({ where: { id }, data: updateData });
  return NextResponse.json({ ok: true, prospecto: updated });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  const { id } = await params;

  const existing = await prisma.licitanteProspecto.findFirst({
    where: { id, organizationId: user.organizationId! },
  });
  if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

  await prisma.licitanteProspecto.update({
    where: { id },
    data: { isActive: false, updatedAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}

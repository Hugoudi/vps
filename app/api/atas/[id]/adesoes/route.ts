import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

/** Converte "YYYY-MM-DD" em Date de meio-dia UTC para evitar virada de dia no timezone Brasil */
function parseDateOnly(s: string): Date {
  return new Date(`${s.slice(0, 10)}T12:00:00.000Z`);
}

const AdesaoSchema = z.object({
  orgaoAderente: z.string().min(1),
  cnpjAderente: z.string().optional(),
  municipio: z.string().optional(),
  uf: z.string().max(2).optional(),
  responsavel: z.string().optional(),
  telefone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  dataSolicitacao: z.string().optional(),
  numeroAutorizacao: z.string().optional(),
  observacao: z.string().optional(),
  items: z.array(z.object({
    ataItemId: z.string(),
    quantidadeSolicitada: z.number().positive(),
    quantidadeAutorizada: z.number().min(0).optional(),
    valorUnitario: z.number().min(0).optional(),
  })).min(1),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const [, authErr] = await requirePermission("canViewAtas");
  if (authErr) return authErr;

  const { id } = await params;

  const adesoes = await prisma.ataAdesao.findMany({
    where: { ataId: id },
    orderBy: { createdAt: "desc" },
    include: {
      ataAdesaoItem: {
        include: {
          ataItem: {
            include: { bidItem: true },
          },
        },
      },
    },
  });

  return NextResponse.json(adesoes);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const [, authErr] = await requirePermission("canCreateAtas");
  if (authErr) return authErr;

  const { id } = await params;

  const ata = await prisma.ata.findUnique({
    where: { id },
    include: { ataItem: true },
  });
  if (!ata) return NextResponse.json({ error: "ATA não encontrada" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const parsed = AdesaoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const { items, ...adesaoData } = parsed.data;

  // Valida que cada item pertence à ATA e que a qtd não excede 50% da contratada
  for (const it of items) {
    const ataItem = ata.ataItem.find(i => i.id === it.ataItemId);
    if (!ataItem) {
      return NextResponse.json(
        { error: `Item ${it.ataItemId} não pertence a esta ATA` },
        { status: 422 }
      );
    }
    const limite = ataItem.quantidadeContratada * 0.5;
    if (it.quantidadeSolicitada > limite) {
      return NextResponse.json(
        { error: `Item ${ataItem.id}: quantidade solicitada (${it.quantidadeSolicitada}) excede o limite de 50% da contratada (${limite})` },
        { status: 422 }
      );
    }
  }

  const adesao = await prisma.ataAdesao.create({
    data: {
      ataId: id,
      orgaoAderente: adesaoData.orgaoAderente,
      cnpjAderente: adesaoData.cnpjAderente ?? null,
      municipio: adesaoData.municipio ?? null,
      uf: adesaoData.uf ?? null,
      responsavel: adesaoData.responsavel ?? null,
      telefone: adesaoData.telefone ?? null,
      email: adesaoData.email || null,
      dataSolicitacao: adesaoData.dataSolicitacao
        ? parseDateOnly(adesaoData.dataSolicitacao)
        : new Date(),
      numeroAutorizacao: adesaoData.numeroAutorizacao ?? null,
      observacao: adesaoData.observacao ?? null,
      ataAdesaoItem: {
        create: items.map(it => ({
          ataItemId: it.ataItemId,
          quantidadeSolicitada: it.quantidadeSolicitada,
          quantidadeAutorizada: it.quantidadeAutorizada ?? 0,
          valorUnitario: it.valorUnitario ?? 0,
        })),
      },
    },
    include: {
      ataAdesaoItem: { include: { ataItem: { include: { bidItem: true } } } },
    },
  });

  return NextResponse.json(adesao, { status: 201 });
}

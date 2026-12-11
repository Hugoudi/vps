/**
 * GET  /api/licitantes       — lista prospectos com filtros e paginação
 * POST /api/licitantes       — cadastra/importa prospecto (upsert por CNPJ)
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

export const runtime = "nodejs";

// ── GET ───────────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  if (!user.organizationId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

  const p        = req.nextUrl.searchParams;
  const q        = (p.get("q") ?? "").trim();
  const uf       = (p.get("uf") ?? "").trim().toUpperCase();
  const status   = p.get("status") ?? undefined;
  const page     = Math.max(1, parseInt(p.get("page") ?? "1") || 1);
  const pageSize = Math.min(100, parseInt(p.get("pageSize") ?? "25") || 25);
  const skip     = (page - 1) * pageSize;

  const where: any = {
    organizationId: user.organizationId,
    isActive: true,
    ...(q
      ? {
          OR: [
            { nome: { contains: q, mode: "insensitive" } },
            { nomeFantasia: { contains: q, mode: "insensitive" } },
            { cnpj: { contains: q.replace(/\D/g, "") } },
            { municipio: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(uf ? { uf } : {}),
    ...(status ? { status } : {}),
  };

  const [total, prospectos] = await Promise.all([
    prisma.licitanteProspecto.count({ where }),
    prisma.licitanteProspecto.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        cnpj: true,
        nome: true,
        nomeFantasia: true,
        uf: true,
        municipio: true,
        email: true,
        telefone: true,
        cnae: true,
        cnaeDescricao: true,
        porte: true,
        totalContratos: true,
        valorTotal: true,
        ultimoContrato: true,
        ufsAtuacao: true,
        status: true,
        tags: true,
        notes: true,
        responsavel: true,
        contatadoEm: true,
        source: true,
        enrichedAt: true,
        createdAt: true,
      },
    }),
  ]);

  // Contagem por status
  const porStatus = await prisma.licitanteProspecto.groupBy({
    by: ["status"],
    where: { organizationId: user.organizationId, isActive: true },
    _count: { _all: true },
  });

  return NextResponse.json({
    total,
    page,
    pageSize,
    pages: Math.ceil(total / pageSize),
    prospectos,
    porStatus: porStatus.map((s) => ({ status: s.status, count: s._count._all })),
  });
}

// ── POST ──────────────────────────────────────────────────────────────────────

const createSchema = z.object({
  cnpj:           z.string().min(11).transform((v) => v.replace(/\D/g, "")),
  nome:           z.string().optional(),
  nomeFantasia:   z.string().optional(),
  uf:             z.string().length(2).optional(),
  municipio:      z.string().optional(),
  cep:            z.string().optional(),
  endereco:       z.string().optional(),
  email:          z.string().email().optional().nullable(),
  telefone:       z.string().optional().nullable(),
  site:           z.string().optional().nullable(),
  cnae:           z.string().optional(),
  cnaeDescricao:  z.string().optional(),
  porte:          z.string().optional(),
  capitalSocial:  z.number().optional().nullable(),
  dataAbertura:   z.string().optional(),
  simplesNacional: z.boolean().optional(),
  socios:         z.any().optional(),
  totalContratos: z.number().int().optional(),
  valorTotal:     z.number().optional(),
  ultimoContrato: z.string().optional(),
  ufsAtuacao:     z.array(z.string()).optional(),
  status:         z.enum(["NOVO","CONTATADO","INTERESSADO","NEGOCIANDO","CONVERTIDO","DESCARTADO"]).optional(),
  tags:           z.array(z.string()).optional(),
  notes:          z.string().optional().nullable(),
  responsavel:    z.string().optional().nullable(),
  source:         z.enum(["pncp","manual","import"]).optional(),
  enrichedAt:     z.string().optional(),
});

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  if (!user.organizationId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Body inválido" }, { status: 400 });

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos", details: parsed.error.flatten() }, { status: 422 });
  }

  const data = parsed.data;

  // ufsAtuacao é agregativo: no re-add (quick add) mescla com o que já existe
  // em vez de sobrescrever — e não zera quando o campo não é enviado.
  const existing = await prisma.licitanteProspecto.findUnique({
    where: { cnpj_organizationId: { cnpj: data.cnpj, organizationId: user.organizationId } },
    select: { ufsAtuacao: true },
  });
  const ufsAtuacao = data.ufsAtuacao
    ? [...new Set([...(existing?.ufsAtuacao ?? []), ...data.ufsAtuacao])]
    : undefined;

  const prospecto = await prisma.licitanteProspecto.upsert({
    where: { cnpj_organizationId: { cnpj: data.cnpj, organizationId: user.organizationId } },
    update: {
      nome:           data.nome,
      nomeFantasia:   data.nomeFantasia,
      uf:             data.uf,
      municipio:      data.municipio,
      cep:            data.cep,
      endereco:       data.endereco,
      email:          data.email,
      telefone:       data.telefone,
      site:           data.site,
      cnae:           data.cnae,
      cnaeDescricao:  data.cnaeDescricao,
      porte:          data.porte,
      capitalSocial:  data.capitalSocial,
      dataAbertura:   data.dataAbertura,
      simplesNacional: data.simplesNacional,
      socios:         data.socios,
      totalContratos: data.totalContratos,
      valorTotal:     data.valorTotal,
      ultimoContrato: data.ultimoContrato,
      ufsAtuacao,
      tags:           data.tags,
      notes:          data.notes,
      responsavel:    data.responsavel,
      enrichedAt:     data.enrichedAt ? new Date(data.enrichedAt) : undefined,
      updatedAt:      new Date(),
    },
    create: {
      organizationId: user.organizationId,
      cnpj:           data.cnpj,
      nome:           data.nome,
      nomeFantasia:   data.nomeFantasia,
      uf:             data.uf,
      municipio:      data.municipio,
      cep:            data.cep,
      endereco:       data.endereco,
      email:          data.email,
      telefone:       data.telefone,
      site:           data.site,
      cnae:           data.cnae,
      cnaeDescricao:  data.cnaeDescricao,
      porte:          data.porte,
      capitalSocial:  data.capitalSocial,
      dataAbertura:   data.dataAbertura,
      simplesNacional: data.simplesNacional,
      socios:         data.socios,
      totalContratos: data.totalContratos,
      valorTotal:     data.valorTotal,
      ultimoContrato: data.ultimoContrato,
      ufsAtuacao:     ufsAtuacao ?? [],
      status:         data.status ?? "NOVO",
      tags:           data.tags ?? [],
      notes:          data.notes,
      responsavel:    data.responsavel,
      source:         data.source ?? "pncp",
      enrichedAt:     data.enrichedAt ? new Date(data.enrichedAt) : undefined,
    },
  });

  return NextResponse.json({ ok: true, prospecto }, { status: 201 });
}

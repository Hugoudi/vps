import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { checkAuth, requirePermission } from "@/lib/auth";

const companyWriteSchema = z.object({
  name: z.string().min(1).max(200),
  cnpj: z.string().max(20).optional().nullable(),
  ie: z.string().max(30).optional().nullable(),
  endereco: z.string().max(300).optional().nullable(),
  numero: z.string().max(20).optional().nullable(),
  bairro: z.string().max(100).optional().nullable(),
  cidade: z.string().max(100).optional().nullable(),
  uf: z.string().max(2).optional().nullable(),
  cep: z.string().max(10).optional().nullable(),
  telefone: z.string().max(30).optional().nullable(),
  email: z.string().max(200).optional().nullable(),
  banco: z.string().max(100).optional().nullable(),
  agencia: z.string().max(20).optional().nullable(),
  conta: z.string().max(30).optional().nullable(),
  pix: z.string().max(150).optional().nullable(),
  representanteNome: z.string().max(200).optional().nullable(),
  representanteNacionalidade: z.string().max(50).optional().nullable(),
  representanteEstadoCivil: z.string().max(30).optional().nullable(),
  representanteRg: z.string().max(30).optional().nullable(),
  representanteRgOrgao: z.string().max(30).optional().nullable(),
  representanteCpf: z.string().max(20).optional().nullable(),
  representanteCargo: z.string().max(100).optional().nullable(),
  representanteTelefone: z.string().max(30).optional().nullable(),
  representanteEndereco: z.string().max(300).optional().nullable(),
  validadeProposta: z.string().max(10).optional().nullable(),
  // Logo em data URL (base64) redimensionada pelo client — máx ~700KB
  logoData: z.string().max(700_000).regex(/^data:image\//, "logoData deve ser data URL de imagem").optional().nullable(),
  logoPosicao: z.enum(["topo-esquerda", "topo-centro", "topo-direita", "marca-dagua", "rodape"]).optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const [user, err] = await checkAuth();
  if (err) return err;
  const orgId = user.organizationId ?? null;

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "100", 10)));
  const skip = (page - 1) * limit;

  const [companies, total] = await prisma.$transaction([
    prisma.company.findMany({
      where: orgId ? { organizationId: orgId } : undefined,
      orderBy: { name: "asc" },
      skip,
      take: limit,
    }),
    prisma.company.count({ where: orgId ? { organizationId: orgId } : undefined }),
  ]);

  return NextResponse.json({ companies, total, page, limit });
}

export async function POST(request: Request) {
  const [user, permErr] = await requirePermission("canAccessConfig");
  if (permErr) return permErr;

  const body = companyWriteSchema.safeParse(await request.json());
  if (!body.success) {
    return NextResponse.json({ error: "Dados inválidos", details: body.error.flatten() }, { status: 400 });
  }

  const company = await prisma.company.create({
    data: { ...body.data, organizationId: user.organizationId ?? undefined },
  });
  return NextResponse.json({ company });
}

export async function PATCH(request: Request) {
  const [user, permErr] = await requirePermission("canAccessConfig");
  if (permErr) return permErr;

  const raw = await request.json();
  if (!raw?.id || typeof raw.id !== "string") {
    return NextResponse.json({ error: "ID é obrigatório" }, { status: 400 });
  }

  const body = companyWriteSchema.partial().safeParse(raw);
  if (!body.success) {
    return NextResponse.json({ error: "Dados inválidos", details: body.error.flatten() }, { status: 400 });
  }

  const company = await prisma.company.findFirst({
    where: user.isSuperAdmin
      ? { id: raw.id }
      : { id: raw.id, organizationId: user.organizationId ?? null },
    select: { id: true },
  });

  if (!company) {
    return NextResponse.json({ error: "Empresa não encontrada" }, { status: 404 });
  }

  const updatedCompany = await prisma.company.update({ where: { id: company.id }, data: body.data });
  return NextResponse.json({ company: updatedCompany });
}

export async function DELETE(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const { id } = await request.json();

    if (!id) {
      return NextResponse.json({ error: "ID da empresa é obrigatório" }, { status: 400 });
    }

    const company = await prisma.company.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
      select: { id: true },
    });

    if (!company) {
      return NextResponse.json({ error: "Empresa não encontrada" }, { status: 404 });
    }

    await prisma.company.delete({ where: { id: company.id } });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error?.code === "P2003") {
      return NextResponse.json(
        { error: "Não é possível excluir empresa vinculada a licitações/importações." },
        { status: 409 }
      );
    }
    console.error("Erro ao excluir empresa:", error);
    return NextResponse.json({ error: "Erro ao excluir empresa" }, { status: 500 });
  }
}

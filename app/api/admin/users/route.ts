import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { hash } from "bcryptjs";

const USERS_PER_PAGE = 25;

export async function GET(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = req.nextUrl;
  const page = Math.max(1, Number(searchParams.get("page") ?? "1"));
  const search = searchParams.get("search")?.trim() ?? "";
  const roleFilter = searchParams.get("role") ?? "";
  const orgFilter = searchParams.get("orgId") ?? "";

  const where: Record<string, unknown> = {};
  if (search) {
    where.OR = [
      { email: { contains: search, mode: "insensitive" } },
      { name: { contains: search, mode: "insensitive" } },
    ];
  }
  if (roleFilter) where.role = roleFilter;
  if (orgFilter) where.organizationId = orgFilter;

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * USERS_PER_PAGE,
      take: USERS_PER_PAGE,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        isSuperAdmin: true,
        createdAt: true,
        lastSeenAt: true,
        emailVerifiedAt: true,
        organizationId: true,
        organization: {
          select: { id: true, name: true, slug: true, plan: true, status: true },
        },
      },
    }),
    prisma.user.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / USERS_PER_PAGE));

  return NextResponse.json({
    users,
    pagination: { page, totalPages, totalItems: total, perPage: USERS_PER_PAGE },
  });
}

export async function PATCH(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const body = await req.json().catch(() => ({}));
  const { id, role, isActive, name, email, newPassword } = body as Record<string, unknown>;

  if (!id || typeof id !== "string") {
    return NextResponse.json({ error: "id é obrigatório" }, { status: 400 });
  }

  const data: Record<string, unknown> = {};
  if (typeof role === "string" && ["ADMIN", "GERENTE", "USUARIO", "VISUALIZADOR"].includes(role)) {
    data.role = role;
  }
  if (typeof isActive === "boolean") {
    data.isActive = isActive;
  }
  if (typeof name === "string" && name.trim().length > 0) {
    data.name = name.trim();
  }
  if (typeof email === "string" && email.trim().length > 0) {
    data.email = email.trim().toLowerCase();
  }
  if (typeof newPassword === "string" && newPassword.length >= 8) {
    data.password = await hash(newPassword, 12);
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nenhum campo para atualizar" }, { status: 400 });
  }

  const updated = await prisma.user.update({
    where: { id },
    data,
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      isSuperAdmin: true,
      createdAt: true,
      lastSeenAt: true,
      emailVerifiedAt: true,
      organizationId: true,
      organization: {
        select: { id: true, name: true, slug: true, plan: true, status: true },
      },
    },
  });

  return NextResponse.json({ user: updated });
}

/**
 * DELETE /api/admin/users?id=xxx
 *
 * Exclusão de usuário (anonimização — LGPD-safe).
 * Não apaga o registro (para não quebrar integridade referencial),
 * mas remove todos os dados pessoais: email, nome, senha, whatsapp.
 * Marca isActive = false para que nenhum email seja enviado.
 */
export async function DELETE(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id é obrigatório" }, { status: 400 });
  }

  // Não permite excluir superadmin
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, isSuperAdmin: true, organizationId: true },
  });
  if (!user) {
    return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });
  }
  if (user.isSuperAdmin) {
    return NextResponse.json({ error: "Não é possível excluir um superadmin" }, { status: 403 });
  }

  // Anonimiza: remove dados pessoais, mantém registro para integridade
  await prisma.user.update({
    where: { id },
    data: {
      email: `excluido_${id.slice(0, 8)}@removido.local`,
      name: "Usuário Excluído",
      password: "",
      whatsappNumber: null,
      isActive: false,
      emailVerificationToken: null,
      emailVerifiedAt: null,
      acceptedTermsAt: null,
      lastSeenAt: null,
    },
  });

  return NextResponse.json({ ok: true, id });
}

import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcryptjs";
import { requireSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function POST(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { orgId, newPassword } = await req.json().catch(() => ({}));

  if (!orgId || typeof orgId !== "string") {
    return NextResponse.json({ error: "orgId obrigatório" }, { status: 400 });
  }
  if (!newPassword || typeof newPassword !== "string" || newPassword.length < 8) {
    return NextResponse.json({ error: "Senha mínima de 8 caracteres" }, { status: 400 });
  }

  // Busca o primeiro usuário ADMIN da organização
  const user = await prisma.user.findFirst({
    where: { organizationId: orgId, role: "ADMIN" },
    select: { id: true, email: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  if (!user) {
    return NextResponse.json({ error: "Nenhum usuário admin encontrado nesta organização" }, { status: 404 });
  }

  const hashed = await hash(newPassword, 12);

  await prisma.user.update({
    where: { id: user.id },
    data: { password: hashed },
  });

  return NextResponse.json({ ok: true, email: user.email, name: user.name });
}

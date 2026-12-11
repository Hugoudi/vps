import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import bcrypt from "bcryptjs";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

    const { currentPassword, newPassword } = await req.json();
    if (!currentPassword || !newPassword) {
      return NextResponse.json({ error: "Senha atual e nova senha são obrigatórias" }, { status: 400 });
    }
    if (newPassword.length < 8) {
      return NextResponse.json({ error: "A nova senha deve ter pelo menos 8 caracteres" }, { status: 400 });
    }

    // Busca o hash atual
    const dbUser = await prisma.user.findUnique({
      where: { id: (user as any).id },
      select: { password: true },
    });
    if (!dbUser?.password) {
      return NextResponse.json({ error: "Conta sem senha cadastrada" }, { status: 400 });
    }

    // Verifica senha atual
    const valid = await bcrypt.compare(currentPassword, dbUser.password);
    if (!valid) {
      return NextResponse.json({ error: "Senha atual incorreta" }, { status: 400 });
    }

    // Atualiza
    const hash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: (user as any).id },
      data: { password: hash },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[change-password]", err);
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

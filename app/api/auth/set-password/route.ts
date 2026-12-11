import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import bcrypt from "bcryptjs";
import { getCurrentUser } from "@/lib/auth";
import { z } from "zod";

const setPasswordSchema = z.object({
  password: z.string().min(8, "A senha deve ter pelo menos 8 caracteres."),
});

/**
 * POST /api/auth/set-password
 *
 * Define a senha de um usuário que entrou pelo fluxo passwordless (email token).
 * Requer autenticação (sessão temporária) e mustSetPassword = true.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    }

    if (!user.mustSetPassword) {
      return NextResponse.json(
        { error: "Sua senha já foi definida." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = setPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Senha inválida." },
        { status: 400 }
      );
    }

    const hashedPassword = await bcrypt.hash(parsed.data.password, 12);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        mustSetPassword: false,
        updatedAt: new Date(),
      },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[set-password] error:", error);
    return NextResponse.json(
      { error: "Erro ao definir senha." },
      { status: 500 }
    );
  }
}

/**
 * GET /api/auth/set-password
 *
 * Verifica se o usuário atual precisa definir a senha.
 */
export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ mustSetPassword: false }, { status: 200 });
    }
    return NextResponse.json(
      { mustSetPassword: Boolean(user.mustSetPassword) },
      { status: 200 }
    );
  } catch {
    return NextResponse.json({ mustSetPassword: false }, { status: 200 });
  }
}

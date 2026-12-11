import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { createAuditLog } from "@/lib/audit";
import {
  generateSessionToken,
  sessionCookieOptions,
  sessionExpiresAt,
} from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const loginVerifySchema = z.object({
  email: z.string(),
  otp: z.string(),
}).passthrough();

// POST /api/auth/login/verify — Valida OTP e cria sessão
export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      "unknown";

    // Rate limit mais agressivo no OTP para evitar brute-force
    const rl = await rateLimit(`login-otp:${ip}`, 5, 15 * 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Muitas tentativas. Tente novamente em 15 minutos." },
        { status: 429 }
      );
    }

    const body = loginVerifySchema.parse(await request.json());
    const { email, otp } = body;

    if (!email || !otp) {
      return NextResponse.json({ error: "Email e código são obrigatórios" }, { status: 400 });
    }

    const user = await prisma.user.findFirst({
      where: { email: String(email).toLowerCase().trim(), isActive: true },
      include: {
        organization: {
          select: { id: true, name: true, slug: true, plan: true, status: true },
        },
      },
    });

    if (
      !user ||
      !user.loginOtp ||
      !user.loginOtpExpiresAt ||
      user.loginOtp !== String(otp).trim() ||
      user.loginOtpExpiresAt < new Date()
    ) {
      return NextResponse.json({ error: "Código inválido ou expirado" }, { status: 401 });
    }

    // Limpar OTP após uso
    await prisma.user.update({
      where: { id: user.id },
      data: { loginOtp: null, loginOtpExpiresAt: null },
    });

    // Criar sessão
    const token = generateSessionToken();
    const expiresAt = sessionExpiresAt();

    await prisma.session.create({
      data: {
        id: randomUUID(),
        token,
        userId: user.id,
        organizationId: user.organizationId ?? null,
        expiresAt,
      },
    });

    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: user.organizationId,
        organization: user.organization,
      },
    });

    response.cookies.set({ ...sessionCookieOptions(expiresAt), value: token });
    response.cookies.set({ name: "userId", value: "", expires: new Date(0), path: "/" });
    response.cookies.set({ name: "orgId", value: "", expires: new Date(0), path: "/" });

    await createAuditLog({
      userId: user.id,
      organizationId: user.organizationId ?? undefined,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user.id,
      description: `Login realizado com OTP: ${user.name} (${user.email})`,
    });

    return response;
  } catch (error) {
    console.error("Erro na verificação OTP:", error);
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

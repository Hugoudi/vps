import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import bcrypt from "bcryptjs";
import { createAuditLog } from "@/lib/audit";
import {
  generateSessionToken,
  sessionCookieOptions,
  sessionExpiresAt,
} from "@/lib/auth";
import { verifyTurnstile } from "@/lib/turnstile";
import { rateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

const loginSchema = z.object({
  username: z.string().optional(),
  name: z.string().optional(),
  email: z.string().optional(),
  password: z.string().min(1, "Senha é obrigatória"),
  cfTurnstileToken: z.string().nullish(),
}).passthrough();

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim()
      ?? request.headers.get("x-real-ip")
      ?? "unknown";

    const parsed = loginSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Usuário e senha são obrigatórios" },
        { status: 400 }
      );
    }
    const body = parsed.data;
    logger.info({ ip, hasTurnstile: !!body.cfTurnstileToken }, "[login] attempt");

    // Limite: 10 tentativas por minuto por IP — protege contra brute force
    const rl = await rateLimit(`login:${ip}`, 10, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Muitas tentativas de login. Aguarde 1 minuto e tente novamente." },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)),
          },
        }
      );
    }
    const username = body.username || body.name || body.email;
    const password = body.password;

    if (!username || !password) {
      return NextResponse.json({ error: "Usuário e senha são obrigatórios" }, { status: 400 });
    }

    const turnstileOk = await verifyTurnstile(body.cfTurnstileToken, ip);
    if (!turnstileOk) {
      return NextResponse.json({ error: "Verificação de segurança falhou. Tente novamente." }, { status: 400 });
    }

    const normalizedUsername = String(username).toLowerCase().trim();

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalizedUsername, mode: "insensitive" } },
          { name: { equals: String(username), mode: "insensitive" } },
        ],
      },
      include: {
        organization: {
          select: { id: true, name: true, slug: true, plan: true, status: true, trialEndsAt: true },
        },
      },
    });

    if (!user) {
      logger.warn({ ip }, "[login] user not found");
      return NextResponse.json({ error: "Credenciais inválidas" }, { status: 401 });
    }

    if (!user.isActive) {
      logger.warn({ userId: user.id }, "[login] user inactive");
      return NextResponse.json({ error: "Credenciais inválidas" }, { status: 401 });
    }

    if (!user.password) {
      logger.warn({ userId: user.id }, "[login] no password set");
      return NextResponse.json(
        { error: "Esta conta não possui senha cadastrada. Contate o suporte." },
        { status: 401 }
      );
    }

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) {
      logger.warn({ userId: user.id }, "[login] password mismatch");
      return NextResponse.json({ error: "Credenciais inválidas" }, { status: 401 });
    }

    logger.info({ userId: user.id }, "[login] success");

    // Criar session token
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

    // Detecta primeiro login (lastSeenAt null = nunca logou antes)
    const isFirstLogin = user.lastSeenAt === null;

    // Atualiza lastSeenAt
    await prisma.user.update({
      where: { id: user.id },
      data:  { lastSeenAt: new Date() },
    });

    // Verifica trial expirado
    const orgStatus = user.organization?.status ?? null;
    let expiredTrial = false;
    if (orgStatus === "TRIAL" && user.organization?.trialEndsAt && user.organization.trialEndsAt < new Date()) {
      expiredTrial = true;
    }

    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: user.organizationId,
        organization: user.organization,
      },
      isFirstLogin,
      orgStatus,
      expiredTrial,
      mustSetPassword: Boolean(user.mustSetPassword),
    });

    response.cookies.set({ ...sessionCookieOptions(expiresAt), value: token });

    // Limpar cookies legados se existirem
    response.cookies.set({ name: "userId", value: "", expires: new Date(0), path: "/" });
    response.cookies.set({ name: "orgId", value: "", expires: new Date(0), path: "/" });

    await createAuditLog({
      userId: user.id,
      organizationId: user.organizationId ?? undefined,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user.id,
      description: `Login realizado: ${user.name} (${user.email})`,
    });

    return response;
  } catch (error: any) {
    logger.error({ err: error?.message }, "[login] internal error");
    return NextResponse.json({ error: "Erro ao fazer login" }, { status: 500 });
  }
}

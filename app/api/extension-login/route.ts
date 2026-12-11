/**
 * POST /api/extension-login
 *
 * Endpoint exclusivo para a extensão Chrome autenticar com e-mail + senha
 * e receber o extensionApiToken do usuário (sem Turnstile).
 * Taxa limitada por IP para bloquear brute-force.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { rateLimit } from "@/lib/rate-limit";
import { z } from "zod";

const extensionLoginSchema = z.object({
  email: z.string().optional(),
  password: z.string().optional(),
}).passthrough();

export const runtime = "nodejs";

function corsHeaders(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  const allowed = origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://");
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

export async function POST(request: NextRequest) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  try {
    // Limite: 10 tentativas por IP em 60 segundos
    const rl = await rateLimit(`ext-login:${ip}`, 10, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: "Muitas tentativas. Aguarde um minuto e tente novamente." },
        { status: 429, headers: corsHeaders(request) }
      );
    }

    const body = extensionLoginSchema.parse(await request.json());
    const email = String(body.email || "").toLowerCase().trim();
    const password = String(body.password || "");

    if (!email || !password) {
      return NextResponse.json(
        { error: "E-mail e senha são obrigatórios" },
        { status: 400, headers: corsHeaders(request) }
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        email: { equals: email, mode: "insensitive" },
        isActive: true,
      },
      select: { id: true, password: true, extensionApiToken: true },
    });

    if (!user || !user.password) {
      return NextResponse.json({ error: "Credenciais inválidas" }, { status: 401, headers: corsHeaders(request) });
    }

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) {
      return NextResponse.json({ error: "Credenciais inválidas" }, { status: 401, headers: corsHeaders(request) });
    }

    // Gera token se ainda não existir
    let token = user.extensionApiToken;
    if (!token) {
      token = randomBytes(32).toString("hex");
      await prisma.user.update({
        where: { id: user.id },
        data: { extensionApiToken: token },
      });
    }

    return NextResponse.json({ ok: true, token }, { headers: corsHeaders(request) });
  } catch {
    return NextResponse.json({ error: "Erro interno do servidor" }, { status: 500, headers: corsHeaders(request) });
  }
}

import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/auth/login/route";

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    session: {
      create: vi.fn(),
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: { compare: vi.fn() },
}));

vi.mock("@/lib/turnstile", () => ({
  verifyTurnstile: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ ok: true, limit: 10, remaining: 9, resetAt: Date.now() + 60000 }),
}));

vi.mock("@/lib/audit", () => ({
  createAuditLog: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/auth", () => ({
  generateSessionToken: vi.fn().mockReturnValue("token123"),
  sessionExpiresAt: vi.fn().mockReturnValue(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)),
  sessionCookieOptions: vi.fn().mockReturnValue({
    name: "sessionToken",
    httpOnly: true,
    path: "/",
    expires: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  }),
}));

import { prisma } from "@/lib/db";
import bcrypt from "bcryptjs";

function mockRequest(body: object) {
  return new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna 400 se faltar usuário ou senha", async () => {
    const res = await POST(mockRequest({}) as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("obrigatórios");
  });

  it("retorna 401 para credenciais inválidas", async () => {
    (prisma.user.findFirst as any).mockResolvedValue(null);
    const res = await POST(mockRequest({ email: "test@example.com", password: "123", cfTurnstileToken: "dev-token-bypass" }) as any);
    expect(res.status).toBe(401);
  });

  it("autentica com sucesso e retorna cookie", async () => {
    (prisma.user.findFirst as any).mockResolvedValue({
      id: "user-1",
      email: "test@example.com",
      password: "hash",
      isActive: true,
      organizationId: null,
    });
    (bcrypt.compare as any).mockResolvedValue(true);
    (prisma.session.create as any).mockResolvedValue({ token: "token123" });

    const res = await POST(mockRequest({ email: "test@example.com", password: "secret", cfTurnstileToken: "dev-token-bypass" }) as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.email).toBe("test@example.com");
  });
});

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/auth";
import { invalidateSessionCache } from "@/lib/session-cache";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;

  if (token) {
    await Promise.all([
      prisma.session.deleteMany({ where: { token } }).catch(() => {}),
      invalidateSessionCache(token),
    ]);
  }

  const response = NextResponse.json({ success: true });

  // Apaga o cookie de sessão
  response.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(0),
  });

  // Limpa cookies legados por precaução
  response.cookies.set({ name: "userId", value: "", expires: new Date(0), path: "/" });
  response.cookies.set({ name: "orgId", value: "", expires: new Date(0), path: "/" });

  return response;
}

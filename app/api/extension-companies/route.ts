import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

function corsHeaders(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  const allowed = origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://");
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

async function resolveUser(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const token = auth?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  return prisma.user.findUnique({
    where: { extensionApiToken: token },
    select: { id: true, organizationId: true, name: true, email: true },
  });
}

export async function GET(req: NextRequest) {
  const user = await resolveUser(req);
  if (!user) {
    return NextResponse.json({ error: "Token inválido" }, { status: 401, headers: corsHeaders(req) });
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() ?? "";

  const companies = await prisma.company.findMany({
    where: {
      organizationId: user.organizationId ?? undefined,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { cnpj: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
    take: 20,
    select: { id: true, name: true, cnpj: true, cidade: true, uf: true },
  });

  return NextResponse.json({ ok: true, companies }, { headers: corsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const user = await resolveUser(req);
  if (!user) {
    return NextResponse.json({ error: "Token inválido" }, { status: 401, headers: corsHeaders(req) });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400, headers: corsHeaders(req) });
  }

  const name = String(body?.name ?? "").trim();
  const cnpj = String(body?.cnpj ?? "").trim();
  if (!name) {
    return NextResponse.json({ error: "Nome da empresa é obrigatório" }, { status: 400, headers: corsHeaders(req) });
  }

  const company = await prisma.company.create({
    data: {
      name,
      cnpj: cnpj || null,
      organizationId: user.organizationId ?? undefined,
    },
    select: { id: true, name: true, cnpj: true, cidade: true, uf: true },
  });

  return NextResponse.json({ ok: true, company }, { headers: corsHeaders(req) });
}

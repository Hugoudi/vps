import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { extractSessionId } from "@/lib/bid-monitor";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

// Permite requests de extensões Chrome (chrome-extension://) e do próprio domínio
function corsHeaders(req: NextRequest) {
  const origin = req.headers.get("origin") ?? "";
  const allowed = origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://");
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "null",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

const bodySchema = z.object({
  label: z.string().min(1).max(200),
  sessionUrl: z.string().url(),
});

function detectPlatform(url: string): "LICITANET" | "BLL" | "COMPRASNET" | "COMPRAS_PUBLICAS" | "BEC_SP" | "LICITAR_DIGITAL" | "OUTRO" {
  const normalized = url.toLowerCase();
  if (normalized.includes("licitanet")) return "LICITANET";
  if (normalized.includes("bllcompras") || normalized.includes("bll.org.br")) return "BLL";
  if (normalized.includes("comprasnet") || normalized.includes("comprasgovernamentais") || normalized.includes("compras.gov")) return "COMPRASNET";
  if (normalized.includes("publicadigital") || normalized.includes("compraspublicas")) return "COMPRAS_PUBLICAS";
  if (normalized.includes("bec.sp.gov")) return "BEC_SP";
  if (normalized.includes("licitar.digital") || normalized.includes("licitardigital")) return "LICITAR_DIGITAL";
  return "OUTRO";
}

async function resolveUser(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const token = auth?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  return prisma.user.findUnique({
    where: { extensionApiToken: token },
    select: { id: true, organizationId: true },
  });
}

export async function GET(req: NextRequest) {
  try {
    const user = await resolveUser(req);
    if (!user) return NextResponse.json({ error: "Token inválido" }, { status: 401, headers: corsHeaders(req) });
    if (!user.organizationId) return NextResponse.json({ error: "Usuário sem organização" }, { status: 400, headers: corsHeaders(req) });

    const monitors = await prisma.bidMonitor.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        label: true,
        sessionUrl: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ ok: true, count: monitors.length, monitors }, { headers: corsHeaders(req) });
  } catch (err) {
    logger.error({ err }, "[extension-monitors] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500, headers: corsHeaders(req) });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await resolveUser(req);
    if (!user) return NextResponse.json({ error: "Token inválido" }, { status: 401, headers: corsHeaders(req) });
    if (!user.organizationId) return NextResponse.json({ error: "Usuário sem organização" }, { status: 400, headers: corsHeaders(req) });

    const body = bodySchema.parse(await req.json());
    const platform = detectPlatform(body.sessionUrl);
    const sessionId = extractSessionId(body.sessionUrl, platform) ?? undefined;

    const existing = await prisma.bidMonitor.findFirst({
      where: {
        organizationId: user.organizationId,
        sessionUrl: body.sessionUrl,
      },
      select: { id: true },
      orderBy: { createdAt: "desc" },
    });

    const monitor = existing
      ? await prisma.bidMonitor.update({
          where: { id: existing.id },
          data: {
            label: body.label,
            platform,
            sessionId,
            isActive: true,
          },
          select: { id: true },
        })
      : await prisma.bidMonitor.create({
          data: {
            organizationId: user.organizationId,
            label: body.label,
            platform,
            sessionUrl: body.sessionUrl,
            sessionId,
            isActive: true,
            intervalSeconds: 60,
          },
          select: { id: true },
        });

    return NextResponse.json({ ok: true, created: !existing, monitorId: monitor.id }, { headers: corsHeaders(req) });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.errors }, { status: 422, headers: corsHeaders(req) });
    }
    logger.error({ err }, "[extension-monitors] POST erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500, headers: corsHeaders(req) });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await resolveUser(req);
    if (!user) return NextResponse.json({ error: "Token inválido" }, { status: 401, headers: corsHeaders(req) });
    if (!user.organizationId) return NextResponse.json({ error: "Usuário sem organização" }, { status: 400, headers: corsHeaders(req) });

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Parâmetro 'id' obrigatório" }, { status: 400, headers: corsHeaders(req) });

    const monitor = await prisma.bidMonitor.findFirst({
      where: { id, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!monitor) return NextResponse.json({ error: "Monitor não encontrado" }, { status: 404, headers: corsHeaders(req) });

    await prisma.bidMonitor.delete({ where: { id } });
    return NextResponse.json({ ok: true }, { headers: corsHeaders(req) });
  } catch (err) {
    logger.error({ err }, "[extension-monitors] DELETE erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500, headers: corsHeaders(req) });
  }
}
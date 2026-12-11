import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { z, ZodError } from "zod";

const webhookLogSchema = z.object({
  id: z.string(),
}).passthrough();

async function requireSuperAdmin() {
  const user = await getCurrentUser();
  if (!user) return [null, NextResponse.json({ error: "Não autenticado" }, { status: 401 })] as const;
  if (!(user as any).isSuperAdmin) return [null, NextResponse.json({ error: "Acesso negado" }, { status: 403 })] as const;
  return [user, null] as const;
}

export async function GET(request: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = new URL(request.url);
  const page    = Math.max(1, parseInt(searchParams.get("page")  ?? "1", 10));
  const limit   = Math.min(100, parseInt(searchParams.get("limit") ?? "50", 10));
  const status  = searchParams.get("status");   // "processed" | "error" | "ignored"
  const type    = searchParams.get("type");      // filtro por eventType substring
  const orgId   = searchParams.get("orgId");

  const where: Record<string, any> = {};
  if (status) where.status   = status;
  if (orgId)  where.orgId    = orgId;
  if (type)   where.eventType = { contains: type, mode: "insensitive" };

  const [total, logs] = await Promise.all([
    prisma.mercadoPagoWebhookLog.count({ where }),
    prisma.mercadoPagoWebhookLog.findMany({
      where,
      orderBy: { receivedAt: "desc" },
      skip:    (page - 1) * limit,
      take:    limit,
      select: {
        id:            true,
        receivedAt:    true,
        mpEventId:      true,
        eventType:     true,
        status:        true,
        orgId:         true,
        errorMessage:  true,
        // payload omitido por padrão — pode ser grande
      },
    }),
  ]);

  return NextResponse.json({ total, page, limit, logs });
}

/** Retorna o payload completo de um evento específico */
export async function POST(request: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  let id: string;
  try {
    const parsed = webhookLogSchema.parse(await request.json());
    id = parsed.id;
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: "Dados inválidos", issues: e.errors }, { status: 400 });
    return NextResponse.json({ error: "Erro ao processar requisição" }, { status: 500 });
  }
  if (!id) return NextResponse.json({ error: "id obrigatório" }, { status: 400 });

  const log = await prisma.mercadoPagoWebhookLog.findUnique({ where: { id } });
  if (!log) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

  return NextResponse.json(log);
}

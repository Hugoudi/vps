import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

export const runtime = "nodejs";

const createSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  systemPrompt: z.string().min(1),
  userPromptTemplate: z.string().optional().default("{{TEXT}}"),
  isActive: z.boolean().optional(),
});

export async function GET() {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    const configs = await prisma.promptConfig.findMany({
      where: user.isSuperAdmin ? undefined : { organizationId: user.organizationId ?? null },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ configs });
  } catch (error) {
    console.error("list prompt configs error", error);
    return NextResponse.json({ error: "Falha ao listar configurações" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;

    const body = createSchema.parse(await req.json());
    const organizationId = user.isSuperAdmin ? null : user.organizationId ?? null;
    
    // Se isActive=true, desativa todos os outros
    if (body.isActive) {
      await prisma.promptConfig.updateMany({
        where: user.isSuperAdmin ? undefined : { organizationId },
        data: { isActive: false },
      });
    }

    const config = await prisma.promptConfig.create({ data: { ...body, organizationId } });
    return NextResponse.json({ config });
  } catch (error) {
    console.error("create prompt config error", error);
    return NextResponse.json({ error: "Falha ao criar configuração" }, { status: 500 });
  }
}

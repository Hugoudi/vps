import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { checkAuth, requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

const bodySchema = z.object({
  name: z.string(),
  brand: z.string().optional(),
  model: z.string().optional(),
  description: z.string().optional(),
  specifications: z.record(z.any()).optional(),
  certifications: z.record(z.any()).optional(),
});

export async function GET() {
  const [user, err] = await checkAuth();
  if (err) return err;
  const orgId = user.organizationId ?? null;
  const products = await prisma.productCatalog.findMany({
    where: orgId ? { organizationId: orgId } : undefined,
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ products });
}

export async function POST(req: Request) {
  try {
    const [user, permErr] = await requirePermission("canEditBids");
    if (permErr) return permErr;
    const body = bodySchema.parse(await req.json());
    const created = await prisma.productCatalog.create({
      data: { ...body, organizationId: user.organizationId ?? undefined },
    });
    return NextResponse.json({ product: created });
  } catch (error) {
    return NextResponse.json({ error: "Payload inválido" }, { status: 400 });
  }
}

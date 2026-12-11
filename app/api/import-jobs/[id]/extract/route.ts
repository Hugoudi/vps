import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { extractFromPath } from "@/lib/text-extraction";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canCreateBids");
    if (err) return err;
    const { id } = await params;
    const job = await prisma.importJob.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
      include: { fileAsset: true },
    });
    if (!job) return NextResponse.json({ error: "Job não encontrado" }, { status: 404 });
    if (!job.fileAsset.length) return NextResponse.json({ error: "Nenhum arquivo para extrair" }, { status: 400 });

    for (const asset of job.fileAsset) {
      if (asset.fileDeletedAt) {
        // Arquivo já foi removido pelo cron de limpeza — usa texto já extraído
        continue;
      }
      const result = await extractFromPath({ filePath: asset.path, mimeType: asset.mimeType, filename: asset.filename });
      await prisma.fileAsset.update({ where: { id: asset.id }, data: { textExtracted: result.text, extractionLog: { size: result.size } } });
    }

    await prisma.importJob.update({ where: { id }, data: { status: "EXTRACTED" } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("extract error", error);
    return NextResponse.json({ error: "Falha na extração" }, { status: 500 });
  }
}

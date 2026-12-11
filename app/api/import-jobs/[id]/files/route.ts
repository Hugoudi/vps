import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { saveUpload } from "@/lib/text-extraction";
import { requirePermission } from "@/lib/auth";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canCreateBids");
    if (err) return err;
    const { id } = await params;
    const job = await prisma.importJob.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
    });
    if (!job) return NextResponse.json({ error: "Job não encontrado" }, { status: 404 });

    const formData = await req.formData();
    const files = formData.getAll("file");
    if (!files.length) return NextResponse.json({ error: "Envie pelo menos um arquivo" }, { status: 400 });

    const saved: { id: string; filename: string }[] = [];
    for (const file of files) {
      if (!(file instanceof File)) continue;
      // TODO:SCALING — armazenamento local não é compatível com múltiplas instâncias.
      // Para Vercel/Railway/qualquer deploy horizontal, migrar para object storage:
      //   - Cloudflare R2 (recomendado, custo ~$0.015/GB): https://developers.cloudflare.com/r2
      //   - AWS S3: usar @aws-sdk/client-s3 + getSignedUrl para download
      //   - Supabase Storage: alternativa open-source
      // Passos:
      //   1. npm install @aws-sdk/client-s3   (ou @cloudflare/workers-types para R2)
      //   2. Substituir saveUpload() por upload direto para o bucket
      //   3. Salvar a URL pública/assinada em fileAsset.path em vez do caminho local
      //   4. Substituir leituras de fs.readFile(asset.path) por fetch(asset.path)
      const uploadDir = process.env.VERCEL ? path.join("/tmp", "uploads") : path.join(process.cwd(), "uploads");
      const stored = await saveUpload({ file, dir: uploadDir });
      const asset = await prisma.fileAsset.create({
        data: {
          importJobId: id,
          filename: stored.filename,
          path: stored.path,
          mimeType: stored.mimeType,
          size: stored.size,
          sha256: stored.sha256,
          textExtracted: stored.text || null,
        },
      });
      saved.push({ id: asset.id, filename: asset.filename });
    }

    await prisma.importJob.update({ where: { id }, data: { status: "UPLOADED" } });

    return NextResponse.json({ uploaded: saved });
  } catch (error) {
    console.error("upload error", error);
    return NextResponse.json({ error: "Falha no upload" }, { status: 500 });
  }
}

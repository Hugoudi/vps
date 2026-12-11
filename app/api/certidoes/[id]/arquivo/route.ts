import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { saveUpload } from "@/lib/text-extraction";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import path from "path";
import fs from "fs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── POST /api/certidoes/[id]/arquivo — faz upload de PDF para a certidão ─────
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canEditBids");
    if (err) return err;
    const { id } = await params;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const certidao = await prisma.certidao.findFirst({ where: { id, organizationId: orgId } });
    if (!certidao) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Envie um arquivo PDF" }, { status: 400 });
    }

    const uploadDir = path.join(process.cwd(), "uploads", "certidoes");
    const stored = await saveUpload({ file, dir: uploadDir });

    // Remove arquivo anterior, se existir
    if (certidao.arquivoPath) {
      try {
        fs.unlinkSync(certidao.arquivoPath);
      } catch {
        // ignora se já foi removido
      }
    }

    const updated = await prisma.certidao.update({
      where: { id },
      data: { arquivoPath: stored.path, arquivoNome: stored.filename },
    });

    return NextResponse.json({ arquivoPath: updated.arquivoPath, arquivoNome: updated.arquivoNome });
  } catch (err) {
    logger.error({ err }, "[certidoes/arquivo] POST erro");
    return NextResponse.json({ error: "Falha no upload" }, { status: 500 });
  }
}

// ── DELETE /api/certidoes/[id]/arquivo — remove o PDF da certidão ─────────────
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canEditBids");
    if (err) return err;
    const { id } = await params;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const certidao = await prisma.certidao.findFirst({ where: { id, organizationId: orgId } });
    if (!certidao) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });
    if (!certidao.arquivoPath) return NextResponse.json({ error: "Sem arquivo" }, { status: 404 });

    try {
      fs.unlinkSync(certidao.arquivoPath);
    } catch {
      // ignora se já foi removido do disco
    }

    await prisma.certidao.update({ where: { id }, data: { arquivoPath: null, arquivoNome: null } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "[certidoes/arquivo] DELETE erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

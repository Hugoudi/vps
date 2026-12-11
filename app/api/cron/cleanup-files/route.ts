import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import fs from "fs/promises";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";

/**
 * POST /api/cron/cleanup-files
 *
 * Remove arquivos PDF do disco após 30 dias da importação.
 * O texto extraído permanece no banco (FileAsset.textExtracted).
 *
 * Chamado via cron diário. Requer header Authorization: Bearer <CRON_SECRET>
 */
export async function POST(request: Request) { return GET(request); }
export async function GET(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);

  // Busca arquivos ainda não deletados criados há mais de 30 dias
  const assets = await prisma.fileAsset.findMany({
    where: {
      fileDeletedAt: null,
      createdAt: { lt: cutoff },
    },
    select: { id: true, path: true, filename: true },
  });

  let deleted = 0;
  const skipped = 0;
  let errors = 0;

  for (const asset of assets) {
    try {
      // Tenta deletar o arquivo físico (ignora se já não existe)
      await fs.unlink(asset.path).catch(() => undefined);

      // Marca como deletado no banco
      await prisma.fileAsset.update({
        where: { id: asset.id },
        data: { fileDeletedAt: new Date() },
      });

      deleted++;
    } catch (err) {
      console.error(`[cleanup-files] Erro ao deletar ${asset.filename}:`, err);
      errors++;
    }
  }

  console.log(`[cleanup-files] Concluído: ${deleted} deletados, ${skipped} ignorados, ${errors} erros`);

  return NextResponse.json({ ok: true, deleted, skipped, errors, total: assets.length });
}

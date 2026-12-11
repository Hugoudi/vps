import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";
import { emissorPara } from "@/lib/certidao-match";
import { emitir, extrairCamposCertidao, getInfosimplesToken } from "@/lib/certidao-renew";
import { extractFromBufferWithPages } from "@/lib/text-extraction";
import { logger } from "@/lib/logger";
import path from "path";
import fs from "fs";
import fsP from "fs/promises";

export const runtime = "nodejs";
export const maxDuration = 300;

const RENOVAR_EM_DIAS = 15;

// POST /api/cron/certidao-renew — renova automaticamente as certidões com
// emissor automático (TST) que estão a RENOVAR_EM_DIAS do vencimento.
export async function POST(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  try {
    const limite = new Date(Date.now() + RENOVAR_EM_DIAS * 24 * 60 * 60 * 1000);
    const vencendo = await prisma.certidao.findMany({
      where: { dataVencimento: { lte: limite }, status: { not: "VENCIDA" } },
      select: {
        id: true, tipo: true, orgaoEmissor: true, numero: true,
        dataEmissao: true, dataVencimento: true, arquivoPath: true,
        organizationId: true,
      },
      take: 50,
    });

    const cnpjPorOrg = new Map<string, string>();
    const resultados: any[] = [];

    for (const c of vencendo) {
      const emissor = emissorPara(c.tipo, c.orgaoEmissor);
      if (!emissor) continue;

      let cnpj = cnpjPorOrg.get(c.organizationId);
      if (!cnpj) {
        const company = await prisma.company.findFirst({
          where: { organizationId: c.organizationId, cnpj: { not: null } },
          select: { cnpj: true },
        });
        cnpj = company?.cnpj ?? "";
        cnpjPorOrg.set(c.organizationId, cnpj);
      }
      if (!cnpj) {
        resultados.push({ id: c.id, tipo: c.tipo, ok: false, reason: "sem CNPJ" });
        continue;
      }

      const orgToken = emissor === "federal" ? await getInfosimplesToken(c.organizationId) : null;
      const emitido = await emitir(emissor, cnpj, orgToken);
      if (!emitido.ok) {
        resultados.push({ id: c.id, tipo: c.tipo, ok: false, reason: emitido.reason });
        continue;
      }

      let campos = {
        dataEmissao: emitido.dataEmissao ?? null,
        dataVencimento: emitido.dataVencimento ?? null,
        numero: emitido.numero ?? null,
      };
      if (!campos.dataVencimento && emitido.pdf) {
        try {
          const { text } = await extractFromBufferWithPages({
            buffer: emitido.pdf,
            mimeType: "application/pdf",
            filename: "certidao.pdf",
            maxPages: 3,
          });
          if (text?.trim()) campos = await extrairCamposCertidao(text);
        } catch { /* fallback abaixo */ }
      }

      const hoje = new Date();
      let arquivoPath = c.arquivoPath;
      let arquivoNome: string | null = null;
      if (emitido.pdf) {
        const uploadDir = path.join(process.cwd(), "uploads", "certidoes");
        await fsP.mkdir(uploadDir, { recursive: true });
        const filename = `${Date.now()}-renovada-${emissor}.pdf`;
        const storedPath = path.join(uploadDir, filename);
        await fsP.writeFile(storedPath, emitido.pdf);
        if (arquivoPath && arquivoPath !== storedPath) {
          try { fs.unlinkSync(arquivoPath); } catch { /* ok */ }
        }
        arquivoPath = storedPath;
        arquivoNome = filename;
      }

      await prisma.certidao.update({
        where: { id: c.id },
        data: {
          numero: campos.numero ?? c.numero,
          dataEmissao: campos.dataEmissao ? new Date(campos.dataEmissao) : hoje,
          dataVencimento: campos.dataVencimento
            ? new Date(campos.dataVencimento)
            : new Date(hoje.getTime() + 180 * 864e5),
          arquivoPath,
          ...(arquivoNome ? { arquivoNome } : {}),
          status: "VALIDA",
        },
      });
      resultados.push({ id: c.id, tipo: c.tipo, ok: true, emissor, custo: emitido.custo ?? null });
    }

    return NextResponse.json({
      ok: true,
      verificadas: vencendo.length,
      renovadas: resultados.filter((r) => r.ok).length,
      resultados,
    });
  } catch (e) {
    logger.error({ err: e }, "[cron/certidao-renew] erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

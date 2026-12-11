import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { canUseCertidoes } from "@/lib/plan-gates";
import { emitir, extrairCamposCertidao, getInfosimplesToken } from "@/lib/certidao-renew";
import { emissorPara, EMISSOR_INFO } from "@/lib/certidao-match";
import { extractFromBufferWithPages } from "@/lib/text-extraction";
import { logger } from "@/lib/logger";
import path from "path";
import fs from "fs";
import fsP from "fs/promises";

export const runtime = "nodejs";
export const maxDuration = 120;

// POST /api/certidoes/[id]/renovar — emite uma nova certidão no órgão de
// origem (quando há emissor automático), anexa o PDF e atualiza as datas.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canEditBids");
    if (err) return err;
    const { id } = await params;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true } });
    if (org && !canUseCertidoes(org.plan as any)) {
      return NextResponse.json({ error: "Renovação disponível a partir do plano Licitante." }, { status: 403 });
    }

    const certidao = await prisma.certidao.findFirst({ where: { id, organizationId: orgId } });
    if (!certidao) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    const emissor = emissorPara(certidao.tipo, certidao.orgaoEmissor);
    if (!emissor) {
      return NextResponse.json(
        { error: "Esse órgão não tem emissão automática — renove no portal e anexe o novo PDF.", manual: true },
        { status: 422 }
      );
    }

    const company = await prisma.company.findFirst({
      where: { organizationId: orgId, cnpj: { not: null } },
      select: { cnpj: true, name: true },
      orderBy: { createdAt: "asc" },
    });
    if (!company?.cnpj) {
      return NextResponse.json({ error: "Nenhuma empresa com CNPJ cadastrada na organização." }, { status: 400 });
    }

    const orgToken = emissor === "federal" ? await getInfosimplesToken(orgId) : null;
    const emitido = await emitir(emissor, company.cnpj, orgToken);
    if (!emitido.ok) {
      return NextResponse.json({ error: `Emissão falhou: ${emitido.reason}` }, { status: 502 });
    }

    // Campos vêm prontos quando o emissor os devolve (Infosimples); senão
    // extrai do PDF via IA — fallback final: emissão=hoje, validade=+180d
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
      } catch {
        // segue com fallback
      }
    }

    const hoje = new Date();
    const emissao = campos.dataEmissao ? new Date(campos.dataEmissao) : hoje;
    const vencimento = campos.dataVencimento
      ? new Date(campos.dataVencimento)
      : new Date(hoje.getTime() + 180 * 24 * 60 * 60 * 1000);

    // Guarda o PDF emitido no lugar do anterior (quando o emissor envia um)
    let arquivoPath = certidao.arquivoPath;
    let arquivoNome = certidao.arquivoNome;
    if (emitido.pdf) {
      const uploadDir = path.join(process.cwd(), "uploads", "certidoes");
      await fsP.mkdir(uploadDir, { recursive: true });
      const filename = `${Date.now()}-renovada-${emissor}.pdf`;
      const storedPath = path.join(uploadDir, filename);
      await fsP.writeFile(storedPath, emitido.pdf);
      if (arquivoPath && arquivoPath !== storedPath) {
        try { fs.unlinkSync(arquivoPath); } catch { /* já removido */ }
      }
      arquivoPath = storedPath;
      arquivoNome = filename;
    }

    const updated = await prisma.certidao.update({
      where: { id },
      data: {
        numero: campos.numero ?? certidao.numero,
        dataEmissao: emissao,
        dataVencimento: vencimento,
        arquivoPath,
        arquivoNome,
        status: "VALIDA",
      },
    });

    return NextResponse.json({
      ok: true,
      certidao: updated,
      emissor,
      empresa: company.name,
      fonte: EMISSOR_INFO[emissor].nome,
      pago: EMISSOR_INFO[emissor].pago,
      custo: emitido.custo ?? null,
      receiptUrl: emitido.receiptUrl ?? null,
    });
  } catch (e) {
    logger.error({ err: e }, "[certidoes/renovar] erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import OpenAI from "openai";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { canUseCertidoes } from "@/lib/plan-gates";
import { extractFromBufferWithPages } from "@/lib/text-extraction";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const iso = (v: unknown) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;

// POST /api/certidoes/extrair — recebe o PDF da certidão, lê o texto e a IA
// devolve os campos do cadastro preenchidos (tipo, emissor, número, datas).
export async function POST(request: Request) {
  try {
    const [user, err] = await requirePermission("canCreateBids");
    if (err) return err;
    if (!user?.organizationId) {
      return NextResponse.json({ error: "Sem organização" }, { status: 400 });
    }
    const org = await prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { plan: true },
    });
    if (org && !canUseCertidoes(org.plan as any)) {
      return NextResponse.json({ error: "Gestão de certidões disponível a partir do plano Licitante." }, { status: 403 });
    }

    const form = await request.formData();
    const file = form.get("file") as File | null;
    if (!file || file.size === 0) {
      return NextResponse.json({ error: "Arquivo não enviado" }, { status: 400 });
    }
    if (!file.type.includes("pdf") && !file.name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json({ error: "Envie um PDF" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { text } = await extractFromBufferWithPages({
      buffer,
      mimeType: file.type,
      filename: file.name,
      maxPages: 3,
    });
    if (!text?.trim()) {
      return NextResponse.json(
        { error: "Não consegui ler texto nesse PDF — pode ser escaneado; cadastre manualmente e anexe o arquivo." },
        { status: 422 }
      );
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const r = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'Você extrai dados de certidões brasileiras (CND federal, FGTS, trabalhista, estadual, municipal, falência, TCU). Responda SOMENTE JSON: {"tipo": string, "orgaoEmissor": string, "numero": string|null, "dataEmissao": "YYYY-MM-DD"|null, "dataVencimento": "YYYY-MM-DD"|null}. ' +
            'tipo = nome oficial do documento (ex: "Certidão Negativa de Débitos Federais", "Certificado de Regularidade do FGTS"). ' +
            "orgaoEmissor = quem emitiu (Receita Federal/PGFN, Caixa, TST, SEFAZ-<UF>, Prefeitura de <cidade>, Tribunal de Justiça). " +
            "numero = número da certidão, protocolo ou código de controle/autenticidade, se constar. " +
            'Datas em ISO; se só houver "válida até", use como dataVencimento. Null quando não constar no documento — nunca invente.',
        },
        { role: "user", content: text.slice(0, 12000) },
      ],
    });

    let parsed: any = {};
    try {
      parsed = JSON.parse(r.choices[0]?.message?.content || "{}");
    } catch {
      parsed = {};
    }

    return NextResponse.json({
      tipo: typeof parsed.tipo === "string" ? parsed.tipo : "",
      orgaoEmissor: typeof parsed.orgaoEmissor === "string" ? parsed.orgaoEmissor : "",
      numero: typeof parsed.numero === "string" ? parsed.numero : null,
      dataEmissao: iso(parsed.dataEmissao),
      dataVencimento: iso(parsed.dataVencimento),
    });
  } catch (e) {
    logger.error({ err: e }, "[certidoes/extrair] erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

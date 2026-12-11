import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getOrgaoSaude } from "@/lib/orgao-saude";

export const runtime = "nodejs";

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

export async function GET(request: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const cnpjRaw = request.nextUrl.searchParams.get("cnpj") ?? "";
  const cnpj = cnpjRaw.replace(/\D/g, "").trim();

  if (!cnpj || cnpj.length < 11) {
    return NextResponse.json(
      { error: "CNPJ inválido. Forneça o parâmetro ?cnpj=00000000000000" },
      { status: 400 }
    );
  }

  // Verifica cache no banco
  const cached = await prisma.orgaoSaude.findFirst({
    where: {
      cnpj,
      dataCalculo: { gte: new Date(Date.now() - CACHE_TTL_MS) },
    },
    orderBy: { dataCalculo: "desc" },
  });

  if (cached) {
    return NextResponse.json({ ...cached, cached: true });
  }

  // Consulta APIs externas
  const result = await getOrgaoSaude(cnpj);

  // Persiste no banco para reutilização
  try {
    await prisma.orgaoSaude.create({
      data: {
        cnpj: result.cnpj,
        nomeOrgao: result.nomeOrgao,
        risco: result.risco,
        cnpjStatus: result.cnpjStatus,
        porte: result.porte,
        naturezaJuridica: result.naturezaJuridica,
        dataAbertura: result.dataAbertura ?? null,
        siconfi: result.siconfi as object,
        capag: result.capag ? (result.capag as object) : undefined,
        indicadores: result.indicadores as object,
        avisos: result.avisos,
        fonteDados: result.fonteDados,
        dataCalculo: new Date(result.dataCalculo),
      },
    });
  } catch {
    // Falha ao salvar cache não impede retornar resultado ao cliente
  }
  return NextResponse.json({ ...result, cached: false });
}

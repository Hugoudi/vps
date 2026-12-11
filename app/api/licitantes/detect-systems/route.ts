import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { detectVendorSystem } from "@/lib/detect-vendor-system";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

const detectSystemsSchema = z.object({
  cnpjs: z.array(z.string()),
}).passthrough();

/**
 * POST /api/licitantes/detect-systems
 * 
 * Analisa CNPJs de fornecedores e detecta quais sistemas de gestão eles provavelmente usam.
 * Útil para inteligência competitiva.
 */
export async function POST(request: NextRequest) {
  const [, err] = await requirePermission("canAccessConfig");
  if (err) return err;

  try {
    const body = detectSystemsSchema.parse(await request.json());
    const { cnpjs } = body as { cnpjs: string[] };

    if (!cnpjs || !Array.isArray(cnpjs) || cnpjs.length === 0) {
      return NextResponse.json(
        { error: "CNPJs array is required" },
        { status: 400 }
      );
    }

    // Limita a 10 CNPJs por request para não sobrecarregar
    const limitedCnpjs = cnpjs.slice(0, 10);

    // Busca dados dos fornecedores no cache PNCP
    const fornecedores = await prisma.pncpContratoCache.findMany({
      where: {
        cnpjFornecedor: { in: limitedCnpjs },
      },
      select: {
        cnpjFornecedor: true,
        nomeFornecedor: true,
        numeroControlePNCP: true,
        // Tentar extrair de campos que podem ter metadados
        payload: true,
        pdfTipoDocumento: true,
      },
      take: 100,
    });

    // Agrupa por CNPJ
    const fornecedorMap = new Map();
    for (const f of fornecedores) {
      if (!fornecedorMap.has(f.cnpjFornecedor)) {
        fornecedorMap.set(f.cnpjFornecedor, {
          cnpj: f.cnpjFornecedor,
          nome: f.nomeFornecedor,
          contratos: [],
        });
      }
      fornecedorMap.get(f.cnpjFornecedor).contratos.push(f);
    }

    // Analisa cada fornecedor
    const results: any[] = [];
    for (const [cnpj, data] of fornecedorMap) {
      const totalContratos = data.contratos.length;
      
      // Tenta extrair texto de payloads para análise
      let documentText = "";
      for (const c of data.contratos) {
        if (c.payload) {
          const payloadStr = JSON.stringify(c.payload);
          documentText += payloadStr + " ";
        }
      }

      // Detecta sistema
      const system = detectVendorSystem({
        documentText: documentText || undefined,
        totalContratos,
        contratosPorAno: Math.min(totalContratos, 20), // estimativa conservadora
        orgaosDiferentes: 1,
      });

      results.push({
        cnpj: data.cnpj,
        nome: data.nome,
        totalContratos,
        sistemaDetectado: system || {
          name: "Não detectado",
          confidence: "low",
          indicators: ["Sem dados suficientes"],
        },
      });
    }

    // Estatísticas agregadas
    const sistemasCount = new Map();
    for (const r of results) {
      const sysName = r.sistemaDetectado.name;
      sistemasCount.set(sysName, (sistemasCount.get(sysName) || 0) + 1);
    }

    return NextResponse.json({
      analyzed: results.length,
      sistemasPopulares: Array.from(sistemasCount.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5),
      fornecedores: results,
    });

  } catch (error) {
    console.error("[detect-systems] Error:", error);
    return NextResponse.json(
      { error: "Failed to analyze systems" },
      { status: 500 }
    );
  }
}

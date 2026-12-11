/**
 * GET /api/pca/historico?cnpj=12345678000195&nicho=TI&limit=20
 *
 * Histórico de contratos homologados de um órgão, filtrado por nicho/termo.
 * Fonte: PncpContratoCache (contratos já homologados no PNCP)
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

function normalizeStr(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function matchWordBoundary(texto: string, termo: string): boolean {
  const t = normalizeStr(texto);
  const m = normalizeStr(termo);
  if (!m) return false;
  const escaped = m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(t);
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const cnpj = req.nextUrl.searchParams.get("cnpj")?.trim() ?? "";
  const nicho = req.nextUrl.searchParams.get("nicho")?.trim() ?? "";
  const limit = Math.min(50, Math.max(1, parseInt(req.nextUrl.searchParams.get("limit") ?? "20", 10)));

  if (!cnpj) {
    return NextResponse.json({ error: "CNPJ do órgão é obrigatório" }, { status: 400 });
  }

  try {
    // Busca todos os contratos do órgão (últimos 2 anos)
    const since = new Date(Date.now() - 730 * 24 * 60 * 60 * 1000);

    const rows = await prisma.pncpContratoCache.findMany({
      where: {
        cnpjOrgao: cnpj,
        dataPublicacao: { gte: since },
        objeto: { not: null },
      },
      orderBy: { dataPublicacao: "desc" },
      take: limit * 3, // pega mais para filtrar depois
      select: {
        id: true,
        numeroControlePNCP: true,
        objeto: true,
        valorGlobal: true,
        dataPublicacao: true,
        nomeFornecedor: true,
        cnpjFornecedor: true,
        urlContrato: true,
        tipoContratoNome: true,
        segmento: true,
      },
    });

    // Se tem nicho, filtra por palavras-chave do nicho
    let filtered = rows;
    if (nicho && nicho !== "Outros") {
      const NICHO_KEYWORDS: Record<string, string[]> = {
        "TI": ["computador", "notebook", "impressora", "software", "switch", "licenca", "hardware", "datacenter", "data center", "servidor de dados", "servidor web"],
        "Saude": ["hospital", "medic", "ambulator", "insumo hospitalar", "laborator", "odontolog", "enferm", "vacina", "farmaceutico", "diagnostico"],
        "Mobiliario": ["cadeira", "mesa", "armario", "estante", "mobiliario", "gaveteiro"],
        "Limpeza": ["limpeza", "detergente", "sabao", "desinfetante", "higiene", "coleta de residuo"],
        "Alimentos": ["alimento", "merenda", "genero alimenticio", "arroz", "feijao", "carne", "leite"],
        "Construcao": ["cimento", "tijolo", "obra", "construcao", "manutencao predial", "pavimentacao"],
        "Veiculos": ["veiculo", "automovel", "onibus", "caminhao", "combustivel", "frota"],
        "Papelaria": ["papel", "caneta", "caderno", "toner", "cartucho"],
        "Servicos": ["consultoria", "terceirizacao", "locacao de", "suporte tecnico"],
        "Uniforme": ["uniforme", "vestuario", "calcado", "botina", "epi", "equipamento de protecao"],
      };

      const kws = NICHO_KEYWORDS[nicho] ?? [nicho.toLowerCase()];
      filtered = rows.filter((r) => {
        const obj = r.objeto ?? "";
        return kws.some((kw) => matchWordBoundary(obj, kw));
      });
    }

    const contratos = filtered.slice(0, limit).map((r) => ({
      id: r.id,
      numeroControle: r.numeroControlePNCP,
      objeto: r.objeto ?? "Sem descrição",
      valor: r.valorGlobal ?? 0,
      data: r.dataPublicacao ? r.dataPublicacao.toISOString().slice(0, 10) : null,
      fornecedor: r.nomeFornecedor ?? "Não identificado",
      cnpjFornecedor: r.cnpjFornecedor,
      url: r.urlContrato,
      tipo: r.tipoContratoNome,
      segmento: r.segmento,
    }));

    return NextResponse.json({
      orgaoCnpj: cnpj,
      nicho: nicho || null,
      total: contratos.length,
      contratos,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Erro ao buscar histórico";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

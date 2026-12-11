import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

/**
 * POST /api/licitantes/importar-uf
 * Importa em massa fornecedores do PncpContractDetail para LicitanteProspecto.
 * Parâmetros: uf, cnae?, minContratos?, minValor?, limite?, preview?
 */
export async function POST(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const body = await req.json().catch(() => ({}));
  const uf          = (body.uf ?? "").toUpperCase().trim();
  const cnae        = (body.cnae ?? "").trim();         // prefixo CNAE opcional
  const minContratos = Number(body.minContratos ?? 1);
  const minValor     = Number(body.minValor ?? 0);
  const limite       = Math.min(Number(body.limite ?? 500), 2000);
  const preview      = body.preview === true;           // só conta, não insere

  if (!uf || uf.length !== 2) {
    return NextResponse.json({ error: "UF inválida" }, { status: 400 });
  }

  // 1. Agrupa fornecedores por CNPJ na UF selecionada
  const grupos = await prisma.pncpContractDetail.groupBy({
    by: ["cnpjFornecedor", "nomeFornecedor", "uf"],
    where: {
      uf,
      cnpjFornecedor: { not: null },
      nomeFornecedor: { not: null },
      ...(cnae ? { cnaeContratado: { startsWith: cnae } } : {}),
    },
    _count:  { _all: true },
    _sum:    { valor: true },
    _max:    { dataAssinatura: true },
    orderBy: { _count: { cnpjFornecedor: "desc" } },
    take:    limite * 3, // busca mais para filtrar por minContratos
  });

  // Filtra por mínimo de contratos e valor
  const filtrados = grupos.filter(
    (g) =>
      g._count._all >= minContratos &&
      (g._sum.valor ?? 0) >= minValor &&
      g.cnpjFornecedor &&
      g.nomeFornecedor,
  ).slice(0, limite);

  if (preview) {
    return NextResponse.json({
      total: filtrados.length,
      amostra: filtrados.slice(0, 10).map((g) => ({
        cnpj: g.cnpjFornecedor,
        nome: g.nomeFornecedor,
        contratos: g._count._all,
        valorTotal: g._sum.valor ?? 0,
      })),
    });
  }

  // 2. Obtém o organizationId — aceita do body ou pega do usuário logado
  const currentUser = await getCurrentUser();
  const organizationId: string = body.organizationId ?? currentUser?.organizationId ?? "";
  if (!organizationId) {
    return NextResponse.json({ error: "organizationId obrigatório" }, { status: 400 });
  }

  // 3. Bulk insert — skipDuplicates ignora CNPJs já na lista
  const dados = filtrados.map((g) => ({
    cnpj:           g.cnpjFornecedor!.replace(/\D/g, ""),
    nome:           g.nomeFornecedor ?? null,
    uf:             g.uf ?? uf,
    totalContratos: g._count._all,
    valorTotal:     g._sum.valor ?? 0,
    ultimoContrato: g._max.dataAssinatura ?? null,
    ufsAtuacao:     [uf],
    source:         "pncp-uf",
    organizationId,
  }));

  const result = await prisma.licitanteProspecto.createMany({
    data: dados,
    skipDuplicates: true,
  });

  return NextResponse.json({
    importados: result.count,
    total: filtrados.length,
    duplicatas: filtrados.length - result.count,
  });
}

/**
 * GET /api/licitantes/importar-uf?uf=RO
 * Preview rápido — retorna contagem sem inserir.
 */
export async function GET(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const uf          = (req.nextUrl.searchParams.get("uf") ?? "").toUpperCase();
  const minContratos = Number(req.nextUrl.searchParams.get("min") ?? 1);

  if (!uf || uf.length !== 2) {
    return NextResponse.json({ error: "UF inválida" }, { status: 400 });
  }

  const grupos = await prisma.pncpContractDetail.groupBy({
    by: ["cnpjFornecedor"],
    where: { uf, cnpjFornecedor: { not: null } },
    _count: { _all: true },
    having: { cnpjFornecedor: { _count: { gte: minContratos } } },
  });

  return NextResponse.json({ uf, total: grupos.length, minContratos });
}

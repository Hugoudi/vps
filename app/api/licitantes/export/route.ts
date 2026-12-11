/**
 * GET /api/licitantes/export?uf=&status=&q=
 * Exporta prospectos como CSV para uso em ferramentas de email marketing.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

function escapeCsv(v: string | null | undefined): string {
  if (v == null) return "";
  const s = String(v);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  if (!user.organizationId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

  const p      = req.nextUrl.searchParams;
  const q      = (p.get("q") ?? "").trim();
  const uf     = (p.get("uf") ?? "").trim().toUpperCase();
  const status = p.get("status") ?? undefined;

  const where: any = {
    organizationId: user.organizationId,
    isActive: true,
    ...(q ? { OR: [
      { nome: { contains: q, mode: "insensitive" } },
      { cnpj: { contains: q.replace(/\D/g, "") } },
    ]} : {}),
    ...(uf ? { uf } : {}),
    ...(status ? { status } : {}),
  };

  const prospectos = await prisma.licitanteProspecto.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 10_000,
  });

  const headers = [
    "CNPJ","Nome","Nome Fantasia","Email","Telefone","UF","Município",
    "CNAE","Atividade","Porte","Capital Social","Simples Nacional",
    "Total Contratos PNCP","Valor Total PNCP","Último Contrato",
    "Estados de Atuação","Status","Responsável","Tags","Notas","Cadastrado em",
  ];

  const rows = prospectos.map((p) => [
    p.cnpj.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5"),
    escapeCsv(p.nome),
    escapeCsv(p.nomeFantasia),
    escapeCsv(p.email),
    escapeCsv(p.telefone),
    escapeCsv(p.uf),
    escapeCsv(p.municipio),
    escapeCsv(p.cnae),
    escapeCsv(p.cnaeDescricao),
    escapeCsv(p.porte),
    p.capitalSocial?.toLocaleString("pt-BR") ?? "",
    p.simplesNacional == null ? "" : p.simplesNacional ? "Sim" : "Não",
    p.totalContratos ?? "",
    p.valorTotal?.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) ?? "",
    p.ultimoContrato ?? "",
    p.ufsAtuacao.join("; "),
    p.status,
    escapeCsv(p.responsavel),
    escapeCsv(p.tags.join("; ")),
    escapeCsv(p.notes),
    p.createdAt.toLocaleDateString("pt-BR"),
  ].join(","));

  const csv = [headers.join(","), ...rows].join("\n");
  const filename = `licitantes-${new Date().toISOString().slice(0, 10)}.csv`;

  return new Response("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

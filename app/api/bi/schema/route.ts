import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";

export async function GET() {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const schema = {
    tables: [
      {
        name: "commitments",
        displayName: "Empenhos",
        columns: [
          { name: "numero", type: "string" },
          { name: "data", type: "date" },
          { name: "status", type: "string" },
          { name: "obs", type: "string" },
          { name: "departamento", type: "string" },
          { name: "secretaria", type: "string" },
          { name: "orgao", type: "string" },
          { name: "numeroProcesso", type: "string" },
          { name: "itemDescricao", type: "string" },
          { name: "itemUnidade", type: "string" },
          { name: "marca", type: "string" },
          { name: "modelo", type: "string" },
          { name: "quantity", type: "number" },
          { name: "valorTotal", type: "number" },
          { name: "valorUnitario", type: "number" },
        ],
      },
      {
        name: "atas",
        displayName: "Atas",
        columns: [
          { name: "empresa", type: "string" },
          { name: "numeroAta", type: "string" },
          { name: "secretariaDepartamento", type: "string" },
          { name: "orgao", type: "string" },
          { name: "processo", type: "string" },
          { name: "status", type: "string" },
          { name: "alerta", type: "string" },
          { name: "dataRegistro", type: "date" },
          { name: "dataInicio", type: "date" },
          { name: "dataFim", type: "date" },
          { name: "itens", type: "number" },
          { name: "valorTotal", type: "number" },
          { name: "emAberto", type: "number" },
          { name: "numero", type: "string" },
          { name: "secretaria", type: "string" },
          { name: "departamento", type: "string" },
          { name: "createdAt", type: "date" },
          { name: "observacao", type: "string" },
        ],
      },
      {
        name: "ata_items_open",
        displayName: "Itens de atas abertos",
        columns: [
          { name: "ataNumero", type: "string" },
          { name: "ataStatus", type: "string" },
          { name: "secretaria", type: "string" },
          { name: "orgao", type: "string" },
          { name: "dataInicio", type: "date" },
          { name: "dataFim", type: "date" },
          { name: "itemDescricao", type: "string" },
          { name: "itemUnidade", type: "string" },
          { name: "marca", type: "string" },
          { name: "modelo", type: "string" },
          { name: "quantidadeEntregue", type: "number" },
          { name: "saldoQuantidade", type: "number" },
          { name: "valorUnitario", type: "number" },
          { name: "valorTotalContratado", type: "number" },
          { name: "valorTotalEmpenhado", type: "number" },
        ],
      },
      {
        name: "commitment_items_open",
        displayName: "Itens de empenhos em aberto",
        columns: [
          { name: "empenhosId", type: "string" },
          { name: "empenhosNumero", type: "string" },
          { name: "empenhosData", type: "date" },
          { name: "ataNumero", type: "string" },
          { name: "secretaria", type: "string" },
          { name: "orgao", type: "string" },
          { name: "itemDescricao", type: "string" },
          { name: "itemUnidade", type: "string" },
          { name: "marca", type: "string" },
          { name: "modelo", type: "string" },
          { name: "quantidadeEmpenhada", type: "number" },
          { name: "quantidadeEntregue", type: "number" },
          { name: "saldoQuantidade", type: "number" },
          { name: "valorUnitario", type: "number" },
          { name: "valorTotalEmpenho", type: "number" },
          { name: "valorTotalEntregue", type: "number" },
        ],
      },
      {
        name: "proposals",
        displayName: "Propostas",
        columns: [
          { name: "status", type: "string" },
          { name: "orgao", type: "string" },
          { name: "createdAt", type: "date" },
          { name: "updatedAt", type: "date" },
          { name: "valorTotal", type: "number" },
        ],
      },
      {
        name: "licitacoes",
        displayName: "Licitações",
        columns: [
          { name: "numeroProcesso", type: "string" },
          { name: "numeroEdital", type: "string" },
          { name: "ano", type: "number" },
          { name: "orgao", type: "string" },
          { name: "createdAt", type: "date" },
          { name: "updatedAt", type: "date" },
        ],
      },
      {
        name: "companies",
        displayName: "Empresas",
        columns: [
          { name: "name", type: "string" },
          { name: "cnpj", type: "string" },
          { name: "cidade", type: "string" },
          { name: "isActive", type: "string" },
          { name: "createdAt", type: "date" },
          { name: "updatedAt", type: "date" },
        ],
      },
    ],
  };

  return NextResponse.json(schema);
}

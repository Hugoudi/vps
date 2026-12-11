import { NextResponse } from "next/server";
import * as XLSX from "xlsx";

export const runtime = "nodejs";

export async function GET() {
  try {
    // Criar template Excel com as colunas esperadas
    const template = [
      {
        "LOTE": "1",
        "CÓDIGO DO ITEM": "123456",
        "DESCRIÇÃO DO ITEM": "Exemplo de item - substitua com seus dados",
        "QUANTIDADE DO ITEM": "10",
        "VALOR ORÇADO": "1000.00",
        "VALOR UNITÁRIO": "100.00",
        "MARCA": "",
        "MODELO": "",
        "VLR. UNIT. MÍNIMO LANCE AUTO.": "",
        "VALOR INTERVALO MÍNIMO": "",
      },
      {
        "LOTE": "2",
        "CÓDIGO DO ITEM": "789012",
        "DESCRIÇÃO DO ITEM": "Outro exemplo de item",
        "QUANTIDADE DO ITEM": "5",
        "VALOR ORÇADO": "500.00",
        "VALOR UNITÁRIO": "100.00",
        "MARCA": "",
        "MODELO": "",
        "VLR. UNIT. MÍNIMO LANCE AUTO.": "",
        "VALOR INTERVALO MÍNIMO": "",
      },
    ];

    // Criar workbook e worksheet
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(template);

    // Ajustar largura das colunas
    ws["!cols"] = [
      { wch: 10 }, // LOTE
      { wch: 18 }, // CÓDIGO DO ITEM
      { wch: 50 }, // DESCRIÇÃO DO ITEM
      { wch: 18 }, // QUANTIDADE DO ITEM
      { wch: 15 }, // VALOR ORÇADO
      { wch: 15 }, // VALOR UNITÁRIO
      { wch: 15 }, // MARCA
      { wch: 15 }, // MODELO
      { wch: 25 }, // VLR. UNIT. MÍNIMO LANCE AUTO.
      { wch: 20 }, // VALOR INTERVALO MÍNIMO
    ];

    XLSX.utils.book_append_sheet(wb, ws, "Itens");

    // Gerar buffer do arquivo Excel
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    // Retornar como download
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": "attachment; filename=template-itens-proposta.xlsx",
      },
    });
  } catch (error) {
    console.error("Erro ao gerar template:", error);
    return NextResponse.json(
      { error: "Erro ao gerar template Excel" },
      { status: 500 }
    );
  }
}

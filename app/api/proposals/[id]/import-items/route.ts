import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import * as XLSX from "xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, err] = await requirePermission("canEditProposals");
    if (err) return err;

    const { id } = await params;
    
    // Verificar se a proposta existe
    const proposal = await prisma.proposal.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, bid: { organizationId: user.organizationId ?? null } },
      include: { bid: true },
    });

    if (!proposal) {
      return NextResponse.json(
        { error: "Proposta não encontrada" },
        { status: 404 }
      );
    }

    // Ler arquivo Excel do form-data
    const formData = await req.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return NextResponse.json(
        { error: "Nenhum arquivo enviado" },
        { status: 400 }
      );
    }

    // Ler buffer do arquivo
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "buffer" });
    
    // Pegar primeira planilha
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    
    // Converter para JSON - forçar leitura como texto
    const data = XLSX.utils.sheet_to_json(worksheet, { raw: true, defval: "" });

    console.log(`\n\n📊 EXCEL IMPORTADO: ${data.length} linhas`);
    
    // Log TODOS os cabeçalhos
    if (data.length > 0) {
      const headers = Object.keys(data[0] || {});
      console.log(`\n🔍 TOTAL DE COLUNAS: ${headers.length}`);
      console.log(`\n📋 CABEÇALHOS:`, headers);
      console.log(`\n🔎 PRIMEIRA LINHA COMPLETA:`, JSON.stringify(data[0], null, 2));
    }

    // Função auxiliar para converter valores numéricos (formato brasileiro)
    const parseNumber = (value: any): number | null => {
      // Permite zero; só trata null/undefined/vazio
      if (value === undefined || value === null || value === "") return null;
      
      // Se já for número, retorna direto
      if (typeof value === 'number') {
        console.log(`parseNumber: Já é número:`, value);
        return value;
      }
      
      // Converte para string e limpa espaços
      let str = String(value).trim();
      console.log(`parseNumber: String recebida:`, str);
      
      // Se tiver vírgula, assume formato brasileiro (ex: 1.234,56 ou 64,00)
      if (str.includes(',')) {
        // Remove pontos (separador de milhares) e substitui vírgula por ponto
        str = str.replace(/\./g, '').replace(',', '.');
      }
      // Se não tiver vírgula mas tiver ponto, já está no formato correto
      
      const num = parseFloat(str);
      console.log(`parseNumber: Resultado:`, num);
      return isNaN(num) ? null : num;
    };
    
    // Função auxiliar para converter quantidade (inteiro)
    const parseQuantidade = (value: any): number | null => {
      if (value === undefined || value === null || value === "") return null;
      
      // Se já for número, arredonda
      if (typeof value === 'number') return Math.round(value);
      
      // Converte para string e limpa espaços
      let str = String(value).trim();
      
      // Se tiver vírgula, assume formato brasileiro
      if (str.includes(',')) {
        str = str.replace(/\./g, '').replace(',', '.');
      }
      
      const num = parseFloat(str);
      return isNaN(num) ? null : Math.round(num);
    };

    const pickField = (row: any, keys: string[]): any => {
      for (const key of keys) {
        const value = row[key];
        if (value !== undefined && value !== null && value !== "") return value;
      }
      return null;
    };

    // Mapear colunas do Excel para campos do ProposalItem
    // Espera-se colunas: LOTE/ITEM, CÓDIGO, DESCRIÇÃO, QUANTIDADE, etc.
    const items = data.map((row: any, index: number) => {
      // Extrair valor unitário/preço de referência
      const valorUnitario = parseNumber(row["VALOR UNITÁRIO"]);
      const valorCotacao = parseNumber(
        pickField(row, [
          "VALOR",
          "VALOR COTAÇÃO",
          "VALOR COTACAO",
          "VALOR COTADO",
          "COTAÇÃO",
          "COTACAO",
        ])
      );
      const refPrice = valorCotacao || valorUnitario; // Usar cotação ou unitário como referencePrice
      
      // Criar BidItem primeiro
      const bidItem = {
        bidId: proposal.bidId,
        description: row["DESCRIÇÃO DO ITEM"] || `Item ${index + 1}`,
        quantity: parseQuantidade(row["QUANTIDADE DO ITEM"]) || 1,
        unit: "UN",
        referencePrice: refPrice, // Adicionar preço de referência
      };

      // Dados do ProposalItem
      const vlrUnitMinimoLanceAuto = parseNumber(row["VLR. UNIT. MÍNIMO LANCE AUTO."]);
      
      return {
        loteItem: row["LOTE"] ? String(row["LOTE"]) : `${index + 1}`,
        codigoItem: row["CÓDIGO DO ITEM"] ? String(row["CÓDIGO DO ITEM"]) : null,
        descricaoItem: bidItem.description,
        quantidadeItem: parseQuantidade(row["QUANTIDADE DO ITEM"]),
        valorOrcado: parseNumber(row["VALOR ORÇADO"]),
        valorUnitario: valorUnitario,
        marca: row["MARCA"] || null,
        modelo: row["MODELO"] || null,
        vlrUnitMinimo: vlrUnitMinimoLanceAuto,
        lanceAuto: vlrUnitMinimoLanceAuto,
        valorIntervaloMinimo: parseNumber(row["VALOR INTERVALO MÍNIMO"]),
        valorTotal: parseNumber(row["VALOR TOTAL"]),
        valorCotacao: valorCotacao,
        link:
          pickField(row, [
            "LINK",
            "URL",
            "LINK PRODUTO",
            "LINK DO PRODUTO",
            "LINK ITEM",
          ])?.toString().trim() || null,
        bidItem,
      };
    });

    console.log(`📦 Processando ${items.length} itens do Excel`);

    // Criar BidItems e ProposalItems em uma transação
    const createdItems = await prisma.$transaction(async (tx) => {
      const results: any[] = [];
      
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        
        // Log de progresso a cada 10 itens
        if ((i + 1) % 10 === 0) {
          console.log(`⏳ Processando item ${i + 1}/${items.length}...`);
        }
        
        // Criar BidItem
        const bidItem = await tx.bidItem.create({
          data: item.bidItem,
        });

        // Criar ProposalItem
        const proposalItem = await tx.proposalItem.create({
          data: {
            proposalId: id,
            bidItemId: bidItem.id,
            loteItem: item.loteItem,
            codigoItem: item.codigoItem,
            descricaoItem: item.descricaoItem,
            quantidadeItem: item.quantidadeItem,
            valorOrcado: item.valorOrcado,
            valorUnitario: item.valorUnitario,
            marca: item.marca,
            modelo: item.modelo,
            vlrUnitMinimo: item.vlrUnitMinimo,
            lanceAuto: item.lanceAuto,
            valorIntervaloMinimo: item.valorIntervaloMinimo,
            valorTotal: item.valorTotal,
            valorCotacao: item.valorCotacao,
            link: item.link,
            suggestionStatus: "NO_MATCH",
          },
        });

        results.push(proposalItem);
      }
      
      return results;
    });

    // Atualizar status da proposta para GERADO após importar os itens
    await prisma.proposal.update({
      where: { id },
      data: { status: "GERADO" },
    });

    console.log(`✅ Criados ${createdItems.length} itens do Excel com sucesso`);

    return NextResponse.json({
      success: true,
      itemsCreated: createdItems.length,
      items: createdItems,
    });
  } catch (error) {
    console.error("Erro ao importar Excel:", error);
    return NextResponse.json(
      { error: "Falha ao importar Excel", details: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

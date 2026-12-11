import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { getBidById } from "@/lib/bids-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const clean = (s?: string | null) =>
  typeof s === "string" ? s.replace(/\*\*/g, "").trim() : s;

const first = (...vals: unknown[]): any =>
  vals.find((v) => {
    if (v == null) return false;
    if (typeof v === "string") return v.trim().length > 0;
    if (typeof v === "object") return Object.keys(v as object).length > 0;
    return true;
  });

/**
 * GET /api/bids/[id]/export
 * Gera planilha Excel da licitação: identificação + itens com colunas
 * para o licitante preencher os preços da proposta (estilo Licitanet).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const lic = await getBidById(id);
  if (!lic) {
    return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
  }

  const de =
    lic.dadosEstruturados && typeof lic.dadosEstruturados === "object"
      ? (lic.dadosEstruturados as any)
      : null;
  const cab =
    lic.cabecalho && typeof lic.cabecalho === "object"
      ? (lic.cabecalho as any)
      : null;
  const analise = de?.analise || {};
  const resumoExec = analise.resumoExecutivo || {};
  const bid = lic.bid;

  const propItems =
    bid?.proposal?.flatMap((p: any) => p.proposalItem || []) || [];
  const bidItems = bid?.bidItem || [];
  const extItems = Array.isArray(lic.itensExtraidos)
    ? lic.itensExtraidos
    : Array.isArray(de?.itens)
    ? de.itens
    : [];

  type Row = {
    lote: string;
    codigo: string;
    descricao: string;
    quantidade: number | string;
    valorOrcado: number | string;
    valorUnitario: number | string;
    marca: string;
    modelo: string;
    lanceMinAuto: string;
    intervaloMin: string;
  };

  const num = (v: unknown): number | string => {
    if (v == null || v === "") return "";
    const n = typeof v === "string" ? parseFloat(v.replace(/[^\d,.-]/g, "").replace(",", ".")) : Number(v);
    return Number.isFinite(n) ? n : String(v);
  };

  const rows: Row[] =
    propItems.length > 0
      ? propItems.map((it: any) => ({
          lote: it.loteItem ? String(it.loteItem) : "",
          codigo: it.codigoItem ? String(it.codigoItem) : "",
          descricao: it.descricaoItem || "",
          quantidade: num(it.quantidadeItem),
          valorOrcado: num(it.valorOrcado ?? it.valorUnitario),
          valorUnitario: num(it.valorUnitario),
          marca: it.marca || "",
          modelo: it.modelo || "",
          lanceMinAuto: "",
          intervaloMin: "",
        }))
      : bidItems.length > 0
      ? bidItems.map((it: any) => ({
          lote: "",
          codigo: it.code ? String(it.code) : "",
          descricao: it.description || "",
          quantidade: num(it.quantity),
          valorOrcado: num(it.referencePrice),
          valorUnitario: "",
          marca: "",
          modelo: "",
          lanceMinAuto: "",
          intervaloMin: "",
        }))
      : extItems.map((it: any) => ({
          lote: it.lote ? String(it.lote) : "",
          codigo: it.codigo || it.codigoItem ? String(it.codigo || it.codigoItem) : "",
          descricao: it.descricaoTecnica || it.descricao || "",
          quantidade: num(it.quantidade ?? it.quantity),
          valorOrcado: num(it.valorUnitarioEstimado ?? it.valorUnitario),
          valorUnitario: "",
          marca: it.marca || "",
          modelo: it.modelo || "",
          lanceMinAuto: "",
          intervaloMin: "",
        }));

  const wb = XLSX.utils.book_new();

  // ── Aba 1: proposta no padrão de importação do portal ─────────────────
  // cabeçalho na linha 1, mesmas 10 colunas do "ANEXO PROPOSTA":
  // LOTE · CÓDIGO DO ITEM · DESCRIÇÃO · QUANTIDADE · VALOR ORÇADO ·
  // VALOR UNITÁRIO · MARCA · MODELO · VLR. UNIT. MÍNIMO LANCE AUTO. ·
  // VALOR INTERVALO MÍNIMO — preenche e sobe direto no portal.
  const wsItens = XLSX.utils.json_to_sheet(rows, {
    header: [
      "LOTE",
      "CÓDIGO DO ITEM",
      "DESCRIÇÃO DO ITEM",
      "QUANTIDADE DO ITEM",
      "VALOR ORÇADO",
      "VALOR UNITÁRIO",
      "MARCA",
      "MODELO",
      "VLR. UNIT. MÍNIMO LANCE AUTO.",
      "VALOR INTERVALO MÍNIMO",
    ],
  });
  wsItens["!cols"] = [
    { wch: 8 }, { wch: 16 }, { wch: 70 }, { wch: 18 }, { wch: 14 },
    { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 28 }, { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsItens, "Proposta");

  // ── Aba 2: identificação da licitação (referência — o portal lê a 1ª) ──
  const info: [string, unknown][] = [
    ["ÓRGÃO", lic.orgao || bid?.orgao || ""],
    ["CNPJ DO ÓRGÃO", resumoExec.cnpj || ""],
    ["MODALIDADE", first(cab?.modalidade, de?.cabecalho?.modalidade, resumoExec.modalidade)],
    ["NÚMERO DO EDITAL", first(cab?.numeroEdital, lic.numeroEdital, de?.cabecalho?.numeroEdital, resumoExec.numeroCompleto)],
    ["NÚMERO DO PROCESSO", first(cab?.numeroProcesso, lic.numeroProcesso, de?.cabecalho?.numeroProcesso)],
    ["ANO", first(cab?.ano, lic.ano, de?.cabecalho?.ano)],
    ["OBJETO", clean(lic.bloco2_objeto) || clean(bid?.description) || ""],
    ["VALOR ESTIMADO TOTAL", first(resumoExec.valorEstimadoTotal, de?.cabecalho?.valorEstimado, cab?.valorEstimado)],
    ["DATA/HORA DA SESSÃO", first(resumoExec.dataHoraSessao, analise.dataHoraSessao, de?.dataEncerramento)],
    ["DATA DE PUBLICAÇÃO", first(de?.dataPublicacao, cab?.dataPublicacao)],
    ["PORTAL", first(cab?.portalEletronico, resumoExec.portal)],
    ["LINK PNCP", lic.importJob?.log && typeof lic.importJob.log === "object" ? (lic.importJob.log as any)?.pncpUrl : ""],
    ["EMPRESA PARTICIPANTE", bid?.company?.name || lic.importJob?.company?.name || ""],
    ["GERADO EM", new Date().toLocaleString("pt-BR")],
  ];
  const wsInfo = XLSX.utils.aoa_to_sheet([
    ["LICITEAGORA — IDENTIFICAÇÃO DA LICITAÇÃO"],
    [],
    ...info.map(([k, v]) => [k, v == null ? "" : String(v)]),
  ]);
  wsInfo["!cols"] = [{ wch: 26 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, wsInfo, "Licitação");

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const slug =
    (clean(lic.numeroEdital || lic.orgao || "licitacao") || "licitacao")
      .replace(/[^\w\s.-]/g, "")
      .slice(0, 40) || "licitacao";

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="liciteagora-${slug}.xlsx"`,
    },
  });
}

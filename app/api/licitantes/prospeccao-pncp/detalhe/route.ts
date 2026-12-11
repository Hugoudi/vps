/**
 * GET /api/licitantes/prospeccao-pncp/detalhe
 *
 * Busca os detalhes completos de uma homologação no PNCP:
 * - Dados da compra (licitação/pregão)
 * - Itens com descrição, quantidade, unidade, CATMAT/CATSER
 * - Resultado (vencedor por item): fornecedor, valor homologado, marca
 *
 * Query: ?compraKey=CNPJ-1-SEQ/ANO
 * Exemplo: ?compraKey=83551549000100-1-000037/2026
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import pdfParse from "pdf-parse";

export const runtime = "nodejs";

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";
const PNCP_INTERNO  = "https://pncp.gov.br/api/pncp/v1";

async function pncpGet(url: string) {
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return null;
    return r.json().catch(() => null);
  } catch {
    return null;
  }
}

function parseCompraKey(key: string): { cnpj: string; seq: string; ano: string; tipo: number } | null {
  // Formato: CNPJ-TIPO-SEQ/ANO  ex: 83551549000100-1-000037/2026
  // tipo 1 = compra/licitação, tipo 2 = contrato/empenho
  const m = key.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], tipo: parseInt(m[2], 10), seq: String(parseInt(m[3], 10)), ano: m[4] };
}

function pncpContratoUrl(ctrl: string | null | undefined): string | null {
  if (!ctrl) return null;
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  return m ? `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}` : null;
}

/** Busca lista de arquivos de um contrato no PNCP */
async function fetchArquivosContrato(cnpj: string, ano: string, seq: string) {
  try {
    const url = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/contratos/${ano}/${seq}/arquivos`;
    const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const data = await r.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Baixa um PDF do PNCP e extrai texto */
async function downloadPdfText(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    const buffer = Buffer.from(await r.arrayBuffer());
    const parsed = await pdfParse(buffer, { max: 5 }); // máx 5 páginas
    return parsed.text ?? null;
  } catch {
    return null;
  }
}

/**
 * Tenta extrair itens de uma AF/Contrato a partir do texto do PDF.
 * Heurística: procura linhas com padrão numérico de item + descrição + quantidade + valor.
 */
function extractItensFromPdfText(text: string): Array<{
  numeroItem: number;
  descricao: string;
  quantidade: number | null;
  unidade: string | null;
  valorUnitario: number | null;
  valorTotal: number | null;
  fonte: "pdf";
}> {
  const itens: ReturnType<typeof extractItensFromPdfText> = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // Padrão comum em AFs: linha começa com número do item seguido de descrição
  // Ex: "1  DIPIRONA SODICA 500MG  100  UN  0,85  85,00"
  // Ex: "01 DIPIRONA SODICA 500MG CX C/100 100 CX 15,00 1500,00"
  const reItemLinha = /^(\d{1,3})\s+(.+?)\s+(\d+[.,]?\d*)\s+(UN|CX|KG|LT|PC|FR|AMP|CP|CT|BL|FD|RL|GL|MT|M2|M3|SC|SQ|VD|PAR|JG|KIT|SRV|HR|MÊS|MES|DI|DIA|UNID|CAIXA|FRASCO|AMPOLA|COMPRIMIDO|TABLETE|BISNAGA|SACHÊ|ENVELOPE|PACOTE|ROLO|GALÃO|METRO|LITRO|GRAMA|QUILO|SACO)\s+([\d.,]+)\s+([\d.,]+)$/i;

  // Padrão alternativo: tabela com separadores
  const reValorBR = (s: string) => parseFloat(s.replace(/\./g, "").replace(",", ".")) || null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(reItemLinha);
    if (m) {
      itens.push({
        numeroItem:   parseInt(m[1], 10),
        descricao:    m[2].trim(),
        quantidade:   reValorBR(m[3]),
        unidade:      m[4].toUpperCase(),
        valorUnitario: reValorBR(m[5]),
        valorTotal:   reValorBR(m[6]),
        fonte:        "pdf",
      });
      continue;
    }

    // Padrão alternativo: linha com item e valor em reais (R$ XX,XX)
    const mValor = line.match(/^(\d{1,3})[.)\s]+(.{5,80})\s+R?\$?\s*([\d.]+,[\d]{2})$/);
    if (mValor) {
      itens.push({
        numeroItem:    parseInt(mValor[1], 10),
        descricao:     mValor[2].trim(),
        quantidade:    null,
        unidade:       null,
        valorUnitario: null,
        valorTotal:    reValorBR(mValor[3]),
        fonte:         "pdf",
      });
    }
  }

  return itens.slice(0, 100); // máx 100 itens
}

export async function GET(req: NextRequest) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const compraKey = req.nextUrl.searchParams.get("compraKey") ?? "";
    if (!compraKey) {
      return NextResponse.json({ error: "compraKey obrigatorio" }, { status: 400 });
    }

    const parsed = parseCompraKey(compraKey);
    if (!parsed) {
      return NextResponse.json({ error: "compraKey invalido. Formato: CNPJ-1-SEQ/ANO" }, { status: 400 });
    }

    const { cnpj, seq, ano, tipo } = parsed;

    // ── Rastreabilidade: se for contrato/empenho (tipo 2), busca a compra origem ─
    let origem: { numeroControlePNCP: string; numeroCompra: string | null; modalidade: string | null; processo: string | null; linkPortal: string | null } | null = null;

    let cnpjCompra = cnpj, seqCompra = seq, anoCompra = ano;

    let contratoRaw: any = null;

    if (tipo === 2) {
      contratoRaw = await pncpGet(`${PNCP_INTERNO}/orgaos/${cnpj}/contratos/${ano}/${seq}`);
      if (contratoRaw?.numeroControlePncpCompra) {
        const p = parseCompraKey(contratoRaw.numeroControlePncpCompra);
        if (p) {
          cnpjCompra = p.cnpj;
          seqCompra  = p.seq;
          anoCompra  = p.ano;
          origem = {
            numeroControlePNCP: contratoRaw.numeroControlePNCP ?? compraKey,
            numeroCompra:       contratoRaw.numeroContratoEmpenho ?? null,
            modalidade:         contratoRaw.tipoContrato?.nome ?? null,
            processo:           contratoRaw.processo ?? null,
            linkPortal:         pncpContratoUrl(contratoRaw.numeroControlePNCP),
          };
        }
      }
    }

    const baseCompra  = `${PNCP_CONSULTA}/orgaos/${cnpjCompra}/compras/${anoCompra}/${seqCompra}`;
    const baseInterno = `${PNCP_INTERNO}/orgaos/${cnpjCompra}/compras/${anoCompra}/${seqCompra}`;

    // ── 1. Dados da compra (licitação) ──────────────────────────────────────────
    const compra = await pncpGet(baseCompra);
    if (!compra) {
      if (tipo === 2 && contratoRaw) {
        logger.warn({ compraKey, origem: contratoRaw.numeroControlePncpCompra }, "[detalhe] compra origem nao encontrada, usando dados do contrato");
      } else {
        return NextResponse.json({ error: "Compra nao encontrada no PNCP" }, { status: 404 });
      }
    }

    // ── 2. Itens da licitação (API interna) ─────────────────────────────────────
    const itensRaw = compra ? await pncpGet(`${baseInterno}/itens`) : null;
    const itens: any[] = Array.isArray(itensRaw) ? itensRaw : (itensRaw?.data ?? itensRaw?.content ?? []);

    // ── 3. Resultados por item (vencedor) ────────────────────────────────────────
    const resultadosMap = new Map<number, any[]>();
    if (itens.length > 0) {
      await Promise.all(
        itens.map(async (it) => {
          const res = await pncpGet(`${baseInterno}/itens/${it.numeroItem}/resultados`);
          const lista: any[] = Array.isArray(res) ? res : (res?.data ?? res?.content ?? []);
          resultadosMap.set(it.numeroItem, lista);
          await new Promise((r) => setTimeout(r, 100));
        })
      );
    }

  // ── 4. Montar estrutura de retorno ───────────────────────────────────────────
  const itensCompletos = itens.map((it) => {
    const resultados = resultadosMap.get(it.numeroItem) ?? [];
    const vencedor   = resultados.find((r) => r.situacaoCompraItemResultadoNome === "Aceito e Habilitado") ?? resultados[0] ?? null;
    return {
      numeroItem:        it.numeroItem,
      descricao:         it.descricao ?? null,
      tipo:              it.materialOuServicoNome ?? null,          // "Material" ou "Serviço"
      quantidade:        it.quantidade ?? null,
      unidade:           it.unidadeMedida ?? null,
      ncm:               it.ncmNbsCodigo ?? null,
      ncmDescricao:      it.ncmNbsDescricao ?? null,
      catalogoCodigo:    it.catalogoCodigoItem ?? null,
      valorEstimado:     it.valorUnitarioEstimado ?? null,
      valorTotalEstimado: it.valorTotal ?? null,
      situacao:          it.situacaoCompraItemNome ?? null,
      temResultado:      it.temResultado ?? false,

      // Vencedor homologado
      vencedor: vencedor ? {
        cnpj:              vencedor.niFornecedor ?? null,
        nome:              vencedor.nomeRazaoSocialFornecedor ?? null,
        porte:             vencedor.porteFornecedorNome ?? null,
        valorUnitario:     vencedor.valorUnitarioHomologado ?? null,
        valorTotal:        vencedor.valorTotalHomologado ?? null,
        quantidade:        vencedor.quantidadeHomologada ?? null,
        percentualDesconto: vencedor.percentualDesconto ?? null,
        dataResultado:     vencedor.dataResultado ?? null,
        situacao:          vencedor.situacaoCompraItemResultadoNome ?? null,
        pais:              vencedor.paisOrigemProdutoServico ?? null,
      } : null,

      // Todos os classificados
      resultados: resultados.map((r) => ({
        cnpj:          r.niFornecedor ?? null,
        nome:          r.nomeRazaoSocialFornecedor ?? null,
        valorUnitario: r.valorUnitarioHomologado ?? null,
        valorTotal:    r.valorTotalHomologado ?? null,
        situacao:      r.situacaoCompraItemResultadoNome ?? null,
        ordem:         r.ordemClassificacaoSrp ?? null,
      })),
    };
  });

    // ── 5. Fallback PDF: se não vieram itens via API e é contrato/empenho ────────
  let itensPdf: ReturnType<typeof extractItensFromPdfText> = [];
  let arquivos: any[] = [];

  if (itensCompletos.length === 0 && tipo === 2) {
    arquivos = await fetchArquivosContrato(cnpj, ano, seq);
    // Tenta cada arquivo PDF até achar itens
    for (const arq of arquivos) {
      const pdfUrl = arq.url ?? arq.uri;
      if (!pdfUrl) continue;
      const texto = await downloadPdfText(pdfUrl);
      if (!texto) continue;
      const extraidos = extractItensFromPdfText(texto);
      if (extraidos.length > 0) {
        itensPdf = extraidos;
        logger.info({ compraKey, arquivo: arq.titulo, itens: extraidos.length }, "[detalhe] itens extraídos do PDF");
        break;
      }
    }
  }

  const itensFinais = itensCompletos.length > 0 ? itensCompletos : itensPdf;

  // Usa compra ou contratoRaw como fonte de dados (evita null access se compra não existir)
  const fonte = compra ?? contratoRaw ?? {};
  const response = {
    // Licitação
    numeroControlePNCP:   fonte.numeroControlePNCP ?? null,
    numeroCompra:         fonte.numeroCompra ?? fonte.numeroContratoEmpenho ?? null,
    processo:             fonte.processo ?? null,
    modalidade:           fonte.modalidadeNome ?? fonte.tipoContrato?.nome ?? null,
    objeto:               fonte.objetoCompra ?? fonte.objetoContrato ?? null,
    srp:                  fonte.srp ?? false,
    situacao:             fonte.situacaoCompraNome ?? fonte.situacaoContratoNome ?? null,
    dataAbertura:         fonte.dataAberturaProposta ?? null,
    dataEncerramento:     fonte.dataEncerramentoProposta ?? null,
    dataPublicacao:       fonte.dataPublicacaoPncp ?? null,
    valorEstimado:        fonte.valorTotalEstimado ?? null,
    valorHomologado:      fonte.valorTotalHomologado ?? fonte.valorGlobal ?? null,
    linkPortal:           fonte.linkSistemaOrigem ?? (() => {
      const ctrl = fonte.numeroControlePNCP as string | null;
      if (!ctrl) return null;
      const mm = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
      return mm ? `https://pncp.gov.br/app/editais/${mm[1]}/${mm[3]}/${parseInt(mm[2], 10)}` : null;
    })(),

    // Órgão
    orgao: {
      cnpj:      fonte.orgaoEntidade?.cnpj ?? null,
      nome:      fonte.orgaoEntidade?.razaoSocial ?? null,
      uf:        fonte.unidadeOrgao?.ufSigla ?? null,
      municipio: fonte.unidadeOrgao?.municipioNome ?? null,
      unidade:   fonte.unidadeOrgao?.nomeUnidade ?? null,
    },

    // Itens com vencedores (API) ou extraídos do PDF (fallback)
    itens:       itensFinais,
    totalItens:  itensFinais.length,
    fonteItens:  itensCompletos.length > 0 ? "api" : itensPdf.length > 0 ? "pdf" : "nenhum",

    // Arquivos do contrato disponíveis para download
    arquivos: arquivos.map((a: any) => ({
      titulo:    decodeURIComponent(a.titulo ?? "Documento"),
      tipo:      a.tipoDocumentoNome ?? null,
      url:       a.url ?? a.uri ?? null,
      data:      a.dataPublicacaoPncp ?? null,
    })),

    // Rastreabilidade: contrato/empenho que originou esta consulta
    origem,
  };

    return NextResponse.json(response);
  } catch (e: any) {
    logger.error({ err: e, message: e?.message, stack: e?.stack }, "[prospeccao-pncp/detalhe] erro inesperado");
    return NextResponse.json({ error: "Erro interno ao buscar detalhes", detail: e?.message ?? String(e) }, { status: 500 });
  }
}

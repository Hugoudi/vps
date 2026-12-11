import { NextRequest, NextResponse } from "next/server";

export const revalidate = 300; // cache 5 min

/**
 * GET /api/pncp-preview?id=CNPJ/ANO/SEQ
 * Rota pública — sem autenticação.
 * Busca dados básicos de uma contratação no PNCP para demo na landing page.
 */
export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("id") ?? "";

  if (!raw) {
    return NextResponse.json({ error: "Parâmetro ?id= obrigatório." }, { status: 400 });
  }

  // Aceita URL completa do PNCP ou formato CNPJ/ANO/SEQ
  // https://pncp.gov.br/app/editais/07398281000183/2026/00000001
  const cleaned = raw
    .replace(/https?:\/\/pncp\.gov\.br\/app\/editais\//i, "")
    .replace(/\?.*$/, "")
    .trim();

  const parts = cleaned.split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) {
    return NextResponse.json(
      { error: "Formato inválido. Use: CNPJ/ANO/SEQUENCIAL" },
      { status: 400 }
    );
  }

  const cnpj = parts[0].replace(/\D/g, "");
  const ano = parseInt(parts[1], 10);
  const seq = parseInt(parts[2], 10);

  if (!cnpj || isNaN(ano) || isNaN(seq)) {
    return NextResponse.json({ error: "CNPJ, ano ou sequencial inválido." }, { status: 400 });
  }

  const seqPadded = String(seq).padStart(8, "0");
  const apiUrl = `https://pncp.gov.br/api/consulta/v1/orgaos/${cnpj}/compras/${ano}/${seqPadded}`;

  try {
    const res = await fetch(apiUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });

    if (res.status === 404) {
      return NextResponse.json(
        { error: "Contratação não encontrada no PNCP. Verifique o número informado." },
        { status: 404 }
      );
    }

    if (!res.ok) {
      return NextResponse.json(
        { error: "PNCP indisponível no momento. Tente novamente em alguns instantes." },
        { status: 502 }
      );
    }

    const d = await res.json().catch(() => null);
    if (!d) {
      return NextResponse.json({ error: "Resposta inválida do PNCP." }, { status: 502 });
    }

    const modalLabels: Record<number, string> = {
      1: "Leilão", 2: "Diálogo Competitivo", 3: "Concurso",
      4: "Concorrência", 5: "Credenciamento", 6: "Pregão Eletrônico",
      7: "Pré-qualificação", 8: "Dispensa", 9: "Inexigibilidade",
    };

    const seqFmt = String(seq).padStart(8, "0");
    const cnpjFmt = cnpj
      .replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

    const encerramento = d.dataEncerramentoOferta ?? d.dataFimRecebimentoPropostas ?? null;
    const prazoFormatado = encerramento
      ? new Date(encerramento).toLocaleDateString("pt-BR", {
          day: "2-digit", month: "long", year: "numeric",
        })
      : null;

    const valor = d.valorTotalEstimado ?? d.valorEstimadoTotal ?? null;

    // Itens (até 5 para preview)
    const itens: string[] = [];
    if (Array.isArray(d.itens)) {
      d.itens.slice(0, 5).forEach((it: Record<string, unknown>) => {
        const desc = String(it.descricao ?? it.objetoItem ?? "").trim();
        if (desc) itens.push(desc);
      });
    }

    return NextResponse.json({
      orgao: d.orgaoEntidade?.razaoSocial ?? "Órgão público",
      cnpjOrgao: cnpjFmt,
      unidade: d.unidadeOrgao?.nomeUnidade ?? null,
      uf: d.unidadeOrgao?.ufSigla ?? d.uf ?? "BR",
      municipio: d.unidadeOrgao?.municipioNome ?? null,
      objeto: d.objetoCompra ?? "Objeto não informado",
      valor: valor
        ? Number(valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
        : null,
      modalidade: modalLabels[d.codigoModalidadeContratacao] ?? d.modalidadeNome ?? "Licitação",
      situacao: d.situacaoCompraNome ?? d.situacao ?? null,
      numero: d.numeroCompra ?? seqFmt,
      ano,
      prazo: prazoFormatado,
      encerramento,
      totalItens: Array.isArray(d.itens) ? d.itens.length : null,
      itens,
      pncpUrl: `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${seqFmt}`,
    }, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    });
  } catch (err) {
    const msg = err instanceof Error && err.name === "TimeoutError"
      ? "PNCP demorou para responder. Tente novamente."
      : "Erro ao consultar PNCP.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

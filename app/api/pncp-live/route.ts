import { NextResponse } from "next/server";

export const runtime = "edge";
export const revalidate = 60; // cache 60s no edge

/**
 * GET /api/pncp-live
 * Retorna as últimas publicações do PNCP para exibição na landing page.
 * Usa o endpoint público /contratacoes/publicacao sem autenticação.
 */
export async function GET() {
  const hoje = new Date();
  const ontem = new Date(hoje);
  ontem.setDate(hoje.getDate() - 1);

  const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");

  // Modalidades mais comuns: 6 = Pregão Eletrônico, 1 = Leilão, 8 = Dispensa
  const modalidades = [6, 8, 1];
  const resultados: { orgao: string; objeto: string; valor: string; uf: string; modalidade: string; url: string; ts: string }[] = [];

  const modalLabels: Record<number, string> = {
    1: "Leilão",
    2: "Diálogo Comp.",
    3: "Concurso",
    4: "Concorrência",
    5: "Credenciamento",
    6: "Pregão Eletrônico",
    7: "Pré-qualificação",
    8: "Dispensa",
    9: "Inexigibilidade",
  };

  try {
    await Promise.all(
      modalidades.map(async (mod) => {
        const url = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${fmt(ontem)}&dataFinal=${fmt(hoje)}&codigoModalidadeContratacao=${mod}&pagina=1`;
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const items: Record<string, unknown>[] = Array.isArray(data?.data) ? data.data : [];
        items.slice(0, 5).forEach((item) => {
          const orgao = item.orgaoEntidade as { cnpj?: string; razaoSocial?: string } | undefined;
          const unidade = item.unidadeOrgao as { ufSigla?: string } | undefined;
          const cnpj = String(orgao?.cnpj ?? "").replace(/\D/g, "");
          const ano = Number(item.anoCompra ?? new Date().getFullYear());
          const seq = Number(item.sequencialCompra ?? 0);
          resultados.push({
            orgao: String(orgao?.razaoSocial ?? item.nomeOrgao ?? "Órgão público"),
            objeto: String(item.objetoCompra ?? "").slice(0, 120),
            valor: item.valorTotalEstimado
              ? Number(item.valorTotalEstimado).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
              : "Sigiloso",
            uf: String(unidade?.ufSigla ?? item.uf ?? "BR"),
            modalidade: modalLabels[mod] ?? "Licitação",
            url: `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${String(seq).padStart(8, "0")}`,
            ts: String(item.dataPublicacaoPncp ?? new Date().toISOString()),
          });
        });
      })
    );
  } catch {
    // retorna vazio em vez de 500 — landing não deve quebrar
  }

  // Ordena por mais recente e limita a 20
  resultados.sort((a, b) => b.ts.localeCompare(a.ts));

  return NextResponse.json(resultados.slice(0, 20), {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" },
  });
}

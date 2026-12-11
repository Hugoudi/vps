import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 300; // cache 5 min

export interface PncpItem {
  cnpj: string;
  orgao: string;
  uf: string;
  municipio: string | null;
  objeto: string;
  valor: string | null;
  modalidade: string;
  situacao: string | null;
  ano: number;
  seq: number;
  encerramento: string | null;
  pncpUrl: string;
  numeroControlePNCP: string | null;
}

function formatValor(v: number | undefined | null): string | null {
  if (!v || v <= 0) return null;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function buildPncpUrl(cnpj: string, ano: number, seq: number): string {
  return `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${String(seq).padStart(8, "0")}`;
}

export async function GET() {
  const hoje = new Date();
  // Busca os últimos 7 dias para ter resultado mesmo em fins de semana
  const dataFinal = hoje.toISOString().slice(0, 10).replace(/-/g, "");
  const dataIni = new Date(hoje);
  dataIni.setDate(dataIni.getDate() - 7);
  const dataInicial = dataIni.toISOString().slice(0, 10).replace(/-/g, "");

  const BASE = "https://pncp.gov.br/api/consulta/v1";

  try {
    // Busca pregão eletrônico (6) e dispensa (8) em paralelo — dispensas são prioridade
    const urls = [
      `${BASE}/contratacoes/publicacao?dataInicial=${dataInicial}&dataFinal=${dataFinal}&codigoModalidadeContratacao=8&pagina=1`,
      `${BASE}/contratacoes/publicacao?dataInicial=${dataInicial}&dataFinal=${dataFinal}&codigoModalidadeContratacao=6&pagina=1`,
    ];

    const responses = await Promise.allSettled(
      urls.map((url) =>
        fetch(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(12_000),
        }).then((r) => r.json().catch(() => null))
      )
    );

    const allItems: PncpItem[] = [];

    for (const result of responses) {
      if (result.status !== "fulfilled" || !result.value) continue;
      const raw = result.value;
      const list: any[] = Array.isArray(raw) ? raw : (raw?.data ?? raw?.content ?? []);
      const items = list
        .filter((c: any) => c.objetoCompra && c.orgaoEntidade?.cnpj)
        .slice(0, 6)
        .map((c: any): PncpItem => ({
          cnpj: c.orgaoEntidade.cnpj,
          orgao: c.orgaoEntidade.razaoSocial ?? c.orgaoEntidade.cnpj,
          uf: c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade?.ufSigla ?? "BR",
          municipio: c.unidadeOrgao?.municipioNome ?? null,
          objeto: c.objetoCompra,
          valor: formatValor(c.valorTotalEstimado),
          modalidade: c.modalidadeNome ?? "Pregão Eletrônico",
          situacao: c.situacaoCompraNome ?? null,
          ano: c.anoCompra,
          seq: c.sequencialCompra,
          encerramento: c.dataEncerramentoProposta ?? null,
          pncpUrl: buildPncpUrl(c.orgaoEntidade.cnpj, c.anoCompra, c.sequencialCompra),
          numeroControlePNCP: c.numeroControlePNCP ?? null,
        }));
      allItems.push(...items);
    }

    // Dispensas primeiro, depois por data
    allItems.sort((a, b) => {
      const aDisp = a.modalidade?.toLowerCase().includes("dispensa") ? 0 : 1;
      const bDisp = b.modalidade?.toLowerCase().includes("dispensa") ? 0 : 1;
      if (aDisp !== bDisp) return aDisp - bDisp;
      return 0;
    });

    if (allItems.length === 0) {
      return NextResponse.json({ error: "PNCP indisponível." }, { status: 502 });
    }

    return NextResponse.json(allItems.slice(0, 8));
  } catch {
    return NextResponse.json({ error: "Erro ao consultar PNCP." }, { status: 502 });
  }
}

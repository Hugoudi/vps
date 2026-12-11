/**
 * POST /api/pncp/importar-full
 *
 * Importa todas as movimentações (contratos/homologações) do PNCP onde a
 * empresa do usuário aparece como fornecedora, dentro de um período.
 *
 * Body: { dataInicio?: "YYYY-MM-DD", dataFim?: "YYYY-MM-DD" }
 *         Default: últimos 12 meses.
 *
 * Retorna estatísticas de importação (encontrados, importados, duplicatas, erros).
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { importarMovimentacaoFull } from "@/lib/pncp-full-import";

export const runtime = "nodejs";
export const maxDuration = 300;

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";

function toYYYYMMDD(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

function delay(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

/** Divide o intervalo [inicio, fim] em janelas de N meses. */
function buildWindows(inicio: Date, fim: Date, mesesPorJanela = 3): { inicio: Date; fim: Date }[] {
  const janelas: { inicio: Date; fim: Date }[] = [];
  const cursor = new Date(inicio);
  while (cursor < fim) {
    const fimJanela = new Date(cursor);
    fimJanela.setMonth(fimJanela.getMonth() + mesesPorJanela);
    if (fimJanela > fim) fimJanela.setTime(fim.getTime());
    janelas.push({ inicio: new Date(cursor), fim: new Date(fimJanela) });
    cursor.setTime(fimJanela.getTime());
  }
  return janelas;
}

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canCreateBids");
  if (err) return err;

  const body = await req.json().catch(() => ({}));

  // ---- defaults: últimos 12 meses ----
  const hoje = new Date();
  const defaultInicio = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);

  const dataInicio = body.dataInicio ? new Date(body.dataInicio) : defaultInicio;
  const dataFim    = body.dataFim    ? new Date(body.dataFim)    : hoje;

  if (Number.isNaN(dataInicio.getTime()) || Number.isNaN(dataFim.getTime())) {
    return NextResponse.json({ error: "Datas inválidas" }, { status: 400 });
  }

  const orgId = user.organizationId;
  if (!orgId) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 403 });
  }

  // ---- Buscar CNPJ da empresa ativa ----
  const company = await prisma.company.findFirst({
    where: { organizationId: orgId, cnpj: { not: null }, isActive: true },
    select: { id: true, cnpj: true },
  });

  if (!company?.cnpj) {
    return NextResponse.json(
      { error: "CNPJ da empresa não cadastrado. Adicione-o em Configurações > Empresa." },
      { status: 400 }
    );
  }

  const cnpjLimpo = company.cnpj.replace(/\D/g, "");

  const resultado = {
    periodoInicio: dataInicio.toISOString(),
    periodoFim: dataFim.toISOString(),
    janelas: 0,
    paginasBuscadas: 0,
    contratosEncontrados: 0,
    importados: 0,
    jaExistentes: 0,
    atasCriadas: 0,
    empenhosCriados: 0,
    erros: 0,
    detalhes: [] as Array<{
      compraKey: string;
      status: "importado" | "existente" | "erro";
      bidId?: string;
      proposalId?: string;
      ataId?: string;
      motivo?: string;
    }>,
  };

  const janelas = buildWindows(dataInicio, dataFim, 3);

  for (const janela of janelas) {
    resultado.janelas++;
    let pagina = 1;
    const maxPagesPorJanela = 20;

    while (pagina <= maxPagesPorJanela) {
      const url =
        `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(janela.inicio)}` +
        `&dataFinal=${toYYYYMMDD(janela.fim)}&pagina=${pagina}&tamanhoPagina=50`;

      let res: Response | null = null;
      try {
        res = await fetch(url, {
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        resultado.erros++;
        break; // falha de rede na janela inteira
      }

      if (!res.ok) break;

      const json = await res.json().catch(() => null);
      const contratos: any[] = Array.isArray(json) ? json : (json?.data ?? []);
      if (contratos.length === 0) break;

      resultado.paginasBuscadas++;

      const nossos = contratos.filter(
        (c: any) => c.niFornecedor?.replace(/\D/g, "") === cnpjLimpo
      );

      for (const c of nossos) {
        resultado.contratosEncontrados++;
        const compraKey: string = c.numeroControlePncpCompra;
        if (!compraKey) continue;

        // ---- importar ciclo completo ----
        try {
          const res = await importarMovimentacaoFull(
            compraKey,
            orgId,
            company.id,
            user.id,
            cnpjLimpo,
            c.numeroControlePNCP,
          );

          if (res.status === "importado") {
            resultado.importados++;
            if (res.ataId) resultado.atasCriadas++;
            if (res.commitmentsCriados) resultado.empenhosCriados += res.commitmentsCriados;
          } else if (res.status === "existente") {
            resultado.jaExistentes++;
            if (res.ataId) resultado.atasCriadas++;
            if (res.commitmentsCriados) resultado.empenhosCriados += res.commitmentsCriados;
          } else {
            resultado.erros++;
          }

          resultado.detalhes.push({
            compraKey,
            status: res.status,
            bidId: res.bidId,
            proposalId: res.proposalId,
            ataId: res.ataId,
            motivo: res.error,
          });
        } catch (e: any) {
          resultado.erros++;
          resultado.detalhes.push({
            compraKey,
            status: "erro",
            motivo: e.message ?? String(e),
          });
        }

        await delay(250);
      }

      // Se atingiu a última página, para essa janela
      const totalPaginas = json?.totalPaginas ?? 1;
      if (pagina >= totalPaginas) break;

      pagina++;
    }
  }

  return NextResponse.json(resultado);
}

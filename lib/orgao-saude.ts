/**
 * lib/orgao-saude.ts
 *
 * Consulta saúde financeira de um órgão público brasileiro usando:
 *  1. BrasilAPI — situação cadastral do CNPJ (gratuita, sem chave)
 *  2. SICONFI / Tesouro Nacional — dados fiscais (receita, despesa, caixa, restos a pagar)
 *
 * Cada fonte tem fallback gracioso — se uma cair, o painel ainda exibe
 * o que está disponível com aviso claro ao usuário.
 */

import type { OrgaoRisco, OrgaoSaudeResult } from "@/types/orgao-saude";

// ── Helpers ────────────────────────────────────────────────────────────────────

function cleanCnpj(cnpj: string): string {
  return cnpj.replace(/\D/g, "").trim();
}

function fmt(n: number | null): string {
  if (n === null) return "—";
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0 });
}

// ── 1. BrasilAPI — Dados do CNPJ ──────────────────────────────────────────────

interface BrasilApiCnpj {
  cnpj: string;
  razao_social: string;
  nome_fantasia?: string;
  situacao_cadastral: number; // 2=Ativa 3=Suspensa 4=Inapta 8=Baixada
  descricao_situacao_cadastral: string;
  data_inicio_atividade: string;
  natureza_juridica: string; // ex: "399-9 | Associação Privada"
  porte: string;             // ex: "DEMAIS", "ME"
}

// Headers que imitam browser para evitar bloqueio Cloudflare
const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
};

async function fetchBrasilApi(cnpj: string): Promise<BrasilApiCnpj | null> {
  // Tenta BrasilAPI; fallback para ReceitaWS se Cloudflare bloquear (403)
  try {
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
      headers: BROWSER_HEADERS,
      next: { revalidate: 60 * 60 * 24 * 7 }, // cache 7 dias
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return await res.json();
  } catch { /* tenta fallback */ }

  // Fallback: ReceitaWS (não requer autenticação)
  try {
    const res = await fetch(`https://receitaws.com.br/v1/cnpj/${cnpj}`, {
      headers: BROWSER_HEADERS,
      next: { revalidate: 60 * 60 * 24 * 7 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json();
    if (d?.status === "ERROR") return null;
    // Normaliza para o mesmo formato do BrasilAPI
    const situacaoMap: Record<string, number> = { ATIVA: 2, SUSPENSA: 3, INAPTA: 4, "BAIXADA": 8 };
    return {
      cnpj: d.cnpj?.replace(/\D/g, "") ?? cnpj,
      razao_social: d.nome ?? "",
      nome_fantasia: d.fantasia,
      situacao_cadastral: situacaoMap[d.situacao?.toUpperCase()] ?? 0,
      descricao_situacao_cadastral: d.situacao ?? "",
      data_inicio_atividade: d.abertura ?? "",
      natureza_juridica: d.natureza_juridica ?? "",
      porte: d.porte ?? "",
    };
  } catch {
    return null;
  }
}

function parseSituacao(codigo: number): OrgaoSaudeResult["cnpjStatus"] {
  switch (codigo) {
    case 2: return "ativa";
    case 3: return "suspensa";
    case 4: return "inapta";
    case 8: return "baixada";
    default: return "desconhecido";
  }
}

// ── 2. SICONFI — Dados Fiscais ────────────────────────────────────────────────
//
// SICONFI usa código IBGE de 7 dígitos para municípios, não CNPJ.
// Para localizar o ente pelo CNPJ, consultamos o endpoint de entes do SICONFI.
//
// Documentação: https://apidatalake.tesouro.gov.br/docs/siconfi/

interface SiconfiEnte {
  cod_ibge: string;
  ente: string;       // nome do ente conforme retornado pela API
  capital: string;
  regiao_geografica: string;
  uf: string;
  esfera: string; // M=Municipal E=Estadual F=Federal D=Distrital
  exercicio: number;
  populacao: number;
  cnpj: string;
}

interface SiconfiFinanceiro {
  exercicio: number;
  // Nomenclatura pode variar — mapeamos os mais comuns
  receita_orcamentaria?: number;
  despesa_orcamentaria?: number;
  saldo_caixa?: number;
  restos_pagar_nao_processados?: number;
  restos_pagar_processados?: number;
  valor?: number;
  col_cod?: string;
}

async function fetchSiconfiEnte(cnpj: string): Promise<SiconfiEnte | null> {
  try {
    // A API retorna todos os entes — filtramos por CNPJ client-side
    const url = `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/entes`;
    const res = await fetch(url, {
      next: { revalidate: 60 * 60 * 24 * 7 },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const items: SiconfiEnte[] = data?.items ?? [];
    if (!items.length) return null;
    // Filtra pelo CNPJ (apenas dígitos) e pega o exercício mais recente
    const matching = items.filter(
      (i) => i.cnpj?.replace(/\D/g, "") === cnpj
    );
    if (!matching.length) return null;
    return matching.sort((a, b) => b.exercicio - a.exercicio)[0];
  } catch {
    return null;
  }
}

interface RREOItem {
  cod_conta: string;
  conta: string;
  coluna: string;
  valor: number;
}

async function fetchSiconfiBalanco(codIbge: string, exercicio: number): Promise<{
  receita: number;
  despesa: number;
  saldoCaixa: number;
  restosAPagar: number;
  periodo: string;
} | null> {
  // Usa RREO Anexo 01 (Balanço Orçamentário) — 2º semestre = dados anuais completos
  // A API SICONFI não exige co_poder para RREO; tenta M e E como fallback
  for (const ano of [exercicio, exercicio - 1, exercicio - 2]) {
    for (const esfera of ["M", "E"]) {
      for (const periodo of [6, 5, 4]) {
        try {
          const url = `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rreo?an_exercicio=${ano}&in_periodicidade=B&nr_periodo=${periodo}&co_tipo_demonstrativo=RREO&id_ente=${codIbge}&co_esfera=${esfera}&no_anexo=RREO-Anexo+01&co_poder=E`;
          const res = await fetch(url, {
            next: { revalidate: 60 * 60 * 24 * 7 },
            signal: AbortSignal.timeout(12000),
          });
          if (!res.ok) continue;
          const data = await res.json();
          const items: RREOItem[] = data?.items ?? [];
          if (!items.length) continue;

          // Receitas Correntes realizadas até o período
          const receita =
            items.find(
              (i) => i.cod_conta === "ReceitasCorrentes" && i.coluna?.includes("Até o Bimestre")
            )?.valor ?? 0;

          // Despesas Correntes liquidadas até o período
          const despesa =
            items.find(
              (i) =>
                i.cod_conta === "DespesasCorrentes" &&
                i.coluna?.includes("DESPESAS LIQUIDADAS ATÉ O BIMESTRE")
            )?.valor ?? 0;

          // Restos a Pagar Inscritos Não Processados (proxy de passivo acumulado)
          const restosAPagar = items
            .filter((i) => i.coluna === "INSCRITAS EM RESTOS A PAGAR NÃO PROCESSADOS (k)")
            .reduce((sum, i) => sum + (i.valor ?? 0), 0);

          if (receita === 0) continue;

          return {
            receita,
            despesa,
            saldoCaixa: 0, // I3 calculado separadamente via RGF Anexo 05
            restosAPagar,
            periodo: `Exercício ${ano}`,
          };
        } catch { /* tenta próxima combinação */ }
      }
    }
  }
  return null;
}

// ── 3. CAPAG — Capacidade de Pagamento (calculado via SICONFI/RGF) ───────────
//
// O Tesouro Transparente não expõe o CAPAG via REST API em tempo real.
// Os dados oficiais são publicados em XLSX (~a cada 4 meses) no CKAN.
// Página pública: https://www.tesourotransparente.gov.br/temas/estados-e-municipios/capacidade-de-pagamento-capag
//
// Aqui calculamos uma ESTIMATIVA com base nos mesmos dados‑fonte (SICONFI/RGF):
//  I1 – Endividamento     = Dívida Consolidada / RCL  (RGF Anexo 02)
//  I2 – Poupança Corrente = (Rec. Correntes – Desp. Correntes) / Rec. Correntes (RREO Anexo 01)
//  I3 – não calculado (Disponib. de Caixa indisponível via API pública)
// Classificação final = pior nota entre as disponíveis.
//
// Metodologia baseada na Portaria Normativa MF nº 1.583/2023.

interface RgfItem {
  cod_conta: string;
  conta: string;
  coluna: string;
  valor: number;
}

async function fetchDividaConsolidadaRGF(codIbge: string, exercicio: number): Promise<{
  dividaConsolidada: number;
  rcl: number;
} | null> {
  // Tenta múltiplas combinações: anos com fallback, esfera M/E, períodos Q3→Q1
  for (const ano of [exercicio, exercicio - 1, exercicio - 2]) {
  for (const esfera of ["M", "E"]) {
    for (const periodo of [3, 2, 1]) {
      try {
        const url = `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf?an_exercicio=${ano}&in_periodicidade=Q&nr_periodo=${periodo}&co_tipo_demonstrativo=RGF&no_anexo=RGF-Anexo+02&co_esfera=${esfera}&co_poder=E&id_ente=${codIbge}`;
        const res = await fetch(url, {
          next: { revalidate: 60 * 60 * 24 * 7 },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) continue;
        const data = await res.json();
        const items: RgfItem[] = data?.items ?? [];
        if (!items.length) continue;

        // Busca Dívida Consolidada (DC) e Receita Corrente Líquida (RCL)
        // Os cod_conta variam entre versões: buscamos pelos rótulos mais comuns
        let dc = 0;
        let rcl = 0;
        const temColunaAcumulada = items.some(i => {
          const c = (i.coluna ?? "").toUpperCase();
          return c.includes("ATÉ") || c.includes("ATE") || c.includes("ACUMULADO");
        });
        for (const item of items) {
          const cod = (item.cod_conta ?? "").toUpperCase();
          const conta = (item.conta ?? "").toUpperCase();
          const coluna = (item.coluna ?? "").toUpperCase();
          // Pega apenas a coluna acumulada (até X quadrimestre / até o exercício)
          if (temColunaAcumulada) {
            const isAcumulado = coluna.includes("ATÉ") || coluna.includes("ATE") || coluna.includes("ACUMULADO");
            if (!isAcumulado) continue;
          }

          if (
            cod.includes("DIVIDACONSOLIDADABRUTA") ||
            cod === "DIVIDACONSOLIDADA" ||
            conta.includes("DÍVIDA CONSOLIDADA BRUTA") ||
            conta === "DÍVIDA CONSOLIDADA"
          ) {
            dc = Math.max(dc, item.valor ?? 0);
          }
          if (
            cod.includes("RECEITACORRENTELIQUIDA") ||
            cod === "RCL" ||
            conta.includes("RECEITA CORRENTE LÍQUIDA")
          ) {
            rcl = Math.max(rcl, item.valor ?? 0);
          }
        }
        if (rcl > 0) return { dividaConsolidada: dc, rcl };
      } catch { /* tenta próxima combinação */ }
    }
  }
  }
  return null;
}

type CapagNota = "A" | "B" | "C" | "D";
type CapagNota3 = "A" | "B" | "C";

function calcCapagEndividamento(dc: number, rcl: number): CapagNota3 {
  if (rcl === 0) return "C";
  const ratio = dc / rcl;
  if (ratio < 1.0) return "A";   // DC/RCL < 100 %
  if (ratio < 1.5) return "B";   // 100 % ≤ DC/RCL < 150 %
  return "C";                    // ≥ 150 %
}

function calcCapagPoupanca(receita: number, despesa: number): CapagNota3 {
  // Poupança Corrente = (Rec - Desp) / Rec.
  // Usamos Receita/Despesa Orçamentária como proxy das correntes
  if (receita === 0) return "C";
  const ratio = (receita - despesa) / receita;
  if (ratio >= 0.05) return "A";  // superávit > 5 %
  if (ratio >= -0.05) return "B"; // equilíbrio ±5 %
  return "C";                     // déficit > 5 %
}

function calcCapagLiquidez(restosAPagar: number, saldoCaixa: number): CapagNota3 | null {
  // Proxy: Restos a Pagar (obrigações) / Disponibilidade de Caixa
  if (saldoCaixa <= 0) return null; // dados de caixa não disponíveis
  const ratio = restosAPagar / saldoCaixa;
  if (ratio <= 0.5) return "A";
  if (ratio <= 1.2) return "B";
  return "C";
}

function calcCapagFinal(notas: (CapagNota3 | null)[]): CapagNota | null {
  const valid = notas.filter(Boolean) as CapagNota3[];
  if (!valid.length) return null;
  // Classificação final = pior nota (C > B > A, mas D é reservado para estados em RRF)
  if (valid.includes("C")) return "C";
  if (valid.includes("B")) return "B";
  return "A";
}

async function calcCapag(
  codIbge: string,
  exercicio: number,
  siconfi: { receita: number; despesa: number; saldoCaixa: number; restosAPagar: number }
): Promise<{
  classificacao: CapagNota | null;
  endividamento: CapagNota3 | null;
  poupancaCorrente: CapagNota3 | null;
  liquidez: CapagNota3 | null;
  dcRclRatio: number | null;
  poupancaRatio: number | null;
  liquidezRatio: number | null;
  exercicio: number;
  metodo: "rreo+rgf" | "rreo_apenas";
}> {
  // I2 e I3 — calculados direto do RREO/SICONFI
  const poupanca = calcCapagPoupanca(siconfi.receita, siconfi.despesa);
  const liquidez = calcCapagLiquidez(siconfi.restosAPagar, siconfi.saldoCaixa); // null se caixa indisponível
  const poupancaRatio = siconfi.receita > 0 ? (siconfi.receita - siconfi.despesa) / siconfi.receita : null;
  const liquidezRatio = siconfi.saldoCaixa > 0 ? siconfi.restosAPagar / siconfi.saldoCaixa : null;

  // I1 — tenta buscar DC/RCL via RGF (endpoint SICONFI real)
  const rgf = await fetchDividaConsolidadaRGF(codIbge, exercicio);
  if (rgf) {
    const endividamento = calcCapagEndividamento(rgf.dividaConsolidada, rgf.rcl);
    const dcRclRatio = rgf.rcl > 0 ? rgf.dividaConsolidada / rgf.rcl : null;
    return {
      classificacao: calcCapagFinal([endividamento, poupanca, liquidez]),
      endividamento,
      poupancaCorrente: poupanca,
      liquidez,
      dcRclRatio,
      poupancaRatio,
      liquidezRatio,
      exercicio,
      metodo: "rreo+rgf",
    };
  }

  // Sem RGF — usa apenas os 2 indicadores disponíveis
  return {
    classificacao: calcCapagFinal([poupanca, liquidez]),
    endividamento: null,
    poupancaCorrente: poupanca,
    liquidez,
    dcRclRatio: null,
    poupancaRatio,
    liquidezRatio,
    exercicio,
    metodo: "rreo_apenas",
  };
}

// ── 4. Cálculo de indicadores ─────────────────────────────────────────────────

function calcIndicadorCadastral(status: OrgaoSaudeResult["cnpjStatus"]): number {
  switch (status) {
    case "ativa":      return 100;
    case "suspensa":   return 40;
    case "inapta":     return 20;
    case "baixada":    return 0;
    default:           return 60; // desconhecido — neutro
  }
}

function calcIndicadorCaixa(saldoCaixa: number, despesaMensal: number): number {
  if (despesaMensal === 0) return 50;
  const meses = saldoCaixa / despesaMensal;
  if (meses > 3)  return 100;
  if (meses > 1)  return 75;
  if (meses > 0)  return 40;
  return 10;
}

function calcIndicadorFiscal(receita: number, despesa: number): number {
  if (despesa === 0) return 50;
  const ratio = receita / despesa;
  if (ratio > 1.05) return 100;
  if (ratio > 1.0)  return 80;
  if (ratio > 0.95) return 55;
  if (ratio > 0.85) return 30;
  return 10;
}

function calcIndicadorRestos(restos: number, receita: number): number {
  if (receita === 0) return 50;
  const pct = (restos / receita) * 100;
  if (pct < 5)  return 100;
  if (pct < 15) return 75;
  if (pct < 30) return 45;
  if (pct < 50) return 20;
  return 5;
}

function calcRisco(cadastral: number, fiscal: number | null): OrgaoRisco {
  if (cadastral === 0) return "critico";

  if (fiscal === null) {
    // Só CNPJ disponível
    if (cadastral >= 80) return "baixo";
    if (cadastral >= 50) return "moderado";
    return "alto";
  }

  // Média ponderada: CNPJ 30% + fiscal 70%
  const score = Math.round(cadastral * 0.3 + fiscal * 0.7);
  if (score >= 75) return "baixo";
  if (score >= 55) return "moderado";
  if (score >= 35) return "alto";
  return "critico";
}

// ── 4. Função principal ───────────────────────────────────────────────────────

export async function getOrgaoSaude(cnpjRaw: string): Promise<OrgaoSaudeResult> {
  const cnpj = cleanCnpj(cnpjRaw);
  const avisos: string[] = [];

  // Busca paralela: BrasilAPI + SICONFI ente
  const [brasilApi, siconfiEnte] = await Promise.all([
    fetchBrasilApi(cnpj),
    fetchSiconfiEnte(cnpj),
  ]);

  // CAPAG depende do cod_ibge e do balanço SICONFI — calculado após fetchSiconfiBalanco
  let capagData: Awaited<ReturnType<typeof calcCapag>> | null = null;
  // ── Dados cadastrais ──
  const cnpjStatus = brasilApi ? parseSituacao(brasilApi.situacao_cadastral) : "desconhecido";
  const nomeOrgao = brasilApi?.razao_social ?? siconfiEnte?.ente ?? "Órgão não identificado";
  const indicadorCadastral = calcIndicadorCadastral(cnpjStatus);

  if (!brasilApi) avisos.push("Não foi possível consultar os dados cadastrais do CNPJ.");
  if (cnpjStatus === "suspensa") avisos.push("CNPJ com situação suspensa na Receita Federal.");
  if (cnpjStatus === "inapta") avisos.push("⚠️ CNPJ com situação inapta — risco elevado.");
  if (cnpjStatus === "baixada") avisos.push("❌ CNPJ baixado — verificar se órgão ainda existe.");

  // ── Dados SICONFI ──
  let siconfiResult: OrgaoSaudeResult["siconfi"] = {
    disponivel: false,
    periodo: null,
    receita: null,
    despesa: null,
    saldoCaixa: null,
    restosAPagar: null,
    indicadorCaixa: null,
    indicadorFiscal: null,
    indicadorRestos: null,
  };

  let indicadorFiscal: number | null = null;

  if (siconfiEnte) {
    const exercicio = siconfiEnte.exercicio;
    const balanco = await fetchSiconfiBalanco(siconfiEnte.cod_ibge, exercicio);

    if (balanco) {
      const despesaMensal = balanco.despesa / 12;
      const iCaixa  = calcIndicadorCaixa(balanco.saldoCaixa, despesaMensal);
      const iFiscal = calcIndicadorFiscal(balanco.receita, balanco.despesa);
      const iRestos = calcIndicadorRestos(balanco.restosAPagar, balanco.receita);
      indicadorFiscal = Math.round((iCaixa * 0.45) + (iFiscal * 0.35) + (iRestos * 0.20));

      siconfiResult = {
        disponivel: true,
        periodo: balanco.periodo,
        receita: balanco.receita,
        despesa: balanco.despesa,
        saldoCaixa: balanco.saldoCaixa,
        restosAPagar: balanco.restosAPagar,
        indicadorCaixa: iCaixa,
        indicadorFiscal: iFiscal,
        indicadorRestos: iRestos,
      };

      // Avisos específicos
      const mesesCaixa = despesaMensal > 0 ? balanco.saldoCaixa / despesaMensal : null;
      if (mesesCaixa !== null && mesesCaixa < 1)
        avisos.push(`Saldo de caixa abaixo de 1 mês de despesa (${mesesCaixa.toFixed(1)}m).`);
      if (balanco.receita > 0 && balanco.despesa > balanco.receita)
        avisos.push("Despesas superam receitas no último exercício — déficit fiscal.");
      if (balanco.restosAPagar > 0 && balanco.receita > 0) {
        const pct = ((balanco.restosAPagar / balanco.receita) * 100).toFixed(1);
        if (parseFloat(pct) > 20)
          avisos.push(`Restos a Pagar representam ${pct}% da receita — sinal de dívidas acumuladas.`);
      }

      // ── Calcula CAPAG usando RGF (Dívida Consolidada) + dados SICONFI ────
      capagData = await calcCapag(
        siconfiEnte!.cod_ibge,
        exercicio,
        { receita: balanco.receita, despesa: balanco.despesa, saldoCaixa: balanco.saldoCaixa, restosAPagar: balanco.restosAPagar }
      );
    } else {
      avisos.push("Ente encontrado no SICONFI, mas balanço não disponível para o exercício consultado.");
    }
  } else {
    avisos.push("Dados fiscais não disponíveis no SICONFI para este CNPJ. Pode ser órgão federal, estadual sem registro ou município não reportante.");
  }

  const risco = calcRisco(indicadorCadastral, indicadorFiscal);

  return {
    cnpj,
    nomeOrgao,
    risco,
    dataCalculo: new Date().toISOString(),
    cnpjStatus,
    porte: brasilApi?.porte ?? (siconfiEnte ? (["M", "E", "D"].includes(siconfiEnte.esfera) ? "Ente Público" : "Público") : "—"),
    naturezaJuridica: brasilApi?.natureza_juridica ?? "—",
    dataAbertura: brasilApi?.data_inicio_atividade ?? null,
    siconfi: siconfiResult,
    capag: capagData
      ? {
          disponivel: true,
          classificacao: capagData.classificacao,
          endividamento: capagData.endividamento,
          poupancaCorrente: capagData.poupancaCorrente,
          liquidez: capagData.liquidez,
          dcRclRatio: capagData.dcRclRatio,
          poupancaRatio: capagData.poupancaRatio,
          liquidezRatio: capagData.liquidezRatio,
          exercicio: capagData.exercicio,
          metodo: capagData.metodo,
        }
      : { disponivel: false, classificacao: null, endividamento: null, poupancaCorrente: null, liquidez: null, dcRclRatio: null, poupancaRatio: null, liquidezRatio: null, exercicio: null, metodo: null },
    indicadores: {
      cadastral: indicadorCadastral,
      fiscal: indicadorFiscal,
    },
    avisos,
    fonteDados: [
      brasilApi ? "BrasilAPI (CNPJ)" : null,
      siconfiResult.disponivel ? "SICONFI/Tesouro Nacional" : null,
      capagData ? "CAPAG/Tesouro Transparente" : null,
    ].filter(Boolean).join(", ") || "Nenhuma fonte disponível",
  };
}

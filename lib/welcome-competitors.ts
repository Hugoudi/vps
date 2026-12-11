/**
 * Busca concorrentes reais no PNCP — fornecedores que ganharam contratos
 * das MESMAS compras/ATAs onde a empresa do usuário atua.
 *
 * Estratégia:
 *  1. Pega os numeroControlePncpCompra dos contratos da empresa
 *  2. Busca no PNCP Search todos os contratos vinculados a essas compras
 *  3. Para cada contrato encontrado, busca o detail para obter o fornecedor
 *  4. Filtra por fornecedores do mesmo segmento (CNAE ou keywords do objeto)
 *  5. Retorna os top concorrentes
 */

import { getCnaeKeywords } from "@/lib/cnae-keywords";

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_V1 = "https://pncp.gov.br/api/pncp/v1";

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

async function fetchWithRetry(url: string, retries = 4, timeoutMs = 30000): Promise<any | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429) { await sleep(5000 * (attempt + 1)); continue; }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      if (attempt === retries) return null;
      await sleep(3000 * (attempt + 1));
    }
  }
  return null;
}

/**
 * Busca o detail de um contrato para obter o fornecedor.
 * Formato numeroControlePNCP: "CNPJ-TIPO-SEQ/ANO" (ex: "22855142000173-2-000540/2025")
 */
async function fetchContratoDetail(numeroControlePNCP: string): Promise<{ cnpjFornecedor?: string; nomeFornecedor?: string; cnaeFornecedor?: string } | null> {
  const m = numeroControlePNCP.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const [, cnpj, seq, ano] = m;
  const url = `${PNCP_V1}/orgaos/${cnpj}/contratos/${ano}/${parseInt(seq, 10)}`;
  const j = await fetchWithRetry(url);
  if (!j) return null;
  return {
    cnpjFornecedor: j.cnpjFornecedor ?? j.cnpjFornecedorContrato ?? j.niFornecedor,
    nomeFornecedor: j.nomeRazaoSocialFornecedor ?? j.razaoSocialFornecedor,
    cnaeFornecedor: j.cnaeFornecedor,
  };
}

/**
 * Verifica se um fornecedor é do mesmo segmento da empresa do usuário.
 * Usa CNAE + keywords do objeto do contrato.
 */
function isSameSegment(
  nomeFornecedor: string,
  objeto: string,
  cnaeFornecedor: string | undefined,
  empresaCnae: string | undefined,
  segmentKeywords: string[],
): boolean {
  // 1. Mesmo CNAE (4 dígitos)
  if (empresaCnae && cnaeFornecedor) {
    if (cnaeFornecedor.substring(0, 4) === empresaCnae.substring(0, 4)) return true;
    // Mesma divisão (2 dígitos) — mesmo setor
    if (cnaeFornecedor.substring(0, 2) === empresaCnae.substring(0, 2)) return true;
  }

  // 2. Keywords do segmento no nome do fornecedor ou objeto
  const text = (nomeFornecedor + " " + objeto).toLowerCase();
  for (const kw of segmentKeywords) {
    if (text.includes(kw.toLowerCase())) return true;
  }

  return false;
}

/**
 * Função principal: busca concorrentes reais no PNCP.
 * @param comprasKeys Lista de numeroControlePncpCompra dos contratos da empresa
 * @param empresaCnpj CNPJ da empresa do usuário (para excluir)
 * @param empresaCnae CNAE da empresa (para filtrar por segmento)
 * @param logFn Função de log opcional
 */
export async function fetchCompetitorsFromPNCP(
  comprasKeys: string[],
  empresaCnpj: string,
  empresaCnae?: string,
  logFn?: (msg: string) => void,
): Promise<Array<{ cnpj: string; nome: string; contratos: number; cnae?: string; orgaos: string[] }>> {
  if (comprasKeys.length === 0) {
    logFn?.("Sem compras para buscar concorrentes");
    return [];
  }

  // Keywords do segmento da empresa (baseado no CNAE)
  const segmentKeywords = getCnaeKeywords(empresaCnae ?? null);
  logFn?.(`Buscando concorrentes em ${comprasKeys.length} compras/ATAs...${empresaCnae ? ` (CNAE ${empresaCnae})` : ""}`);

  // 1. Busca todos os contratos vinculados a essas compras no PNCP Search
  const allContratos: any[] = [];
  for (const compra of comprasKeys.slice(0, 10)) {
    const params = new URLSearchParams({
      q: compra,
      tipos_documento: "contrato",
      ordenacao: "-data",
      pagina: "1",
      tam_pagina: "50",
    });
    const j = await fetchWithRetry(`${PNCP_SEARCH}?${params}`);
    if (j?.items) {
      // Filtra apenas contratos (tipo 2), não a compra em si
      const contratos = j.items.filter((it: any) =>
        it.numero_controle_pncp?.includes("-2-")
      );
      allContratos.push(...contratos);
      logFn?.(`  ${compra.substring(0, 30)}... → ${contratos.length} contratos`);
    }
    await sleep(1500); // Evita rate limit
  }

  if (allContratos.length === 0) {
    logFn?.("Nenhum contrato concorrente encontrado");
    return [];
  }

  // 2. Busca o detail de cada contrato (em batches) para obter o fornecedor
  logFn?.(`Buscando fornecedores de ${allContratos.length} contratos...`);
  const competitorMap = new Map<string, { nome: string; contratos: number; cnae?: string; orgaos: Set<string> }>();

  const BATCH = 3;
  for (let i = 0; i < allContratos.length; i += BATCH) {
    const batch = allContratos.slice(i, i + BATCH);
    const details = await Promise.allSettled(
      batch.map(async (item) => {
        const ncp = item.numero_controle_pncp;
        if (!ncp) return null;
        const detail = await fetchContratoDetail(ncp);
        if (!detail?.cnpjFornecedor || detail.cnpjFornecedor === empresaCnpj) return null;
        return { ...detail, orgaoNome: item.orgao_nome, objeto: item.description };
      }),
    );

    for (const r of details) {
      if (r.status !== "fulfilled" || !r.value) continue;
      const { cnpjFornecedor, nomeFornecedor, cnaeFornecedor, orgaoNome, objeto } = r.value;

      // Filtra por mesmo segmento (CNAE ou keywords)
      const sameSegment = isSameSegment(
        nomeFornecedor || "",
        objeto || "",
        cnaeFornecedor,
        empresaCnae,
        segmentKeywords,
      );

      // Se não tem CNAE nem keywords, aceita todos (não filtra)
      if (empresaCnae && segmentKeywords.length > 0 && !sameSegment) continue;

      const existing = competitorMap.get(cnpjFornecedor!);
      if (existing) {
        existing.contratos++;
        if (orgaoNome) existing.orgaos.add(orgaoNome);
      } else {
        competitorMap.set(cnpjFornecedor!, {
          nome: nomeFornecedor || cnpjFornecedor!,
          contratos: 1,
          cnae: cnaeFornecedor ?? undefined,
          orgaos: new Set(orgaoNome ? [orgaoNome] : []),
        });
      }
    }
    await sleep(2000); // Evita rate limit entre batches
  }

  const concorrentes = Array.from(competitorMap.entries())
    .map(([cnpj, { nome, contratos, cnae, orgaos }]) => ({
      cnpj, nome, contratos, cnae, orgaos: Array.from(orgaos).slice(0, 3),
    }))
    .sort((a, b) => b.contratos - a.contratos)
    .slice(0, 10);

  logFn?.(`${concorrentes.length} concorrentes do mesmo segmento encontrados`);
  return concorrentes;
}

/**
 * Enriquecimento de CNPJ com dados de contato (email, telefone, etc.)
 *
 * Fontes tentadas em ordem:
 *  1. publica.cnpj.ws       — dados mais completos (email do estabelecimento)
 *  2. receitaws.com.br      — fallback
 *  3. minhareceita.org      — outra API gratuita com email
 *  4. cnpj.biz              — scraping HTML como último recurso
 *
 * Fonte extra (por contrato):
 *  5. PDF do PNCP           — extrai email do fornecedor direto do arquivo do contrato
 *                             (email de licitação, geralmente diferente do Receita Federal)
 */

export type EnrichResult = {
  email:         string | null;
  telefone:      string | null;
  nomeFantasia:  string | null;
  porte:         string | null;
  cnae:          string | null;
  cnaeDescricao: string | null;
  dataAbertura:  string | null;
};

const DELAY_MS = 1500; // cnpja.com limita ~5 req/min; 1.5s entre chamadas
const MAX_RETRIES = 3;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithRetry(url: string, options: RequestInit, retries = MAX_RETRIES): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    const res = await fetch(url, options);
    if (res.status !== 429) return res;
    // Rate limited — espera com exponential backoff
    await sleep(DELAY_MS * (i + 1) * 2);
  }
  return fetch(url, options); // última tentativa
}

/** open.cnpja.com — API moderna, estruturada, sem auth, sem rate-limit agressivo */
async function tryCnpjA(cnpj: string): Promise<EnrichResult | null> {
  try {
    const res = await fetchWithRetry(`https://open.cnpja.com/office/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json();

    const email    = d.emails?.[0]?.address || null;
    const phone    = d.phones?.[0];
    const telefone = phone ? `(${phone.area}) ${phone.number}` : null;

    return {
      email,
      telefone,
      nomeFantasia:  d.alias                              || null,
      porte:         d.company?.size?.description         || null,
      cnae:          d.mainActivity?.id?.toString()       || null,
      cnaeDescricao: d.mainActivity?.text                 || null,
      dataAbertura:  d.founded                            || null,
    };
  } catch {
    return null;
  }
}

/** publica.cnpj.ws — retorna email do estabelecimento (mais completo que ReceitaWS) */
async function tryCnpjWS(cnpj: string): Promise<EnrichResult | null> {
  try {
    const res = await fetchWithRetry(`https://publica.cnpj.ws/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json();
    const est = d.estabelecimento;
    if (!est) return null;

    const ddd      = est.ddd1 ?? "";
    const tel      = est.telefone1 ?? "";
    const telefone = ddd && tel ? `(${ddd}) ${tel}` : (tel || null);

    return {
      email:         est.email                               || null,
      telefone:      telefone                                || null,
      nomeFantasia:  est.nome_fantasia                       || null,
      porte:         d.porte?.descricao                      || null,
      cnae:          est.atividade_principal?.id             || null,
      cnaeDescricao: est.atividade_principal?.descricao      || null,
      dataAbertura:  est.data_inicio_atividade               || null,
    };
  } catch {
    return null;
  }
}

/** receitaws.com.br — fonte secundária */
async function tryReceitaWS(cnpj: string): Promise<EnrichResult | null> {
  try {
    const res = await fetchWithRetry(`https://receitaws.com.br/v1/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json();
    if (d.status === "ERROR") return null;
    return {
      email:         d.email                                 || null,
      telefone:      d.telefone                              || null,
      nomeFantasia:  d.fantasia                              || null,
      porte:         d.porte                                 || null,
      cnae:          d.atividade_principal?.[0]?.code        || null,
      cnaeDescricao: d.atividade_principal?.[0]?.text        || null,
      dataAbertura:  d.abertura                              || null,
    };
  } catch {
    return null;
  }
}

/** minhareceita.org — fonte terciária (outra API gratuita) */
async function tryMinhaReceita(cnpj: string): Promise<EnrichResult | null> {
  try {
    const res = await fetchWithRetry(`https://minhareceita.org/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json();
    if (d.error) return null;
    return {
      email:         d.email                        || null,
      telefone:      d.telefone                     || null,
      nomeFantasia:  d.nome_fantasia                || null,
      porte:         d.porte                        || null,
      cnae:          d.cnae_fiscal?.codigo          || null,
      cnaeDescricao: d.cnae_fiscal?.descricao       || null,
      dataAbertura:  d.data_abertura                || null,
    };
  } catch {
    return null;
  }
}

/** brasilapi.com.br — API pública brasileira, sem rate-limit agressivo */
async function tryBrasilAPI(cnpj: string): Promise<EnrichResult | null> {
  try {
    const res = await fetchWithRetry(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json();
    if (d.message) return null;
    const ddd = d.ddd_telefone_1?.slice(0, 2) ?? "";
    const tel = d.ddd_telefone_1?.slice(2) ?? "";
    return {
      email:         d.email                                     || null,
      telefone:      ddd && tel ? `(${ddd}) ${tel}` : null,
      nomeFantasia:  d.nome_fantasia                             || null,
      porte:         d.porte                                     || null,
      cnae:          d.cnae_fiscal?.toString()                   || null,
      cnaeDescricao: d.cnae_fiscal_descricao                     || null,
      dataAbertura:  d.data_abertura                             || null,
    };
  } catch {
    return null;
  }
}

/** cnpj.biz — scraping HTML como último recurso */
async function tryCnpjBizHtml(cnpj: string): Promise<EnrichResult | null> {
  try {
    const res = await fetchWithRetry(`https://cnpj.biz/${cnpj}`, {
      headers: {
        Accept: "text/html",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
      signal: AbortSignal.timeout(4000), // 4s para ser rápido
    });
    if (!res.ok) return null;
    const html = await res.text();

    // Procura email na classe email-revealed
    const revealedMatch = html.match(/class="[^"]*email-revealed[^"]*"[^>]*>([^<]+@[^<]+)</i);
    if (revealedMatch) {
      return {
        email:         revealedMatch[1].trim().toLowerCase(),
        telefone:      null,
        nomeFantasia:  null,
        porte:         null,
        cnae:          null,
        cnaeDescricao: null,
        dataAbertura:  null,
      };
    }

    // Fallback: mailto links
    const mailtoMatch = html.match(/mailto:([^"]+@[^"]+)"/);
    if (mailtoMatch) {
      return {
        email:         decodeURIComponent(mailtoMatch[1]).toLowerCase(),
        telefone:      null,
        nomeFantasia:  null,
        porte:         null,
        cnae:          null,
        cnaeDescricao: null,
        dataAbertura:  null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 5 fontes confirmadas com 5s entre tentativas para evitar rate limit.
 * sourceIndex rotaciona a fonte primária entre os CNPJs do batch.
 * brasilapi e minhareceita foram adicionadas depois — espelhos da Receita
 * sem auth que sobem a cobertura de email quando as 3 primeiras falham.
 */
export async function enrichCnpj(cnpj: string, sourceIndex = 0): Promise<EnrichResult | null> {
  const fontes = [tryCnpjA, tryCnpjWS, tryReceitaWS, tryMinhaReceita, tryBrasilAPI];
  const N = fontes.length;
  const seq = Array.from({ length: N }, (_, i) => (sourceIndex + i) % N);
  const results: (EnrichResult | null)[] = [];

  for (let s = 0; s < seq.length; s++) {
    const res = await fontes[seq[s]](cnpj);
    results.push(res);
    if (res?.email) return res;
    if (s < seq.length - 1) await sleep(5000); // 5s entre fontes (necessário para 92% cobertura)
  }

  return results.reduce<EnrichResult>((acc, r) => ({
    email:         acc.email         ?? r?.email         ?? null,
    telefone:      acc.telefone      ?? r?.telefone      ?? null,
    nomeFantasia:  acc.nomeFantasia  ?? r?.nomeFantasia  ?? null,
    porte:         acc.porte         ?? r?.porte         ?? null,
    cnae:          acc.cnae          ?? r?.cnae          ?? null,
    cnaeDescricao: acc.cnaeDescricao ?? r?.cnaeDescricao ?? null,
    dataAbertura:  acc.dataAbertura  ?? r?.dataAbertura  ?? null,
  }), { email: null, telefone: null, nomeFantasia: null, porte: null, cnae: null, cnaeDescricao: null, dataAbertura: null });
}

// ── Regex para encontrar emails em texto ──────────────────────────────────────
const EMAIL_RE = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-z]{2,6}/g;

export type PncpPdfExtract = {
  email: string | null;
  tipoDocumento: string | null;     // "ATA" | "CONTRATO" | "AF" | "EMPENHO" | "OS"
  numeroDocumento: string | null;    // número do contrato/AF/empenho
  vigenciaInicio: string | null;
  vigenciaFim: string | null;
  itens: Array<{ num: string; descricao: string; valor?: number }>;
};

/**
 * Extrai dados estruturados de um PDF de contrato do PNCP.
 *
 * Detecta o tipo de documento (ATA, Contrato, AF, Empenho, OS),
 * extrai email do fornecedor, número do documento, vigência e tenta
 * capturar itens/serviços descritos no texto.
 */
export async function extractPncpPdfData(
  numeroControlePNCP: string,
  cnpjFornecedor?: string | null,
): Promise<PncpPdfExtract> {
  const empty: PncpPdfExtract = {
    email: null, tipoDocumento: null, numeroDocumento: null,
    vigenciaInicio: null, vigenciaFim: null, itens: [],
  };

  try {
    const m = numeroControlePNCP.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
    // Chave de ata (sync-atas): "{cnpj}-1-{seqCompra}/{ano}-{seqAta}-{cnpjForn}"
    // — ou a forma crua "{cnpj}-1-{seqCompra}/{ano}-{seqAta}"
    const mAta = numeroControlePNCP.match(/^(\d{14})-\d+-(\d+)\/(\d{4})-(\d+)(?:-\d{14})?$/);
    if (!m && !mAta) return empty;

    // 1. Lista arquivos — endpoint difere por tipo de documento
    const listaUrl = m
      ? `https://pncp.gov.br/api/pncp/v1/orgaos/${m[1]}/contratos/${m[3]}/${parseInt(m[2], 10)}/arquivos`
      : `https://pncp.gov.br/api/pncp/v1/orgaos/${mAta![1]}/compras/${mAta![3]}/${parseInt(mAta![2], 10)}/atas/${parseInt(mAta![4], 10)}/arquivos`;
    const listaRes = await fetch(listaUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!listaRes.ok) return empty;
    const arquivos: any[] = await listaRes.json();
    if (!arquivos?.length) return empty;

    // 2. Baixa o primeiro PDF
    const pdfUrl = arquivos[0].url ?? arquivos[0].uri;
    if (!pdfUrl) return empty;

    const pdfRes = await fetch(pdfUrl, { signal: AbortSignal.timeout(15000) });
    if (!pdfRes.ok) return empty;
    const ct = pdfRes.headers.get("content-type") ?? "";
    if (!ct.includes("pdf") && !ct.includes("octet")) return empty;

    const buf = Buffer.from(await pdfRes.arrayBuffer());

    // 3. Parseia PDF
    // @ts-ignore – pdf-parse não exporta tipos para o módulo interno
    const pdfParse = ((await import("pdf-parse/lib/pdf-parse.js")) as any).default as (buf: Buffer) => Promise<{ text: string }>;
    // pdf.js (interno do pdf-parse) emite warnings de fonte via console.log
    // que não respeitam verbosity — suprime só durante o parse
    const isPdfNoise = (args: unknown[]) => String(args[0] ?? "").startsWith("Warning:");
    const origLog = console.log, origWarn = console.warn;
    console.log = (...a: unknown[]) => { if (!isPdfNoise(a)) origLog.apply(console, a); };
    console.warn = (...a: unknown[]) => { if (!isPdfNoise(a)) origWarn.apply(console, a); };
    let text: string;
    try {
      text = (await pdfParse(buf)).text;
    } finally {
      console.log = origLog;
      console.warn = origWarn;
    }
    const txtL = text.toLowerCase();

    // ── A) Detecta tipo de documento ────────────────────────────────────
    const tipoDocumento =
      txtL.includes("ata de registro de preços") ? "ATA" :
      txtL.includes("autorização de fornecimento") || txtL.includes("autorização de compra") || txtL.includes("autorizacao de fornecimento") ? "AF" :
      txtL.includes("nota de empenho") || txtL.includes("nota fiscal") ? "EMPENHO" :
      txtL.includes("ordem de serviço") || txtL.includes("ordem de servico") ? "OS" :
      txtL.includes("contrato") ? "CONTRATO" :
      "DESCONHECIDO";

    // ── B) Extrai número do documento ────────────────────────────────────
    const numDocMatch =
      text.match(/(?:Contrato|CONTRATO)\s*n?[º°]?\s*([\d\/\-]+)/i)?.[1] ??
      text.match(/(?:AF|Autorização)\s*n?[º°]?\s*([\d\/\-]+)/i)?.[1] ??
      text.match(/(?:Empenho|EMPENHO)\s*n?[º°]?\s*([\d\/\-]+)/i)?.[1] ??
      text.match(/(?:OS|Ordem)\s*n?[º°]?\s*([\d\/\-]+)/i)?.[1] ??
      null;

    // ── C) Extrai vigência ───────────────────────────────────────────────
    const vigMatch = text.match(/vigência\s*:?\s*(\d{2}\/\d{2}\/\d{4})\s*(?:a|até|–|-)\s*(\d{2}\/\d{2}\/\d{4})/i);
    const vigenciaInicio = vigMatch?.[1] ?? null;
    const vigenciaFim    = vigMatch?.[2] ?? null;

    // ── D) Extrai email do fornecedor ────────────────────────────────────
    let email: string | null = null;

    const isGov = (e: string) =>
      e.endsWith(".gov.br") || e.includes("noreply") || e.includes("no-reply");

    const emailsRaw = [...text.matchAll(EMAIL_RE)].map((m) => m[0]);
    const emailsFornecedor = emailsRaw.filter((e) => !isGov(e));

    // Helper: retorna o primeiro email não-gov num trecho de texto
    const firstNonGov = (trecho: string): string | null =>
      [...trecho.matchAll(EMAIL_RE)].map((m) => m[0]).find((e) => !isGov(e)) ?? null;

    // 1) Procura explicitamente por "e-mail:" ou "email:" próximo a "CONTRATAD"
    //    Formato comum: "CONTRATADA: ... E-mail: fornecedor@empresa.com.br ..."
    const contratadaRe = /CONTRATAD[AO]\s*:/i;
    const contratadaMatch = contratadaRe.exec(text);
    if (contratadaMatch) {
      // janela de até 2000 chars após o label CONTRATADA
      const trecho = text.slice(contratadaMatch.index, contratadaMatch.index + 2000);
      // busca label "e-mail:" ou "email:" dentro do trecho
      const emailLabelRe = /e[\s-]?mail\s*:?\s*([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-z]{2,6})/i;
      const labelMatch = emailLabelRe.exec(trecho);
      if (labelMatch && !isGov(labelMatch[1])) {
        email = labelMatch[1].trim().toLowerCase();
      }
      if (!email) {
        email = firstNonGov(trecho);
      }
    }

    // 2) Busca próxima ao CNPJ do fornecedor (todas as ocorrências, janela ±1500)
    if (!email && cnpjFornecedor) {
      const cnpjFmt    = cnpjFornecedor.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
      const cnpjPlain  = cnpjFornecedor.replace(/\D/g, "");
      for (const needle of [cnpjFmt, cnpjPlain]) {
        let idx = text.indexOf(needle);
        while (idx !== -1 && !email) {
          const inicio = Math.max(0, idx - 400);
          const trecho = text.slice(inicio, idx + 1500);
          email = firstNonGov(trecho);
          idx = text.indexOf(needle, idx + needle.length);
        }
        if (email) break;
      }
    }

    // 3) Busca por label "Dados do Fornecedor" ou "Dados da Contratada"
    if (!email) {
      for (const label of ["Dados do Fornecedor", "Dados da Contratada", "Dados do Contratado"]) {
        const idx = text.indexOf(label);
        if (idx !== -1) {
          email = firstNonGov(text.slice(idx, idx + 1200));
          if (email) break;
        }
      }
    }

    // 4) Busca por label "e-mail:" ou "email:" em qualquer lugar do documento
    //    Pega todas as ocorrências e escolhe a primeira que não seja gov.br
    if (!email) {
      const emailLabelGlobal = /e[\s-]?mail\s*:?\s*([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-z]{2,6})/gi;
      for (const m of text.matchAll(emailLabelGlobal)) {
        if (!isGov(m[1])) { email = m[1].trim().toLowerCase(); break; }
      }
    }

    // 5) Último recurso: primeiro email não-gov no documento inteiro
    if (!email && emailsFornecedor.length) {
      email = emailsFornecedor[0];
    }

    // ── E) Tenta extrair itens ───────────────────────────────────────────
    const itens: PncpPdfExtract["itens"] = [];
    // Estratégia: procura "Item" seguido de número e descrição
    // Usa [\s\S] em vez de . com flag s para compatibilidade
    const itemRe = /(?:ITEM|Item)\s*N?[º°]?\s*(\d+)\s*[\-\.]?\s*([\s\S]+?)(?=\s*(?:ITEM|Item)\s*N?[º°]?\s*\d+|\s*Valor\s*Total|\s*CL[ÁA]USULA|\s*Total|$)/gi;
    let match;
    while ((match = itemRe.exec(text)) !== null && itens.length < 20) {
      const desc = match[2].replace(/\s+/g, " ").trim();
      if (desc.length > 10) {
        itens.push({ num: match[1], descricao: desc.slice(0, 300) });
      }
    }

    return {
      email,
      tipoDocumento,
      numeroDocumento: numDocMatch,
      vigenciaInicio,
      vigenciaFim,
      itens,
    };
  } catch {
    return empty;
  }
}

/**
 * @deprecated Use extractPncpPdfData() que retorna dados completos.
 * Mantido para compatibilidade com código existente.
 */
export async function extractEmailFromPncpPdf(
  numeroControlePNCP: string,
  cnpjFornecedor?: string | null,
): Promise<string | null> {
  const dados = await extractPncpPdfData(numeroControlePNCP, cnpjFornecedor);
  return dados.email;
}

/**
 * Busca itens da compra associada a um contrato via API do PNCP.
 *
 * Parseia numeroControlePncpCompra (ex: "12075748000132-1-000108/2025")
 * para montar a URL correta: /orgaos/{cnpj}/compras/{ano}/{seq}/itens
 */
export async function fetchPncpCompraItens(
  numeroControlePncpCompra: string,
): Promise<Array<{
  numeroItem: number;
  descricao: string;
  materialOuServico: string;
  valorUnitarioEstimado: number;
  valorTotal: number;
  quantidade: number;
  unidadeMedida: string;
}> | null> {
  try {
    const m = numeroControlePncpCompra.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
    if (!m) return null;
    const orgCnpj = m[1];
    const seq     = parseInt(m[2], 10);
    const ano     = parseInt(m[3], 10);

    const url = `https://pncp.gov.br/api/pncp/v1/orgaos/${orgCnpj}/compras/${ano}/${seq}/itens`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const arr = Array.isArray(data) ? data : (data?.data ?? []);
    if (!arr.length) return null;

    return arr.map((item: any) => ({
      numeroItem:          item.numeroItem          ?? 0,
      descricao:           item.descricao           ?? "",
      materialOuServico:   item.materialOuServico   ?? "",
      valorUnitarioEstimado: item.valorUnitarioEstimado ?? 0,
      valorTotal:          item.valorTotal          ?? 0,
      quantidade:          item.quantidade          ?? 0,
      unidadeMedida:       item.unidadeMedida       ?? "",
    }));
  } catch {
    return null;
  }
}

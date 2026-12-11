/**
 * GET /api/market-price/by-region?produto=notebook&uf=SP
 *
 * Heatmap de preços UNITÁRIOS por UF.
 * Fonte: PNCP Search API (contratos homologados) + endpoint de itens
 * → usa valorUnitarioHomologado real por item, igual ao Benchmark.
 *
 * Requer: produto (mín 3 chars)
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { getPncpCache, setPncpCache, byRegionCacheKey } from "@/lib/pncp-cache";

export const runtime = "nodejs";
export const maxDuration = 300;

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_API    = "https://pncp.gov.br/api/pncp/v1";

function normalizeText(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

const MARCAS_CONHECIDAS = [
  "Dell", "HP", "Hewlett-Packard", "Lenovo", "IBM", "Asus", "Acer", "Samsung",
  "LG", "Sony", "Apple", "Microsoft", "Intel", "AMD", "Nvidia", "Cisco",
  "Arno", "Philips", "Britânia", "Electrolux", "Consul", "Brastemp",
  "Fiat", "Volkswagen", "VW", "Chevrolet", "GM", "Ford", "Toyota", "Honda",
  "Hyundai", "Renault", "Nissan", "Mitsubishi", "Mercedes-Benz", "Volvo",
  "Scania", "Iveco", "MAN", "Marcopolo", "Caio", "Mascarello", "Neobus",
  "Toshiba", "Epson", "Canon", "Xerox", "Lexmark", "Brother", "Ricoh",
  "OKI", "Panasonic", "Sharp", "Kyocera", "Pantum", "Elgin",
  "Razer", "Logitech", "Kingston", "Corsair", "Seagate", "Western Digital",
  "WD", "ADATA", "Crucial", "HyperX", "SteelSeries", "BenQ", "ViewSonic",
  "Positivo", "CCE", "Semp", "Gradiente", "Multilaser", "PCWare",
  "WEG", "Schneider", "Siemens", "ABB", "Legrand", "Steck", "Tramontina",
  "Stanley", "Bosch", "Makita", "DeWalt", "Black+Decker", "Lavor",
  "Supermicro", "ASRock", "Gigabyte", "MSI", "EVGA", "Zotac", "Biostar",
  "Pny", "Galax", "Inno3D", "Gainward", "Palit", "Sapphire", "PowerColor",
  "XFX", "His", "Club3D", "VisonTek", "HPE", "Hewlett Packard Enterprise",
  "Oracle", "Qualcomm", "Broadcom", "Marvell", "Micron", "SK Hynix",
  "TeamGroup", "Silicon Power", "Patriot", "G.Skill", "OCZ", "PNY",
  "Aruba", "Juniper", "Fortinet", "Palo Alto", "F5", "Check Point",
  "SonicWall", "WatchGuard", "Ubiquiti", "TP-Link", "D-Link", "Netgear",
  "Linksys", "MikroTik", "Huawei", "ZTE", "Ericsson", "Nokia",
  "Supermicro", "Tyan", "Quanta", "Foxconn", "Pegatron", "Wistron",
];

const MODELOS_REJEITADOS = new Set([
  "LASER","MODELO","MODELOS","TIPO","CARTUCHO","COMPATIVEL","COMPATÍVEL","ORIGINAL","COR",
  "PRETO","AZUL","AMARELO","ROSA","COLOR","MULTIFUNCIONAL","IMPRESSORA","IMPRESSÃO",
  "COPIADORA","SCANNER","DIGITALIZAÇÃO","FAX","MONOCR","MULTI-FUN","COMUM","PADRÃO","NOVO",
  "ANTIGO","LINHA","PRODUÇÃO","EM","USO","PARA","DE","E","COM","SEM","NÃO","MÍNIMA",
  "ESPECIFICAÇÃO","UTILIZADO","NAS","DAS","DOS","REFERÊNCIA","REF","ITEM","ITEMS","LOTE",
  "KIT","UNIDADE","PEÇA","ANO","MES","DIA","POLEGADAS","POL","PRETO","BRANCO","VERMELHO",
  "VERDE","AMARELO","AZUL","ROSA","CIANO","MAGENTA","MULTICOR","CORES","COLORIDO",
  "MONOCROM","MONOCROMÁTICA","SIMPLES","MONO","MULTIFUN","MULTI-FUNÇÕES","MULTIFUNÇÃO","MULTI-FUNÇÃO",
]);

function modeloValido(modelo: string): boolean {
  const palavras = modelo.toUpperCase().split(/\s+/);
  return !palavras.some(p => MODELOS_REJEITADOS.has(p));
}

function extrairMarcaModelo(descricao: string): { marca: string | null; modelo: string | null } {
  const texto = descricao.toUpperCase();
  let marca: string | null = null;
  let modelo: string | null = null;

  // 1. Tenta extrair MARCA explícita: "marca: INTEL", "fabricante: Dell", "montadora: Ford"
  const marcaExplicita = descricao.match(/(?:marca|fabricante|montadora|brand)[\s:;]+([A-Za-z][A-Za-z0-9\s\-+&\.]+?)(?:[,;]|\s+modelo|\s+tipo|\s+capacidade|\s+especificacao|\s+processador|\s+memoria|\s+armazenamento|\n|$)/i);
  if (marcaExplicita) {
    const candidato = marcaExplicita[1].trim();
    if (candidato.length >= 2 && candidato.length <= 40) {
      // Verifica se é uma marca conhecida
      for (const m of MARCAS_CONHECIDAS) {
        const regex = new RegExp(`\\b${m.replace(/[-+]/g, '[-+]?')}\\b`, 'i');
        if (regex.test(candidato)) { marca = m; break; }
      }
      // Se não é marca conhecida mas parece uma marca (palavra capitalizada)
      if (!marca && /^[A-Z][A-Za-z0-9\s\-+&\.]+$/.test(candidato) && !/\b(servidor|computador|desktop|notebook|impressora|tablet|celular|telefone|veiculo|automovel|camioneta|caminhao|onibus)\b/i.test(candidato)) {
        marca = candidato;
      }
    }
  }

  // 2. Tenta extrair MODELO explícito: "modelo: I7-14700", "modelo(s): ThinkPad T480"
  const modeloExplicito = descricao.match(/(?:modelo|modelos)[\s:;]+([A-Za-z0-9][A-Za-z0-9\s\-+/\.]+?)(?:[,;]|\s+marca|\s+fabricante|\s+especificacao|\s+processador|\s+memoria|\s+armazenamento|\n|$)/i);
  if (modeloExplicito) {
    const candidato = modeloExplicito[1].trim();
    if (candidato.length >= 2 && candidato.length <= 40 && modeloValido(candidato) && !/^\d+$/.test(candidato)) {
      modelo = candidato;
    }
  }

  // 3. Se não achou marca explícita, procura marca conhecida no texto
  if (!marca) {
    for (const m of MARCAS_CONHECIDAS) {
      const regex = new RegExp(`\\b${m.replace(/[-+]/g, '[-+]?')}\\b`, 'i');
      if (regex.test(texto)) { marca = m; break; }
    }
  }

  // 4. Se não achou modelo explícito mas tem marca, tenta extrair modelo após a marca
  if (!modelo && marca) {
    const regexMarca = new RegExp(`${marca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+([A-Z][A-Z0-9]*(?:[-/][A-Z0-9]+)*(?:\\s+[A-Z0-9]+(?:[-/][A-Z0-9]+)*)?)`, 'i');
    const match = descricao.match(regexMarca);
    if (match) {
      const candidato = match[1].trim().replace(/[,;\.]$/, '');
      if (candidato.length >= 2 && !/^\d+$/.test(candidato) && modeloValido(candidato)) modelo = candidato;
    }
  }

  // 5. Fallback genérico para modelo
  if (!modelo) {
    const padraoModelo = /\b([A-Z][A-Z0-9]*(?:\s+[A-Z][A-Z0-9]*)*(?:\s+\d+[A-Z]?(?:\s*[-/]\s*\d+)?))\b/i;
    const matchModelo = descricao.match(padraoModelo);
    if (matchModelo) {
      const candidato = matchModelo[1].trim();
      if (candidato.length >= 4 && !/\b(ano|dia|mes|unid|peca|item|lote|kit|ano|cor|tipo)\b/i.test(candidato) && modeloValido(candidato)) {
        modelo = candidato;
      }
    }
  }

  return { marca, modelo };
}

function parseSpecs(desc: string): Record<string, string> {
  const d = desc.toUpperCase();
  const specs: Record<string, string> = {};

  // Processador
  const cpu = d.match(/(?:INTEL\s+)?CORE\s+(I[3579][-\s]\d{4,5}[A-Z]*|I[3579])\s*(?:\d+[AªA]?\s*GER[AÇ])/i)
    || d.match(/(I[3579][-\s]\d{4,5}[A-Z]*)/i)
    || d.match(/(RYZEN\s+[3579](?:\s+\d{4}[A-Z]*)?)/i)
    || d.match(/(CELERON|PENTIUM|ATOM|M[123]\s+\d{3})/i)
    || d.match(/PROCESSADOR[:\s]+([^,\n]{5,40})/i);
  if (cpu) specs["Processador"] = cpu[1].trim();

  // Memória RAM
  const ram = d.match(/(\d+\s*GB)[,\s]+(?:DDR[345]|RAM|MEMORIA|MEMÓRIA)/i)
    || d.match(/(?:MEMORIA|MEMÓRIA|RAM)[:\s]+(\d+\s*GB)/i)
    || d.match(/(\d+GB)\s+DDR[345]/i);
  if (ram) specs["Memória RAM"] = ram[1].trim();

  // Armazenamento
  const ssd = d.match(/SSD[:\s]+(\d+\s*(?:GB|TB))/i) || d.match(/(\d+\s*(?:GB|TB))\s+(?:SSD|M\.?2|NVME)/i);
  const hd = !ssd && (d.match(/HD[:\s]+(\d+\s*(?:GB|TB))/i) || d.match(/(\d+\s*(?:GB|TB))\s+(?:HD|HDD|SATA)/i));
  if (ssd) specs["Armazenamento"] = `SSD ${ssd[1].trim()}`;
  else if (hd) specs["Armazenamento"] = `HD ${hd[1].trim()}`;

  // Tela
  const tela = d.match(/TELA[:\s]+(\d+(?:[.,]\d+)?(?:\s*POL|\s*"|"))/i)
    || d.match(/(\d+(?:[.,]\d+)?\s*(?:POL|\"|POLEGADAS))/i);
  if (tela) specs["Tela"] = tela[1].trim().replace('"', '"');

  // Sistema Operacional
  if (/WINDOWS\s+11/.test(d)) specs["SO"] = "Windows 11";
  else if (/WINDOWS\s+10/.test(d)) specs["SO"] = "Windows 10";
  else if (/LINUX/.test(d)) specs["SO"] = "Linux";
  else if (/MACOS|MAC OS/.test(d)) specs["SO"] = "macOS";

  // GPU
  const gpu = d.match(/(?:NVIDIA|AMD|RADEON|GEFORCE)\s+([A-Z0-9\s]{3,20})/i);
  if (gpu) specs["GPU"] = gpu[0].trim().slice(0, 30);

  return specs;
}

function parseNumeroControle(ctrl: string): { cnpj: string; ano: number; seq: number } | null {
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: parseInt(m[2], 10), ano: parseInt(m[3], 10) };
}

async function searchContratos(termo: string, pagina: number, tamPagina = 200): Promise<{ items: any[]; total: number }> {
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const params = new URLSearchParams({
        q: termo, tipos_documento: "edital", ordenacao: "-data",
        pagina: String(pagina), tam_pagina: String(tamPagina),
      });
      const res = await fetch(`${PNCP_SEARCH}?${params}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        if (tentativa < 3) { await new Promise(r => setTimeout(r, 1000 * tentativa)); continue; }
        return { items: [], total: 0 };
      }
      const j = await res.json().catch(() => null);
      return { items: j?.items ?? [], total: j?.total ?? 0 };
    } catch {
      if (tentativa < 3) { await new Promise(r => setTimeout(r, 1000 * tentativa)); continue; }
      return { items: [], total: 0 };
    }
  }
  return { items: [], total: 0 };
}

/** Processa array com concorrência limitada (batch) pra evitar rate-limit do PNCP */
async function processWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(batch.map(fn));
    for (const r of batchResults) {
      if (r.status === "fulfilled") results.push(r.value);
    }
  }
  return results;
}

async function fetchItensHomologados(
  cnpjOrgao: string, ano: number, seq: number,
  matchFn: (desc: string) => boolean
): Promise<any[]> {
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      const url = `${PNCP_API}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens?pagina=1&tamanhoPagina=200`;
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        if (tentativa < 2) { await new Promise(r => setTimeout(r, 500)); continue; }
        return [];
      }
      const data = await res.json().catch(() => null);
      if (!data) return [];
      const itens = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);

      // Filtra itens que matcham ANTES de buscar resultados (evita fetch desnecessario)
      const itensMatch = itens.filter((item: any) => {
        if (!item.temResultado || item.situacaoCompraItemNome !== "Homologado") return false;
        const desc = (item.descricao ?? item.materialServico ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        return matchFn(desc);
      });

      if (itensMatch.length === 0) return [];

      // Busca resultados de TODOS os itens match em PARALELO (antes era sequencial)
      const resultadoPromises = itensMatch.map(async (item: any) => {
        try {
          const resultUrl = `${PNCP_API}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens/${item.numeroItem}/resultados`;
          const resultRes = await fetch(resultUrl, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(8_000),
          });
          if (!resultRes.ok) return null;
          const resultados = await resultRes.json().catch(() => []);
          if (!Array.isArray(resultados) || resultados.length === 0) return null;
          const r = resultados[0];
          if (!r.valorUnitarioHomologado || r.valorUnitarioHomologado <= 0) return null;
          return {
            ...item,
            valorUnitarioHomologado: r.valorUnitarioHomologado,
            valorUnitarioEstimado: item.valorUnitarioEstimado,
            __marcaProposta: r.marca ?? r.marcaFabricante ?? r.descricaoDetalhadaMarca ?? null,
            __modeloProposta: r.modelo ?? r.modeloFabricante ?? r.descricaoDetalhadaModelo ?? null,
            __vencedor: {
              nomeRazaoSocialFornecedor: r.nomeRazaoSocialFornecedor ?? null,
              niFornecedor: r.niFornecedor ?? null,
            },
          };
        } catch { return null; }
      });

      const resultados = await Promise.allSettled(resultadoPromises);
      const resultado: any[] = [];
      for (const r of resultados) {
        if (r.status === "fulfilled" && r.value) resultado.push(r.value);
      }
      return resultado;
    } catch {
      if (tentativa < 2) { await new Promise(r => setTimeout(r, 500)); continue; }
      return [];
    }
  }
  return [];
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const produto = (req.nextUrl.searchParams.get("produto") ?? "").trim();
  const ufFiltro = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase();
  const anoFiltro = (req.nextUrl.searchParams.get("ano") ?? "").trim();
  const precoMin = Number(req.nextUrl.searchParams.get("precoMin") ?? 0);
  const normalizedProduto = normalizeText(produto);

  if (normalizedProduto.length < 3) {
    return NextResponse.json({
      produto: "",
      regioes: [],
      totalItens: 0,
      semTermo: true,
    });
  }

  // Verifica cache Redis antes de chamar o PNCP
  // v8 = máximo de páginas (40/25)
  const cacheKey = byRegionCacheKey(produto, ufFiltro, anoFiltro) + ":v13";
  const cached = await getPncpCache(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  try {
    // 1. Busca principal + busca com sinônimos para maior cobertura
    //    Quando UF é selecionada, prioriza busca com UF (resultados muito menores)
    //    e usa a busca sem UF só como fallback com poucas páginas.
    const searchSynonyms: Record<string, string[]> = {
      "notebook": ["notebook", "computador portatil"],
      "computador portatil": ["computador portatil", "notebook"],
      "laptop": ["laptop", "notebook"],
      "computador": ["computador", "microcomputador", "desktop", "pc"],
      "desktop": ["desktop", "computador", "microcomputador"],
      "microcomputador": ["microcomputador", "computador", "desktop"],
    };
    const termosBusca: string[] = [];
    // Termo principal (com UF se selecionado)
    termosBusca.push(ufFiltro ? `${produto} ${ufFiltro}` : produto);
    // Sinônimos (com UF se selecionado)
    for (const [key, syns] of Object.entries(searchSynonyms)) {
      if (normalizedProduto === key || normalizedProduto.includes(key)) {
        syns.filter(s => s !== normalizedProduto).forEach(s => {
          termosBusca.push(ufFiltro ? `${s} ${ufFiltro}` : s);
        });
        break;
      }
    }
    // Fallback sem UF — só se UF não selecionada OU como complemento com poucas páginas
    if (ufFiltro) {
      // Com UF: adiciona busca sem UF só como fallback (poucas páginas)
      termosBusca.push(produto);
    }
    // Remove duplicatas
    const termosUnicos = [...new Set(termosBusca)];
    // Quando UF selecionada, busca com UF tem prioridade de páginas
    // Sem UF, distribui igualmente
    const isTermoGenerico = normalizedProduto.split(/\s+/).length === 1 && normalizedProduto.length >= 5 && normalizedProduto.length <= 12;
    const maxPagesTotal = isTermoGenerico ? 40 : 25;
    let pagesPerTermo: number[];
    if (ufFiltro) {
      // Com UF: termos com UF ganham mais páginas, sem UF ganha poucas (fallback)
      pagesPerTermo = termosUnicos.map(t =>
        t.includes(` ${ufFiltro}`) ? Math.max(2, Math.floor(maxPagesTotal * 0.8 / termosUnicos.filter(x => x.includes(` ${ufFiltro}`)).length))
                                  : Math.max(1, Math.floor(maxPagesTotal * 0.2 / termosUnicos.filter(x => !x.includes(` ${ufFiltro}`)).length))
      );
    } else {
      const p = Math.max(2, Math.floor(maxPagesTotal / termosUnicos.length));
      pagesPerTermo = termosUnicos.map(() => p);
    }
    const allPages = await Promise.all(
      termosUnicos.flatMap((termo, i) =>
        Array.from({ length: pagesPerTermo[i] }, (_, j) => searchContratos(termo, j + 1, 200))
      )
    );
    const totalEncontrados = allPages.reduce((sum, p) => sum + (p.total ?? 0), 0);
    // Deduplica por numero_controle_pncp
    const seen = new Set<string>();
    let contratos: any[] = [];
    for (const p of allPages) {
      for (const c of p.items) {
        const ctrl = c.numero_controle_pncp ?? "";
        if (!ctrl || seen.has(ctrl)) continue;
        seen.add(ctrl);
        contratos.push(c);
      }
    }
    contratos = contratos.slice(0, 2000);

    // 3. Busca itens em paralelo
    const ufMap = new Map<string, { valores: number[]; orgaos: Set<string> }>();
    const itensDetalhes: Array<{
      descricao: string; uf: string; orgao: string;
      valorHomologado: number | null;
      valorEstimado: number | null;
      valor: number;
      valorTotal: number | null;
      valorEdital: number | null;
      quantidade: number | null;
      unidade: string | null;
      marca: string | null;
      modelo: string | null;
      specs: Record<string, any>;
      numeroEdital: string | null;
      dataPublicacao: string | null;
      pncpUrl: string | null;
      compraKey: string | null;
      vencedorNome: string | null;
      vencedorCnpj: string | null;
    }> = [];

    // Palavras significativas do produto (>3 chars) para match AND na descrição
    const prodWordsList = normalizedProduto.split(/\s+/).filter((w: string) => w.length > 3);
    // Sinônimos diretos (frases completas equivalentes)
    const synonymMap: Record<string, string[]> = {
      "notebook": ["notebook", "laptop", "computador portatil"],
      "computador portatil": ["computador portatil", "notebook", "laptop"],
      "portatil": ["computador portatil", "notebook", "laptop"],
      "laptop": ["laptop", "notebook", "computador portatil"],
      "computador": ["computador", "microcomputador", "desktop", "pc"],
      "desktop": ["desktop", "computador", "microcomputador"],
      "microcomputador": ["microcomputador", "computador", "desktop"],
      "pc": ["pc", "computador", "desktop"],
    };
    const synonymTerms = synonymMap[normalizedProduto] ?? [];

    // Palavras que, se presentes na descrição, descartam o item (evita falsos positivos)
    const EXCLUSAO_POR_PRODUTO: Record<string, string[]> = {
      "notebook": ["cartucho", "toner", "tinta", "cilindro", "kit recarga", "impressora multifuncional", "multifuncional", "mesa ", "cadeira ", "gabinete", "estante", "armario", "luminaria", "extintor", "projetor", "datashow", "televisao", "tv ", "monitor", "teclado mecanico", "mousepad", "webcam", "headset", "fone de ouvido"],
      "computador portatil": ["cartucho", "toner", "tinta", "cilindro", "kit recarga", "impressora multifuncional", "multifuncional", "mesa ", "cadeira ", "gabinete", "estante", "armario", "luminaria", "extintor", "projetor", "datashow", "televisao", "tv ", "monitor", "teclado mecanico", "mousepad", "webcam", "headset", "fone de ouvido"],
      "desktop": ["cartucho", "toner", "tinta", "cilindro", "impressora", "multifuncional", "notebook", "laptop", "portatil", "mesa ", "cadeira ", "estante", "armario", "luminaria"],
      "impressora": ["cartucho", "toner", "tinta", "cilindro", "kit recarga", "papel a4", "papel sulfite", "envelope", "agulha", "correia", "notebook", "laptop", "desktop", "computador"],
      "computador": [],
      "microcomputador": [],
    };
    const exclusoes: string[] = Object.entries(EXCLUSAO_POR_PRODUTO)
      .filter(([key]) => normalizedProduto === key || normalizedProduto.startsWith(key + " "))
      .flatMap(([, excs]) => excs);

    // Match: sinônimo direto (palavra inteira) OU todas as palavras significativas presentes (AND)
    // E NÃO contém palavras de exclusão
    const itemMatches = (desc: string): boolean => {
      // Rejeita se contém palavras de exclusão
      if (exclusoes.some((exc: string) => desc.includes(exc))) return false;
      // Aceita se contém sinônimo como palavra inteira
      if (synonymTerms.some((t: string) => {
        const regex = new RegExp(`\\b${t.replace(/\s+/g, '\\s+')}\\b`);
        return regex.test(desc);
      })) return true;
      if (prodWordsList.length > 0 && prodWordsList.every((w: string) => desc.includes(w))) return true;
      return desc.includes(normalizedProduto);
    };

    // Processa contratos em batches de 10 pra evitar rate-limit do PNCP
    // (antes: Promise.allSettled disparava 1000 contratos de uma vez)
    const processContrato = async (c: any): Promise<void> => {
        const parsed = parseNumeroControle(c.numero_controle_pncp ?? "");
        if (!parsed) return;
        const uf = (c.uf_sigla ?? c.uf ?? "XX").toUpperCase();
        if (ufFiltro && uf !== ufFiltro) return;
        if (anoFiltro) {
          const dataEdital = (c.data_publicacao_pncp ?? c.data_inicio_vigencia ?? "").slice(0, 4);
          if (dataEdital !== anoFiltro) return;
        }
        const itens = await fetchItensHomologados(parsed.cnpj, parsed.ano, parsed.seq, itemMatches);

        for (const item of itens) {

          const homologado: number | null = item.valorUnitarioHomologado > 0 ? item.valorUnitarioHomologado : null;
          const estimado: number | null = item.valorUnitarioEstimado > 0 ? item.valorUnitarioEstimado : null;
          const valor = homologado ?? 0;
          if (valor <= 0 || valor > 10_000_000) continue;
          if (precoMin > 0 && valor < precoMin) continue;

          if (!ufMap.has(uf)) ufMap.set(uf, { valores: [], orgaos: new Set() });
          ufMap.get(uf)!.valores.push(valor);
          ufMap.get(uf)!.orgaos.add(c.orgao_nome ?? "");

          const descricaoFull = (item.descricao ?? item.materialServico ?? "");
          const qtd = item.quantidade ?? null;
          // Prioridade 1: marca/modelo da proposta/ata (dados REAIS do fornecedor)
          // Prioridade 2: extração da descrição do item
          const marcaProposta = (item as any).__marcaProposta ?? null;
          const modeloProposta = (item as any).__modeloProposta ?? null;
          const { marca: marcaDesc, modelo: modeloDesc } = extrairMarcaModelo(descricaoFull);
          const marca = marcaProposta || marcaDesc;
          const modelo = modeloProposta || modeloDesc;
          const specs = parseSpecs(descricaoFull);
          const vencedor = (item as any).__vencedor ?? null;
          itensDetalhes.push({
            descricao: descricaoFull,
            marca,
            modelo,
            specs,
            uf,
            orgao: (c.orgao_nome ?? "").slice(0, 80),
            valorHomologado: homologado,
            valorEstimado: estimado,
            valor,
            valorTotal: qtd && qtd > 0 ? Math.round(valor * qtd * 100) / 100 : null,
            valorEdital: c.valor_global ? Number(c.valor_global) : null,
            quantidade: qtd,
            unidade: item.unidadeMedida ?? null,
            numeroEdital: (() => {
              const m2 = (c.numero_controle_pncp ?? "").match(/^\d{14}-\d+-(\d+)\/(\d{4})$/);
              return m2 ? `${parseInt(m2[1], 10)}/${m2[2]}` : null;
            })(),
            dataPublicacao: c.data_publicacao_pncp
              ? c.data_publicacao_pncp.slice(0, 10)
              : (c.data_inicio_vigencia ? c.data_inicio_vigencia.slice(0, 10) : null),
            pncpUrl: parsed
              ? `https://pncp.gov.br/app/editais/${parsed.cnpj}/${parsed.ano}/${String(parsed.seq).padStart(8, "0")}`
              : null,
            compraKey: c.numero_controle_pncp ?? null,
            vencedorNome: vencedor?.nomeRazaoSocialFornecedor ?? null,
            vencedorCnpj: vencedor?.niFornecedor ?? null,
          });
        }
    };

    await processWithConcurrency(contratos, 25, processContrato);

    // Ordena itens por valor homologado primeiro, depois estimado
    itensDetalhes.sort((a, b) => {
      if (a.valorHomologado && b.valorHomologado) return a.valorHomologado - b.valorHomologado;
      if (a.valorHomologado) return -1;
      if (b.valorHomologado) return 1;
      return a.valor - b.valor;
    });

    const regioes = Array.from(ufMap.entries()).map(([uf, data]) => {
      const sorted = [...data.valores].sort((a, b) => a - b);
      const sum = sorted.reduce((s, v) => s + v, 0);
      const mid = Math.floor(sorted.length / 2);
      const mediana = sorted.length % 2 === 0 ? (sorted[mid-1]+sorted[mid])/2 : sorted[mid];
      return {
        uf, ocorrencias: sorted.length,
        precoMin: Math.round(sorted[0]*100)/100,
        precoMax: Math.round(sorted[sorted.length-1]*100)/100,
        precoMedio: Math.round((sum/sorted.length)*100)/100,
        precoMediana: Math.round(mediana*100)/100,
        intensidade: 0,
        orgaos: data.orgaos.size,
      };
    }).sort((a, b) => b.ocorrencias - a.ocorrencias);

    const maxOcc = Math.max(...regioes.map(r => r.ocorrencias), 1);
    regioes.forEach(r => { r.intensidade = Math.round((r.ocorrencias/maxOcc)*100); });

    // Estatísticas globais
    const todosValores = itensDetalhes.map(i => i.valor).filter(v => v > 0);
    const valorMedio = todosValores.length > 0 ? Math.round((todosValores.reduce((s, v) => s + v, 0) / todosValores.length) * 100) / 100 : 0;
    const valorMin = todosValores.length > 0 ? Math.round(Math.min(...todosValores) * 100) / 100 : 0;
    const valorMax = todosValores.length > 0 ? Math.round(Math.max(...todosValores) * 100) / 100 : 0;

    // Resumo por marca
    const marcaMap = new Map<string, { valores: number[] }>();
    for (const item of itensDetalhes) {
      if (!item.marca) continue;
      if (!marcaMap.has(item.marca)) marcaMap.set(item.marca, { valores: [] });
      marcaMap.get(item.marca)!.valores.push(item.valor);
    }
    const marcas = Array.from(marcaMap.entries())
      .map(([marca, data]) => {
        const avg = data.valores.reduce((s, v) => s + v, 0) / data.valores.length;
        return { marca, count: data.valores.length, precoMedio: Math.round(avg * 100) / 100 };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    // Mais barato / mais caro por UF
    let maisBaratoEm: any = null;
    let maisCaroEm: any = null;
    if (regioes.length >= 2) {
      const sortedByPreco = [...regioes].filter(r => r.precoMedio > 0).sort((a, b) => a.precoMedio - b.precoMedio);
      if (sortedByPreco.length > 0) {
        maisBaratoEm = { uf: sortedByPreco[0].uf, precoMedio: sortedByPreco[0].precoMedio };
        maisCaroEm = { uf: sortedByPreco[sortedByPreco.length - 1].uf, precoMedio: sortedByPreco[sortedByPreco.length - 1].precoMedio };
      }
    }

    const result = {
      produto,
      regioes,
      itens: itensDetalhes,
      totalItens: itensDetalhes.length,
      totalContratos: contratos.length,
      totalEncontrados,
      valorMedio,
      valorMin,
      valorMax,
      marcas,
      maisBaratoEm,
      maisCaroEm,
      semTermo: false,
    };
    // Armazena no cache por 2h (preços homologados raramente mudam no dia)
    // Mas NÃO cacheia resultados vazios (PNCP pode ter falhado temporariamente)
    if (itensDetalhes.length > 0) {
      await setPncpCache(cacheKey, result);
    }
    return NextResponse.json(result);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Erro ao buscar dados por região";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

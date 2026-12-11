/**
 * GET /api/competitors/benchmark?termo=notebook&uf=SP&dataInicio=2025-01-01&dataFim=2025-12-31
 *
 * Busca itens homologados no PNCP com fornecedor, marca, modelo e valor unitário.
 * Fluxo:
 * 1. Search API → lista de contratos por termo
 * 2. Para cada contrato: /itens → lista de itens com resultado
 * 3. Filtra itens que contêm o termo
 * 4. Extrai marca/modelo da descrição via regex
 * 5. Agrega por (marca, modelo) para benchmark de preço
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { getPncpCache, setPncpCache, benchmarkCacheKey } from "@/lib/pncp-cache";

export const runtime = "nodejs";
export const maxDuration = 55;

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_API    = "https://pncp.gov.br/api/pncp/v1";

interface BenchmarkItem {
  numeroItem: number;
  descricao: string;
  marca: string | null;
  modelo: string | null;
  quantidadeHomologada: number;
  // Valor homologado (real pago)
  valorUnitarioHomologado: number;
  valorTotalHomologado: number;
  // Valor estimado (edital)
  valorUnitarioEstimado: number;
  valorTotalEstimado: number;
  // Variação percentual
  variacaoPercentual: number;
  unidadeMedida: string | null;
  fornecedorCnpj: string | null;
  fornecedorNome: string | null;
  orgaoCnpj: string;
  orgaoNome: string;
  numeroControle: string;
  dataAssinatura: string | null;
  uf: string;
  modalidade: string | null;
}

interface BenchmarkAgregado {
  marca: string | null;
  modelo: string | null;
  descricaoLimpo: string;
  ocorrencias: number;
  precoMin: number;
  precoMax: number;
  precoMedio: number;
  precoMediana: number;
  ticketTotal: number;
  quantidadeTotal: number;
  fornecedores: Array<{ cnpj: string; nome: string; ocorrencias: number; precoMedio: number }>;
  ufs: string[];
  amostras: BenchmarkItem[];
}

// Marcas comuns de equipamentos de TI, móveis, veículos, etc.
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
  
  // Busca marca conhecida
  let marca: string | null = null;
  for (const m of MARCAS_CONHECIDAS) {
    const regex = new RegExp(`\\b${m.replace(/[-+]/g, '[-+]?')}\\b`, 'i');
    if (regex.test(texto)) {
      marca = m;
      break;
    }
  }
  
  // Extrai modelo: tenta vários padrões
  let modelo: string | null = null;
  
  // Padrão 1: MODELO + NÚMEROS (ex: LASERJET PRO, DESKJET 2774, THINKPAD T14)
  const padrao1 = /\b((?:LASERJET|DESKJET|OFFICEJET|PIXMA|ECOTANK|THINKPAD|LATITUDE|PROBOOK|ELITEBOOK|VOSTRO|INSPIRON|PAVILION|ENVY|SURFACE|MACBOOK|IMAC)(?:\s+[A-Z0-9]+){0,2})\b/i;
  const match1 = descricao.match(padrao1);
  if (match1) {
    modelo = match1[1].trim().toUpperCase();
  }
  
  // Padrão 2: LETRAS+NÚMEROS com 4+ dígitos (ex: MB2236, MX410, ML3750ND, P3015DN, M7105DW)
  if (!modelo) {
    const padrao2 = /\b([A-Z]{1,3}\d{3,}[A-Z]{0,3})\b/i;
    const match2 = descricao.match(padrao2);
    if (match2) {
      const candidato = match2[1].toUpperCase();
      // Rejeita códigos genéricos
      if (!/^(ITEM|LOTE|REF|COD|NCM|SKU|ID)\d*/i.test(candidato)) {
        modelo = candidato;
      }
    }
  }
  
  // Padrão 3: NÚMERO + LETRAS (ex: 240 G8, 2774 DW, 4525 F)
  if (!modelo) {
    const padrao3 = /\b(\d{3,4}\s+[A-Z]{1,3})\b/i;
    const match3 = descricao.match(padrao3);
    if (match3) {
      modelo = match3[1].toUpperCase();
    }
  }
  
  // Padrão 4: Se encontrou marca, tenta extrair modelo logo após
  if (marca && !modelo) {
    const regexMarca = new RegExp(`${marca}\\s+([A-Z0-9\\-/]+(?:\s+[A-Z0-9\\-/]+){0,2})`, 'i');
    const match = descricao.match(regexMarca);
    if (match) {
      const candidato = match[1].trim().replace(/[,;\.:]$/, '').toUpperCase();
      if (candidato.length >= 2 && !/^\d+$/.test(candidato) && modeloValido(candidato)) {
        modelo = candidato;
      }
    }
  }
  
  return { marca, modelo };
}

function parseNumeroControle(ctrl: string): { cnpj: string; ano: number; seq: number } | null {
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: parseInt(m[2], 10), ano: parseInt(m[3], 10) };
}

async function searchContratos(termo: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  try {
    const params = new URLSearchParams({
      q: termo,
      tipos_documento: "contrato",
      ordenacao: "-data",
      pagina: String(pagina),
      tam_pagina: String(tamPagina),
    });
    const res = await fetch(`${PNCP_SEARCH}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    if (!j) return { items: [], total: 0 };
    return { items: j.items ?? [], total: j.total ?? 0 };
  } catch { return { items: [], total: 0 }; }
}

async function searchEditais(termo: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  try {
    const params = new URLSearchParams({
      q: termo,
      tipos_documento: "edital",
      ordenacao: "-data",
      pagina: String(pagina),
      tam_pagina: String(tamPagina),
    });
    const res = await fetch(`${PNCP_SEARCH}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    if (!j) return { items: [], total: 0 };
    return { items: j.items ?? [], total: j.total ?? 0 };
  } catch { return { items: [], total: 0 }; }
}

async function searchAtas(termo: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  try {
    const params = new URLSearchParams({
      q: termo,
      tipos_documento: "ata",
      ordenacao: "-data",
      pagina: String(pagina),
      tam_pagina: String(tamPagina),
    });
    const res = await fetch(`${PNCP_SEARCH}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    if (!j) return { items: [], total: 0 };
    return { items: j.items ?? [], total: j.total ?? 0 };
  } catch { return { items: [], total: 0 }; }
}

async function fetchItensComResultado(cnpjOrgao: string, ano: number, seq: number): Promise<any[]> {
  try {
    // 1. Busca itens da compra
    const url = `${PNCP_API}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens?pagina=1&tamanhoPagina=40`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    if (!data) return [];
    const itens = Array.isArray(data) ? data : (data?.data || []);
    
    // 2. Para itens com resultado, busca os valores homologados reais
    const itensComResultado: any[] = [];
    for (const item of itens) {
      if (item.temResultado && item.situacaoCompraItemNome === "Homologado") {
        try {
          const resultUrl = `${PNCP_API}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens/${item.numeroItem}/resultados`;
          const resultRes = await fetch(resultUrl, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(8_000),
          });
          if (resultRes.ok) {
            const resultados = await resultRes.json().catch(() => []);
            if (Array.isArray(resultados) && resultados.length > 0) {
              // Pega o primeiro resultado (vencedor)
              const r = resultados[0];
              itensComResultado.push({
                ...item,
                // Valores homologados (reais)
                valorUnitarioHomologado: r.valorUnitarioHomologado,
                valorTotalHomologado: r.valorTotalHomologado,
                quantidadeHomologada: r.quantidadeHomologada,
                // Mantém valores estimados para comparação
                valorUnitarioEstimado: item.valorUnitarioEstimado,
                valorTotalEstimado: item.valorTotal,
                niFornecedor: r.niFornecedor,
                nomeRazaoSocialFornecedor: r.nomeRazaoSocialFornecedor,
              });
              continue;
            }
          }
        } catch { /* fallback para valores estimados */ }
      }
      // Se não tem resultado ou falhou, inclui com valores estimados
      itensComResultado.push({
        ...item,
        valorUnitarioHomologado: item.valorUnitarioEstimado,
        valorTotalHomologado: item.valorTotal,
        quantidadeHomologada: item.quantidade,
      });
    }
    
    return itensComResultado;
  } catch { return []; }
}

// ── handler ─────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const startTime = Date.now();
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const termo = (req.nextUrl.searchParams.get("termo") ?? "").trim().toLowerCase();
  const uf = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase();

  const hoje = new Date();
  const defaultInicio = new Date(hoje.getFullYear() - 1, 0, 1);
  const dataInicioParam = req.nextUrl.searchParams.get("dataInicio");
  const dataFimParam = req.nextUrl.searchParams.get("dataFim");
  const since = dataInicioParam ? new Date(dataInicioParam + "T00:00:00") : defaultInicio;
  const until = dataFimParam ? new Date(dataFimParam + "T23:59:59") : hoje;

  const maxItens = Math.min(parseInt(req.nextUrl.searchParams.get("maxItens") ?? "1000"), 1500);
  const maxContratos = Math.min(parseInt(req.nextUrl.searchParams.get("maxContratos") ?? "200"), 300);

  if (termo.length < 2) {
    return NextResponse.json({ error: "Informe um termo de busca (mínimo 2 caracteres)" }, { status: 400 });
  }

  // Verifica cache Redis antes de chamar o PNCP
  const cacheKey = benchmarkCacheKey(termo, uf, dataInicioParam ?? "", dataFimParam ?? "");
  const cached = await getPncpCache(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  try {
    logger.info({ termo, uf, since, until }, "[competitors-benchmark] início");

    // 1. Busca em todas as fontes: contratos + atas + editais
    // Inclui UF na query para melhorar precisão regional
    const searchTermo = uf ? `${termo} ${uf}` : termo;
    
    // Busca paralela nas 3 fontes
    const [contratos, atas, editais] = await Promise.all([
      searchContratos(searchTermo, 1, 50),
      searchAtas(searchTermo, 1, 50),
      searchEditais(searchTermo, 1, 50),
    ]);
    
    // Merge e remove duplicados por numero_controle_pncp
    const seen = new Set<string>();
    const allItems: any[] = [];
    for (const item of [...contratos.items, ...atas.items, ...editais.items]) {
      const key = item.numero_controle_pncp || item.id;
      if (key && !seen.has(key)) {
        seen.add(key);
        allItems.push(item);
      }
    }
    const firstTotal = contratos.total + atas.total + editais.total;
    // Calcula páginas adicionais baseado na maior fonte
    const maxTotal = Math.max(contratos.total, atas.total, editais.total);
    const totalPages = Math.ceil(maxTotal / 50);
    // Aumenta para até 20 páginas por fonte = 1000 documentos por fonte
    const pagesToFetch = Math.min(totalPages - 1, 19); 

    if (pagesToFetch > 0) {
      logger.info({ 
        termo, 
        uf, 
        paginasParaBuscar: pagesToFetch,
        totais: { contratos: contratos.total, atas: atas.total, editais: editais.total }
      }, "[competitors-benchmark] buscando páginas adicionais");
      
      // Busca páginas adicionais nas 3 fontes (até 10 páginas cada para não sobrecarregar)
      const pagesPerSource = Math.min(pagesToFetch, 10);
      const settledContratos = await Promise.allSettled(
        Array.from({ length: pagesPerSource }, (_, i) => searchContratos(searchTermo, i + 2, 50))
      );
      const settledAtas = await Promise.allSettled(
        Array.from({ length: pagesPerSource }, (_, i) => searchAtas(searchTermo, i + 2, 50))
      );
      const settledEditais = await Promise.allSettled(
        Array.from({ length: pagesPerSource }, (_, i) => searchEditais(searchTermo, i + 2, 50))
      );
      
      let added = 0;
      for (const r of [...settledContratos, ...settledAtas, ...settledEditais]) {
        if (r.status === "fulfilled") {
          for (const item of r.value.items) {
            const key = item.numero_controle_pncp || item.id;
            if (key && !seen.has(key)) {
              seen.add(key);
              allItems.push(item);
              added++;
            }
          }
        }
      }
      logger.info({ termo, uf, documentosAdicionais: added, totalUnicos: allItems.length }, "[competitors-benchmark] páginas adicionais concluídas");
    }

    // 2. Filtra por UF e data (com múltiplos campos de data possíveis)
    const sinceMs = since.getTime();
    const untilMs = until.getTime();
    const anoFiltro = since.getFullYear(); // Ano do filtro (ex: 2025)
    
    const filtrados = allItems.filter((it: any) => {
      const itemUf = (it.uf_sigla ?? it.uf ?? "").toUpperCase();
      if (uf && itemUf !== uf) return false;
      
      // Tenta múltiplos campos de data
      const d = it.data_publicacao_pncp 
        || it.data_assinatura 
        || it.data_inicio_vigencia
        || it.data_conclusao
        || it.data_homologacao
        || it.data;
        
      if (d) {
        const ts = new Date(d).getTime();
        // Verifica se está no range de datas
        if (ts < sinceMs || ts > untilMs) return false;
      } else {
        // Se não tem data, tenta extrair do numero_controle_pncp (formato: .../2025...)
        const ctrl = it.numero_controle_pncp || '';
        const anoMatch = ctrl.match(/\/(\d{4})/);
        if (anoMatch) {
          const anoDoc = parseInt(anoMatch[1], 10);
          if (anoDoc !== anoFiltro) return false;
        }
      }
      return true;
    });
    
    logger.info({ 
      termo, 
      uf, 
      ano: anoFiltro,
      totalDocumentos: allItems.length, 
      documentosFiltrados: filtrados.length 
    }, "[competitors-benchmark] filtros aplicados");

    // 3. Busca itens de cada contrato
    const benchmarkItems: BenchmarkItem[] = [];
    const seenCtrl = new Set<string>();
    const contratosParaBuscar = filtrados.slice(0, maxContratos);

    const LOTE = 6;
    for (let i = 0; i < contratosParaBuscar.length; i += LOTE) {
      if (benchmarkItems.length >= maxItens) break;

      await Promise.allSettled(
        contratosParaBuscar.slice(i, i + LOTE).map(async (item: any) => {
          const ctrl = item.numero_controle_pncp ?? "";
          if (!ctrl || seenCtrl.has(ctrl)) return;
          seenCtrl.add(ctrl);

          const parsed = parseNumeroControle(ctrl);
          if (!parsed) return;

          const itens = await fetchItensComResultado(parsed.cnpj, parsed.ano, parsed.seq);
          
          const searchWords = termo.split(/\s+/).filter(w => w.length > 2);
          for (const raw of itens) {
            const desc = String(raw.descricao ?? raw.descricaoItem ?? "").trim();
            const descNorm = desc.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            // Match: todas as palavras significativas presentes (AND)
            if (searchWords.length > 0 && !searchWords.every(w => descNorm.includes(w))) continue;

            // Só inclui se tem valor HOMOLOGADO REAL
            const qtdHom = raw.quantidadeHomologada ?? 0;
            const valUnit = raw.valorUnitarioHomologado ?? 0;
            if (valUnit <= 0 || qtdHom <= 0) continue;

            const { marca, modelo } = extrairMarcaModelo(desc);

            const valEst = raw.valorUnitarioEstimado ?? 0;
            const valTotEst = raw.valorTotalEstimado ?? raw.valorTotal ?? valEst * qtdHom;
            // Calcula variação percentual entre estimado e homologado
            const variacao = valEst > 0 ? ((valUnit - valEst) / valEst) * 100 : 0;
            
            benchmarkItems.push({
              numeroItem: Number(raw.numeroItem ?? raw.numero ?? 0),
              descricao: desc,
              marca,
              modelo,
              quantidadeHomologada: qtdHom,
              valorUnitarioHomologado: valUnit,
              valorTotalHomologado: (raw.valorTotalHomologado ?? valUnit * qtdHom) as number,
              valorUnitarioEstimado: valEst,
              valorTotalEstimado: valTotEst,
              variacaoPercentual: Math.round(variacao * 100) / 100,
              unidadeMedida: raw.unidadeMedida ?? raw.unidade ?? null,
              fornecedorCnpj: (raw.niFornecedor ?? raw.fornecedorCnpj ?? "").replace(/\D/g, ""),
              fornecedorNome: raw.nomeRazaoSocialFornecedor ?? raw.fornecedorNome ?? null,
              orgaoCnpj: parsed.cnpj,
              orgaoNome: item.orgao_nome ?? "",
              numeroControle: ctrl,
              dataAssinatura: item.data_assinatura ?? null,
              uf: (item.uf ?? "BR").toUpperCase(),
              modalidade: item.modalidade_nome ?? null,
            });

            if (benchmarkItems.length >= maxItens) break;
          }
        })
      );
    }

    // 4. Agrega por marca + modelo
    const grupos = new Map<string, BenchmarkItem[]>();
    for (const item of benchmarkItems) {
      const key = `${item.marca || "SEM_MARCA"}::${item.modelo || "SEM_MODELO"}`;
      if (!grupos.has(key)) grupos.set(key, []);
      grupos.get(key)!.push(item);
    }

    const agregados: BenchmarkAgregado[] = Array.from(grupos.entries())
      .map(([key, items]) => {
        const valores = items.map(i => i.valorUnitarioHomologado).sort((a, b) => a - b);
        const n = valores.length;
        const mediana = n % 2 === 0
          ? (valores[n / 2 - 1] + valores[n / 2]) / 2
          : valores[Math.floor(n / 2)];
        
        const fornMap = new Map<string, { cnpj: string; nome: string; ocorrencias: number; total: number; count: number }>();
        const ufsSet = new Set<string>();
        let qtdTotal = 0;
        let ticketTotal = 0;

        for (const i of items) {
          if (i.fornecedorCnpj) {
            const f = fornMap.get(i.fornecedorCnpj) ?? {
              cnpj: i.fornecedorCnpj,
              nome: i.fornecedorNome || `CNPJ ${i.fornecedorCnpj.slice(0, 8)}...`,
              ocorrencias: 0, total: 0, count: 0,
            };
            f.ocorrencias++;
            f.total += i.valorUnitarioHomologado;
            f.count += i.quantidadeHomologada;
            fornMap.set(i.fornecedorCnpj, f);
          }
          ufsSet.add(i.uf);
          qtdTotal += i.quantidadeHomologada;
          ticketTotal += i.valorTotalHomologado;
        }

        const [marca, modelo] = key.split("::");
        const descricaoLimpo = items[0].descricao.replace(/\b(Dell|HP|Lenovo|Samsung|LG|Apple|Asus|Acer|Cisco|Intel|AMD)\b/gi, "").trim().replace(/\s+/g, " ");

        return {
          marca: marca === "SEM_MARCA" ? null : marca,
          modelo: modelo === "SEM_MODELO" ? null : modelo,
          descricaoLimpo,
          ocorrencias: items.length,
          precoMin: Math.min(...valores),
          precoMax: Math.max(...valores),
          precoMedio: Math.round((valores.reduce((s, v) => s + v, 0) / n) * 100) / 100,
          precoMediana: Math.round(mediana * 100) / 100,
          ticketTotal,
          quantidadeTotal: qtdTotal,
          fornecedores: Array.from(fornMap.values())
            .map(f => ({
              cnpj: f.cnpj,
              nome: f.nome,
              ocorrencias: f.ocorrencias,
              precoMedio: Math.round((f.total / f.ocorrencias) * 100) / 100,
            }))
            .sort((a, b) => b.ocorrencias - a.ocorrencias),
          ufs: Array.from(ufsSet).sort(),
          amostras: items.slice(0, 5),
        };
      })
      .sort((a, b) => b.ocorrencias - a.ocorrencias);

    const duration = Date.now() - startTime;
    logger.info({ 
      termo, 
      uf, 
      fontes: { contratos: contratos.total, atas: atas.total, editais: editais.total },
      documentosUnicos: allItems.length,
      documentosAnalisados: contratosParaBuscar.length, 
      itens: benchmarkItems.length, 
      grupos: agregados.length, 
      durationMs: duration 
    }, "[competitors-benchmark] concluído");

    // 5. Estatísticas gerais
    const todosPrecos = benchmarkItems.map(i => i.valorUnitarioHomologado);
    const precoGeralMin = todosPrecos.length ? Math.min(...todosPrecos) : 0;
    const precoGeralMax = todosPrecos.length ? Math.max(...todosPrecos) : 0;
    const precoGeralMedio = todosPrecos.length
      ? Math.round((todosPrecos.reduce((s, v) => s + v, 0) / todosPrecos.length) * 100) / 100
      : 0;

    const result = {
      termo,
      uf: uf || "Todas",
      periodo: `${since.toLocaleDateString("pt-BR")} – ${until.toLocaleDateString("pt-BR")}`,
      fontes: {
        contratos: contratos.total,
        atas: atas.total,
        editais: editais.total,
        totalUnicos: allItems.length,
      },
      documentosAnalisados: contratosParaBuscar.length,
      itensHomologados: benchmarkItems.length,
      gruposIdentificados: agregados.length,
      precoGeral: { min: precoGeralMin, max: precoGeralMax, medio: precoGeralMedio },
      tempoAnaliseMs: duration,
      fonteDescricao: "Portal PNCP — Contratos + ATAs + Editais com resultados homologados",
      agregados,
      insights: [
        agregados.length > 0
          ? `${agregados.length} variações de marca/modelo identificadas em ${benchmarkItems.length} itens`
          : `Nenhum item homologado encontrado com "${termo}"`,
        allItems.length > 0
          ? `Fontes: ${contratos.total} contratos, ${atas.total} ATAs, ${editais.total} editais pesquisados`
          : null,
        agregados[0]
          ? `Mais comum: ${agregados[0].marca || "Sem marca"} ${agregados[0].modelo || ""} — média ${precoGeralMedio.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`
          : null,
        benchmarkItems.length > 0
          ? `Faixa de preço real: ${precoGeralMin.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} a ${precoGeralMax.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`
          : null,
      ].filter(Boolean),
    };
    // Armazena no cache por 2h
    await setPncpCache(cacheKey, result);
    return NextResponse.json(result);

  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Erro no benchmark";
    logger.error({ err: message, termo }, "[competitors-benchmark] erro");
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

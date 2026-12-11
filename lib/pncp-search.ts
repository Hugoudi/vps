/**
 * Funções compartilhadas para busca no PNCP.
 * Usadas por /api/market-price/by-region e /api/competitors/winners.
 */

export function normalizeText(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export const MARCAS_CONHECIDAS = [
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

export function extrairMarcaModelo(descricao: string): { marca: string | null; modelo: string | null } {
  const texto = descricao.toUpperCase();
  let marca: string | null = null;
  let modelo: string | null = null;

  const marcaExplicita = descricao.match(/(?:marca|fabricante|montadora|brand)[\s:;]+([A-Za-z][A-Za-z0-9\s\-+&\.]+?)(?:[,;]|\s+modelo|\s+tipo|\s+capacidade|\s+especificacao|\s+processador|\s+memoria|\s+armazenamento|\n|$)/i);
  if (marcaExplicita) {
    const candidato = marcaExplicita[1].trim();
    if (candidato.length >= 2 && candidato.length <= 40) {
      for (const m of MARCAS_CONHECIDAS) {
        const regex = new RegExp(`\\b${m.replace(/[-+]/g, '[-+]?')}\\b`, 'i');
        if (regex.test(candidato)) { marca = m; break; }
      }
      if (!marca && /^[A-Z][A-Za-z0-9\s\-+&\.]+$/.test(candidato) && !/\b(servidor|computador|desktop|notebook|impressora|tablet|celular|telefone|veiculo|automovel|camioneta|caminhao|onibus)\b/i.test(candidato)) {
        marca = candidato;
      }
    }
  }

  const modeloExplicito = descricao.match(/(?:modelo|modelos)[\s:;]+([A-Za-z0-9][A-Za-z0-9\s\-+/\.]+?)(?:[,;]|\s+marca|\s+fabricante|\s+especificacao|\s+processador|\s+memoria|\s+armazenamento|\n|$)/i);
  if (modeloExplicito) {
    const candidato = modeloExplicito[1].trim();
    if (candidato.length >= 2 && candidato.length <= 40 && modeloValido(candidato) && !/^\d+$/.test(candidato)) {
      modelo = candidato;
    }
  }

  if (!marca) {
    for (const m of MARCAS_CONHECIDAS) {
      const regex = new RegExp(`\\b${m.replace(/[-+]/g, '[-+]?')}\\b`, 'i');
      if (regex.test(texto)) { marca = m; break; }
    }
  }

  if (!modelo && marca) {
    const regexMarca = new RegExp(`${marca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+([A-Z][A-Z0-9]*(?:[-/][A-Z0-9]+)*(?:\\s+[A-Z0-9]+(?:[-/][A-Z0-9]+)*)?)`, 'i');
    const match = descricao.match(regexMarca);
    if (match) {
      const candidato = match[1].trim().replace(/[,;\.]$/, '');
      if (candidato.length >= 2 && !/^\d+$/.test(candidato) && modeloValido(candidato)) modelo = candidato;
    }
  }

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

export function parseSpecs(desc: string): Record<string, string> {
  const d = desc.toUpperCase();
  const specs: Record<string, string> = {};

  const cpu = d.match(/(?:INTEL\s+)?CORE\s+(I[3579][-\s]\d{4,5}[A-Z]*|I[3579])\s*(?:\d+[AªA]?\s*GER[AÇ])/i)
    || d.match(/(I[3579][-\s]\d{4,5}[A-Z]*)/i)
    || d.match(/(RYZEN\s+[3579](?:\s+\d{4}[A-Z]*)?)/i)
    || d.match(/(CELERON|PENTIUM|ATOM|M[123]\s+\d{3})/i)
    || d.match(/PROCESSADOR[:\s]+([^,\n]{5,40})/i);
  if (cpu) specs["Processador"] = cpu[1].trim();

  const ram = d.match(/(\d+\s*GB)[,\s]+(?:DDR[345]|RAM|MEMORIA|MEMÓRIA)/i)
    || d.match(/(?:MEMORIA|MEMÓRIA|RAM)[:\s]+(\d+\s*GB)/i)
    || d.match(/(\d+GB)\s+DDR[345]/i);
  if (ram) specs["Memória RAM"] = ram[1].trim();

  const ssd = d.match(/SSD[:\s]+(\d+\s*(?:GB|TB))/i) || d.match(/(\d+\s*(?:GB|TB))\s+(?:SSD|M\.?2|NVME)/i);
  const hd = !ssd && (d.match(/HD[:\s]+(\d+\s*(?:GB|TB))/i) || d.match(/(\d+\s*(?:GB|TB))\s+(?:HD|HDD|SATA)/i));
  if (ssd) specs["Armazenamento"] = `SSD ${ssd[1].trim()}`;
  else if (hd) specs["Armazenamento"] = `HD ${hd[1].trim()}`;

  const tela = d.match(/TELA[:\s]+(\d+(?:[.,]\d+)?(?:\s*POL|\s*"|"))/i)
    || d.match(/(\d+(?:[.,]\d+)?\s*(?:POL|\"|POLEGADAS))/i);
  if (tela) specs["Tela"] = tela[1].trim().replace('"', '"');

  if (/WINDOWS\s+11/.test(d)) specs["SO"] = "Windows 11";
  else if (/WINDOWS\s+10/.test(d)) specs["SO"] = "Windows 10";
  else if (/LINUX/.test(d)) specs["SO"] = "Linux";
  else if (/MACOS|MAC OS/.test(d)) specs["SO"] = "macOS";

  const gpu = d.match(/(?:NVIDIA|AMD|RADEON|GEFORCE)\s+([A-Z0-9\s]{3,20})/i);
  if (gpu) specs["GPU"] = gpu[0].trim().slice(0, 30);

  return specs;
}

export function parseNumeroControle(ctrl: string): { cnpj: string; ano: number; seq: number } | null {
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: parseInt(m[2], 10), ano: parseInt(m[3], 10) };
}

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_API    = "https://pncp.gov.br/api/pncp/v1";

export async function searchContratos(termo: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  try {
    const params = new URLSearchParams({
      q: termo, tipos_documento: "edital", ordenacao: "-data",
      pagina: String(pagina), tam_pagina: String(tamPagina),
    });
    const res = await fetch(`${PNCP_SEARCH}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    return { items: j?.items ?? [], total: j?.total ?? 0 };
  } catch { return { items: [], total: 0 }; }
}

export async function fetchItensHomologados(
  cnpjOrgao: string, ano: number, seq: number,
  matchFn: (desc: string) => boolean
): Promise<any[]> {
  try {
    const url = `${PNCP_API}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens?pagina=1&tamanhoPagina=40`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    if (!data) return [];
    const itens = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);

    const resultado: any[] = [];
    for (const item of itens) {
      if (!item.temResultado || item.situacaoCompraItemNome !== "Homologado") continue;
      const desc = (item.descricao ?? item.materialServico ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (!matchFn(desc)) continue;
      try {
        const resultUrl = `${PNCP_API}/orgaos/${cnpjOrgao}/compras/${ano}/${seq}/itens/${item.numeroItem}/resultados`;
        const resultRes = await fetch(resultUrl, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8_000),
        });
        if (!resultRes.ok) continue;
        const resultados = await resultRes.json().catch(() => []);
        if (!Array.isArray(resultados) || resultados.length === 0) continue;
        const r = resultados[0];
        if (!r.valorUnitarioHomologado || r.valorUnitarioHomologado <= 0) continue;
        resultado.push({
          ...item,
          valorUnitarioHomologado: r.valorUnitarioHomologado,
          valorUnitarioEstimado: item.valorUnitarioEstimado,
          __marcaProposta: r.marca ?? r.marcaFabricante ?? r.descricaoDetalhadaMarca ?? null,
          __modeloProposta: r.modelo ?? r.modeloFabricante ?? r.descricaoDetalhadaModelo ?? null,
          __vencedor: {
            nomeRazaoSocialFornecedor: r.nomeRazaoSocialFornecedor ?? null,
            niFornecedor: r.niFornecedor ?? null,
          },
        });
      } catch { /* item sem resultado, ignora */ }
    }
    return resultado;
  } catch { return []; }
}

export const searchSynonyms: Record<string, string[]> = {
  "notebook": ["notebook", "computador portatil"],
  "computador portatil": ["computador portatil", "notebook"],
  "laptop": ["laptop", "notebook"],
  "computador": ["computador", "microcomputador", "desktop", "pc"],
  "desktop": ["desktop", "computador", "microcomputador"],
  "microcomputador": ["microcomputador", "computador", "desktop"],
};

export const synonymMap: Record<string, string[]> = {
  "notebook": ["notebook", "laptop", "computador portatil"],
  "computador portatil": ["computador portatil", "notebook", "laptop"],
  "portatil": ["computador portatil", "notebook", "laptop"],
  "laptop": ["laptop", "notebook", "computador portatil"],
  "computador": ["computador", "microcomputador", "desktop", "pc"],
  "desktop": ["desktop", "computador", "microcomputador"],
  "microcomputador": ["microcomputador", "computador", "desktop"],
  "pc": ["pc", "computador", "desktop"],
};

export const EXCLUSAO_POR_PRODUTO: Record<string, string[]> = {
  "notebook": ["cartucho", "toner", "tinta", "cilindro", "kit recarga", "impressora multifuncional", "multifuncional", "mesa ", "cadeira ", "gabinete", "estante", "armario", "luminaria", "extintor", "projetor", "datashow", "televisao", "tv ", "monitor", "teclado mecanico", "mousepad", "webcam", "headset", "fone de ouvido"],
  "computador portatil": ["cartucho", "toner", "tinta", "cilindro", "kit recarga", "impressora multifuncional", "multifuncional", "mesa ", "cadeira ", "gabinete", "estante", "armario", "luminaria", "extintor", "projetor", "datashow", "televisao", "tv ", "monitor", "teclado mecanico", "mousepad", "webcam", "headset", "fone de ouvido"],
  "desktop": ["cartucho", "toner", "tinta", "cilindro", "impressora", "multifuncional", "notebook", "laptop", "portatil", "mesa ", "cadeira ", "estante", "armario", "luminaria"],
  "impressora": ["cartucho", "toner", "tinta", "cilindro", "kit recarga", "papel a4", "papel sulfite", "envelope", "agulha", "correia", "notebook", "laptop", "desktop", "computador"],
  "computador": [],
  "microcomputador": [],
};

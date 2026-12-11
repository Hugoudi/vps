/**
 * Detecta qual sistema de gestão de licitações o fornecedor provavelmente usa
 * baseado em padrões nos documentos, metadados e comportamento.
 */

export interface SystemSignature {
  name: string;
  confidence: "high" | "medium" | "low";
  indicators: string[];
}

// Assinaturas conhecidas de sistemas no mercado
const KNOWN_SYSTEMS = {
  licitei: {
    name: "Licitei",
    patterns: [
      /licitei/i,
      /gerado.*licitei/i,
      /proposta.*licitei/i,
      /declaração.*licitei/i,
    ],
    docPatterns: [
      /licitei\.com\.br/i,
      /portal\.licitei/i,
    ],
  },
  licitanet: {
    name: "LicitaNet",
    patterns: [
      /licitanet/i,
      /lance.*fácil/i,
      /lancefacil/i,
    ],
    docPatterns: [
      /licitanet\.com\.br/i,
    ],
  },
  alertaLicitacao: {
    name: "Alerta Licitação",
    patterns: [
      /alerta.*licitação/i,
      /alertalicitacao/i,
      /boina.*azul/i,
    ],
    docPatterns: [],
  },
  lanceFacil: {
    name: "Lance Fácil",
    patterns: [
      /lance.*fácil/i,
      /lancefacil/i,
      /robô.*lance/i,
    ],
    docPatterns: [
      /lancefacil\.com\.br/i,
    ],
  },
  licitaia: {
    name: "LicitaIA",
    patterns: [
      /licitaia/i,
      /arya.*assistente/i,
    ],
    docPatterns: [
      /licitaia\.app/i,
    ],
  },
  comprasnet: {
    name: "ComprasNet (SERPRO)",
    patterns: [
      /comprasnet/i,
      /serpro/i,
    ],
    docPatterns: [
      /comprasnet\.governo/i,
    ],
  },
  portalNacional: {
    name: "Portal Nacional (PNCP)",
    patterns: [
      /portal.*nacional/i,
      /pncp/i,
    ],
    docPatterns: [
      /pncp\.gov\.br/i,
    ],
  },
  bidspro: {
    name: "BidsPro",
    patterns: [
      /bidspro/i,
      /bids.*pro/i,
    ],
    docPatterns: [],
  },
  gestaoclick: {
    name: "GestãoClick",
    patterns: [
      /gestaoclick/i,
      /gestão.*click/i,
    ],
    docPatterns: [
      /gestaoclick\.com\.br/i,
    ],
  },
  simplifica: {
    name: "SimplificaGestão",
    patterns: [
      /simplifica.*gestão/i,
      /simplificagestao/i,
    ],
    docPatterns: [],
  },
};

/**
 * Analisa texto de documentos/propostas para detectar sistema
 */
export function detectSystemFromText(text: string): SystemSignature | null {
  const lowerText = text.toLowerCase();
  
  for (const [key, system] of Object.entries(KNOWN_SYSTEMS)) {
    for (const pattern of system.patterns) {
      if (pattern.test(lowerText)) {
        return {
          name: system.name,
          confidence: "high",
          indicators: [`Pattern match: ${pattern.source}`],
        };
      }
    }
  }
  
  return null;
}

/**
 * Analisa URL ou domínio para detectar sistema
 */
export function detectSystemFromUrl(url: string): SystemSignature | null {
  const lowerUrl = url.toLowerCase();
  
  for (const [key, system] of Object.entries(KNOWN_SYSTEMS)) {
    for (const pattern of system.docPatterns) {
      if (pattern.test(lowerUrl)) {
        return {
          name: system.name,
          confidence: "high",
          indicators: [`URL pattern: ${pattern.source}`],
        };
      }
    }
  }
  
  return null;
}

/**
 * Analisa metadados de PDF para detectar sistema gerador
 */
export function detectSystemFromPdfMetadata(metadata: any): SystemSignature | null {
  const producer = metadata?.Producer?.toLowerCase() || "";
  const creator = metadata?.Creator?.toLowerCase() || "";
  const software = `${producer} ${creator}`;
  
  // Sistemas que deixam metadados específicos
  if (software.includes("licitei")) {
    return { name: "Licitei", confidence: "high", indicators: ["PDF Producer"] };
  }
  if (software.includes("licitanet") || software.includes("lance facil")) {
    return { name: "LicitaNet/LanceFácil", confidence: "high", indicators: ["PDF Producer"] };
  }
  
  // Softwares genéricos de PDF (indica que pode ser manual)
  if (software.includes("microsoft") || software.includes("word") || software.includes("excel")) {
    return { name: "Documento Manual (Office)", confidence: "medium", indicators: ["Microsoft Office"] };
  }
  
  return null;
}

/**
 * Inferência baseada em volume e padrão de vitórias
 */
export function inferSystemFromBehavior(
  totalContratos: number,
  contratosPorAno: number,
  orgaosDiferentes: number
): SystemSignature | null {
  // Empresas com muitos contratos (>20/ano) provavelmente usam sistema
  if (contratosPorAno > 20) {
    return {
      name: "Sistema Profissional (não identificado)",
      confidence: "low",
      indicators: [`${contratosPorAno} contratos/ano sugere automação`],
    };
  }
  
  // Empresas com poucos contratos e poucos órgãos = provavelmente manual
  if (contratosPorAno < 5 && orgaosDiferentes < 3) {
    return {
      name: "Processo Manual (sem sistema detectado)",
      confidence: "medium",
      indicators: ["Baixo volume, poucos órgãos"],
    };
  }
  
  return null;
}

/**
 * Detecta sistema baseado em múltiplas fontes de dados
 */
export function detectVendorSystem(
  options: {
    documentText?: string;
    pdfMetadata?: any;
    urls?: string[];
    totalContratos?: number;
    contratosPorAno?: number;
    orgaosDiferentes?: number;
  }
): SystemSignature | null {
  const results: SystemSignature[] = [];
  
  // Análise de texto
  if (options.documentText) {
    const textResult = detectSystemFromText(options.documentText);
    if (textResult) results.push(textResult);
  }
  
  // Análise de metadados PDF
  if (options.pdfMetadata) {
    const pdfResult = detectSystemFromPdfMetadata(options.pdfMetadata);
    if (pdfResult) results.push(pdfResult);
  }
  
  // Análise de URLs
  if (options.urls?.length) {
    for (const url of options.urls) {
      const urlResult = detectSystemFromUrl(url);
      if (urlResult) results.push(urlResult);
    }
  }
  
  // Inferência comportamental
  if (options.contratosPorAno !== undefined && options.orgaosDiferentes !== undefined) {
    const behaviorResult = inferSystemFromBehavior(
      options.totalContratos || 0,
      options.contratosPorAno,
      options.orgaosDiferentes
    );
    if (behaviorResult) results.push(behaviorResult);
  }
  
  // Retorna o resultado com maior confiança
  const confidenceOrder = { high: 3, medium: 2, low: 1 };
  results.sort((a, b) => confidenceOrder[b.confidence] - confidenceOrder[a.confidence]);
  
  return results[0] || null;
}

/**
 * Gera relatório de sistemas detectados para uma lista de fornecedores
 */
export function generateSystemReport(
  fornecedores: Array<{
    cnpj: string;
    nome: string;
    totalContratos: number;
    documentoTexto?: string;
    pdfMetadata?: any;
  }>
): Map<string, SystemSignature> {
  const report = new Map<string, SystemSignature>();
  
  for (const forn of fornecedores) {
    const system = detectVendorSystem({
      documentText: forn.documentoTexto,
      pdfMetadata: forn.pdfMetadata,
      totalContratos: forn.totalContratos,
      contratosPorAno: forn.totalContratos, // assumindo dados de 1 ano
      orgaosDiferentes: 1, // placeholder
    });
    
    if (system) {
      report.set(forn.cnpj, system);
    }
  }
  
  return report;
}

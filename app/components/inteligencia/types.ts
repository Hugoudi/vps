export type RadarEntry = {
  orgaoNome: string;
  keyword: string;
  uf?: string | null;
  ocorrencias: number;
  intervaloDias: number;
  proximaEstimada: string | null;
  valorTotalAccumulado: number;
  lastUrl: string | null;
  lastDataPub: string | null;
  fonteDados?: string;
  atualizadoEm?: string;
  stale?: boolean;
  staleReason?: string;
};

export type PcaMatch = {
  id: string;
  orgaoCnpj: string;
  orgaoNome: string;
  descricao: string;
  valorTotal: number;
  matchedKeyword: string;
  pncpOrgaoUrl: string;
  dataDesejada: string | null;
  createdAt: string;
  categoriaItem: string | null;
  sequencialPca: number;
  numeroItem: number;
  // ── Enriquecimento via RadarOrgao ──
  nicho: string | null;              // TI, Saúde, etc.
  cicloDias: number | null;         // intervalo médio entre compras
  ocorrencias: number | null;        // histórico de compras
  previsaoPublicacao: string | null; // data estimada de publicação
  confianca: "alta" | "média" | "baixa"; // baseado em ocorrências
};

export type CnpjData = {
  cnpj: string;
  cnpjFormatado?: string;
  error?: string;
  empresa?: {
    razaoSocial: string | null;
    nomeFantasia: string | null;
    cep?: string | null;
    telefone?: string | null;
    email?: string | null;
    capitalSocial?: string | null;
    dataAbertura?: string | null;
    naturezaJuridica?: string | null;
    porte: string | null;
    municipio: string | null;
    uf: string | null;
    situacao: string | null;
    cnae: string | null;
  } | null;
  totalOcorrencias: number;
  totalPncp?: number;
  totalInterno?: number;
  regioes: Array<{
    uf: string;
    ocorrencias: number;
    orgaos?: string[];
    objetos?: string[];
    samples: any[];
  }>;
  licitacoesRecentes?: Array<{
    numeroControle: string;
    orgao: string;
    objeto: string;
    valor: number;
    uf: string;
    data: string | null;
    modalidade: string | null;
    pncpUrl: string | null;
  }>;
  produtos?: any[];
  mediaValores: number | null;
  fonte?: string;
};

export type RegionData = {
  produto: string;
  regioes: Array<{
    uf: string;
    ocorrencias: number;
    precoMin: number;
    precoMax: number;
    precoMedio: number;
    precoMediana: number;
    intensidade: number;
    orgaos: number;
  }>;
  totalItens: number;
  totalContratos: number;
  totalEncontrados?: number;
  valorMedio: number;
  valorMin: number;
  valorMax: number;
  marcas: Array<{ marca: string; count: number; precoMedio: number }>;
  maisCaroEm?: { uf: string; precoMedio: number } | null;
  maisBaratoEm?: { uf: string; precoMedio: number } | null;
  itens?: Array<{
    descricao: string;
    specs?: Record<string, string>;
    uf: string;
    orgao: string;
    valorHomologado: number | null;
    valorEstimado: number | null;
    valor: number;
    valorTotal?: number | null;
    valorEdital?: number | null;
    quantidade?: number | null;
    unidade?: string | null;
    numeroEdital?: string | null;
    dataPublicacao?: string | null;
    marca?: string | null;
    modelo?: string | null;
    pncpUrl: string | null;
    compraKey?: string | null;
    vencedorNome?: string | null;
    vencedorCnpj?: string | null;
  }>;
  semTermo?: boolean;
};

export type CompetitorData = {
  termo: string;
  uf: string;
  periodo?: string;
  totalLicitacoes: number;
  totalOrgaos: number;
  tempoAnaliseMs: number;
  orgaos: Array<{
    cnpj: string;
    razaoSocial: string;
    totalCompras: number;
    valorTotalEstimado: number;
    valorMedioEstimado: number;
    ufs: string[];
    ufsCount: number;
    produtos: string[];
    ultimaPublicacao: string | null;
    atividadeRecente: boolean;
  }>;
  atuacaoNacional: any[];
  recomendacoes: string[];
  observacao?: string;
};

export type WinnersData = {
  error?: string;
  termo: string;
  uf: string;
  periodo?: string;
  observacao?: string;
  totalContratosEncontrados: number;
  totalContratosAnalisados: number;
  totalContratosCobertura?: number;
  contratosComFornecedor: number;
  totalFornecedores: number;
  cacheHits?: number;
  cacheMiss?: number;
  coberturaPct?: number;
  tempoAnaliseMs: number;
  fonte: string;
  fornecedores: Array<{
    cnpj: string;
    razaoSocial: string;
    totalVitorias: number;
    valorTotal: number;
    valorMedio: number;
    menorValor: number;
    maiorValor: number;
    ufs: string[];
    ufsCount: number;
    orgaos: string[];
    orgaosCount: number;
    produtos: string[];
    ultimaVitoria: string | null;
    atividadeRecente: boolean;
    licitacoes: Array<{
      numeroControle: string;
      orgao: string;
      objeto: string;
      valor: number;
      data: string;
      uf: string;
      modalidade: string | null;
    }>;
  }>;
  insights: string[];
};

export type NichosRegionData = {
  ano: number;
  totalRegioes: number;
  totalRegistros: number;
  regioes: Array<{
    uf: string;
    totalOcorrencias: number;
    nichos: Array<{
      nicho: string;
      ocorrencias: number;
      precoMedio: number;
      ticketTotal: number;
      tendencia: "alta" | "estavel" | "queda";
      exemplos: string[];
      marcas: Array<{ marca: string; ocorrencias: number; precoMedio: number; modelos: string[] }>;
    }>;
  }>;
};

export type RaioXData = {
  cnpj: string;
  cnpjFormatado: string;
  empresa: {
    razaoSocial: string | null;
    nomeFantasia: string | null;
    porte: string | null;
    municipio: string | null;
    uf: string | null;
    situacao: string | null;
    cnae: string | null;
    cnaeSubclasse: string | null;
    cnaesSecundarios: Array<{ codigo: string; descricao: string }>;
    telefone: string | null;
    email: string | null;
    logradouro: string | null;
    numero: string | null;
    bairro: string | null;
    cep: string | null;
    naturezaJuridica: string | null;
    dataAbertura: string | null;
    capitalSocial: string | null;
    simplesNacional: boolean;
    mei: boolean;
    socios: Array<{
      nome: string | null;
      tipo: string | null;
      qualificacao: string | null;
      dataEntrada: string | null;
      faixaEtaria: string | null;
      cpfMascarado: string | null;
    }>;
    cnpjRaiz: string;
  } | null;
  fonteEmpresa: "cnpjws" | "pncp" | "receitaws" | null;
  notaEmpresa: string;
  notaSocios?: string;
  resumo: {
    totalLicitacoesGanhas: number;
    valorTotalVendido: number;
    valorMedioLicitacao: number;
    totalOrgaosAtendidos: number;
    totalUfsAtendidas: number;
    riscoConcentracao: "alto" | "médio" | "baixo";
    ncmsIdentificados: string[];
  };
  topOrgaos: Array<{
    nome: string;
    totalLicitacoes: number;
    valorTotal: number;
    percentual: number;
    ufs: string[];
  }>;
  atuacaoPorUf: Array<{ uf: string; totalLicitacoes: number; valorTotal: number }>;
  sazonalidade: Array<{ mes: string; count: number }>;
  evolucaoAnual: Array<{ ano: number; totalLicitacoes: number; valorTotal: number }>;
  licitacoesRecentes: Array<{
    numeroControle: string;
    orgao: string;
    objeto: string;
    valor: number;
    uf: string;
    data: string | null;
    modalidade: string | null;
    pncpUrl: string | null;
  }>;
  analiseImportacoes: Array<{
    ncm: string;
    descricao: string | null;
    totalImportadoUSD: number;
    totalImportadoBRL: number;
    totalKG: number;
    paisesOrigem: Array<{ pais: string; valorFOB: number }>;
    valorMedioVendaBRL: number | null;
    custoPorKgBRL: number | null;
    margemEstimadaPct: number | null;
  }>;
  itensVendidos: Array<{
    descricao: string;
    marca: string | null;
    modelo: string | null;
    valorUnitario: number;
    quantidadeTotal: number;
    valorTotal: number;
    ocorrencias: number;
  }>;
  concorrentes: Array<{ cnpj: string; nome: string; contratos: number; valorTotal: number }>;
  sancoes: Array<{ fonte: string; tipo: string; orgao: string; dataInicio: string; dataFim: string | null; fundamentacao: string }>;
  vinculosGoverno: Array<{ socio: string; qualificacao: string | null; matches: Array<{ nome: string; orgao: string; cargo: string; situacao: string }> }>;
  redFlags: Array<{ nivel: "critico" | "alto" | "medio" | "info"; categoria: string; descricao: string }>;
  incentivosFiscais: { regime: string; incentivos: string[]; observacao: string };
  vantagemCompetitiva: {
    temVantagem: boolean; ufEmpresa: string; ufAlvo: string;
    regimeEmpresa: string; cargaEmpresaEstimada: string; cargaLocalEstimada: string;
    vantagemPctEstimada: number; freteEstimadoPct: number; saldoVantagemPct: number;
    incentivosEstaduais: string[]; explicacao: string[]; recomendacao: string;
  } | null;
  empresasFamiliares: Array<{
    cnpj: string; cnpjFormatado: string; razaoSocial: string;
    uf: string | null; municipio: string | null; abertura: string | null;
    capital: string | null; simplesNacional: boolean;
    totalContratos: number; valorTotal: number;
    socios: Array<{ nome: string | null; qualificacao: string | null }>;
  }>;
  fornecedoresDoConcorrente?: {
    totalCompras: number;
    fornecedores: Array<{
      cnpj: string;
      nome: string;
      totalContratos: number;
      valorTotal: number;
      licitacoes: Array<{
        numeroControle: string;
        objeto: string;
        valor: number;
        data: string | null;
        uf: string;
      }>;
    }>;
  };
  insights: string[];
  tempoAnaliseMs: number;
  notaTransparencia?: string;
  nota?: string;
  error?: string;
};

export type BenchmarkData = {
  termo: string;
  uf: string;
  periodo: string;
  fontes: { contratos: number; atas: number; editais: number; totalUnicos: number };
  documentosAnalisados: number;
  itensHomologados: number;
  gruposIdentificados: number;
  precoGeral: { min: number; max: number; medio: number };
  tempoAnaliseMs: number;
  fonteDescricao: string;
  agregados: Array<{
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
    amostras: Array<{
      numeroItem: number;
      descricao: string;
      marca: string | null;
      modelo: string | null;
      quantidadeHomologada: number;
      valorUnitarioEstimado: number;
      valorTotalEstimado: number;
      valorUnitarioHomologado: number;
      valorTotalHomologado: number;
      variacaoPercentual: number;
      fornecedorCnpj: string | null;
      fornecedorNome: string | null;
      orgaoNome: string;
      orgaoCnpj: string;
      numeroControle: string;
      uf: string;
    }>;
  }>;
  insights: string[];
  error?: string;
};

export type FracassadasData = {
  total: number;
  periodo?: { dias: number };
  porUf: { uf: string; total: number; desertas: number; fracassadas: number; valorTotal: number }[];
  porObjeto: { objeto: string; ocorrencias: number; ufs: string[]; valorMedio: number; situacoes: string[] }[];
  itens: { objeto: string; orgao: string; uf: string; municipio?: string; valor?: number; situacao?: string; modalidade?: string; data: string; url: string }[];
  message?: string;
};

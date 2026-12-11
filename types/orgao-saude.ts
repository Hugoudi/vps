export type OrgaoRisco = "baixo" | "moderado" | "alto" | "critico" | "sem_dados";

export interface OrgaoSaudeResult {
  cnpj: string;
  nomeOrgao: string;
  risco: OrgaoRisco;
  dataCalculo: string; // ISO string

  // Dados BrasilAPI
  cnpjStatus: "ativa" | "baixada" | "suspensa" | "inapta" | "desconhecido";
  porte: string;
  naturezaJuridica: string;
  dataAbertura: string | null;

  // Dados SICONFI (podem ser null se não disponíveis)
  siconfi: {
    disponivel: boolean;
    periodo: string | null;
    receita: number | null;
    despesa: number | null;
    saldoCaixa: number | null;
    restosAPagar: number | null;
    // Indicadores calculados (0-100, null se sem dados)
    indicadorCaixa: number | null;       // meses de caixa
    indicadorFiscal: number | null;      // receita/despesa ratio
    indicadorRestos: number | null;      // restos a pagar vs receita
  };

  // CAPAG — Capacidade de Pagamento (Tesouro Nacional)
  capag: {
    disponivel: boolean;
    classificacao: "A" | "B" | "C" | "D" | null; // classificação final
    endividamento: "A" | "B" | "C" | null;        // indicador de endividamento
    poupancaCorrente: "A" | "B" | "C" | null;     // poupança corrente
    liquidez: "A" | "B" | "C" | null;             // liquidez
    // Valores brutos de cada indicador (mesmos exibidos no site CAPAG)
    dcRclRatio: number | null;        // I1: DC/RCL (ex: 0.453 = 45,3%)
    poupancaRatio: number | null;     // I2: (Rec-Desp)/Rec (ex: 0.123 = 12,3%)
    liquidezRatio: number | null;     // I3: RP/Caixa (ex: 0.40 = 40%)
    exercicio: number | null;
    metodo: "rreo+rgf" | "rreo_apenas" | null; // como foi calculado
  } | null;

  // Indicadores calculados
  indicadores: {
    cadastral: number;    // 0-100 — baseado no CNPJ status
    fiscal: number | null;  // 0-100 — baseado nos dados SICONFI
  };

  // Avisos e observações
  avisos: string[];
  fonteDados: string;
}

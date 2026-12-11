// Casa documentos exigidos no edital com certidões da carteira.
// Cada regra cobre um tipo clássico de certidão de habilitação; um documento
// pode exigir várias (ex: "certidões federal, estadual e municipal").

type Regra = { id: string; test: (t: string) => boolean };

const REGRAS: Regra[] = [
  {
    id: "federal",
    test: (t) =>
      /federal|uni[aã]o|receita|pgfn|tributos federais|d[íi]vida ativa/i.test(t),
  },
  {
    id: "fgts",
    test: (t) => /fgts|fundo de garantia|\bcrf\b/i.test(t),
  },
  {
    id: "trabalhista",
    test: (t) => /trabalh|cndt|\btst\b/i.test(t),
  },
  {
    id: "municipal",
    test: (t) => /municipal|prefeitura|\biss\b|iptu|tributos municipais/i.test(t),
  },
  {
    id: "estadual",
    // "fazenda" sozinha é ambígua — só conta estadual se não for municipal
    test: (t) =>
      /estadual|icms|sefaz/i.test(t) ||
      (/fazenda/i.test(t) && !/municipal|prefeitura/i.test(t)),
  },
  {
    id: "falencia",
    test: (t) => /fal[êe]ncia|recupera[çc][aã]o|concordata/i.test(t),
  },
  {
    id: "tcu",
    test: (t) => /\btcu\b|tribunal de contas/i.test(t),
  },
];

export function categoriasDe(texto: string): string[] {
  return REGRAS.filter((r) => r.test(texto)).map((r) => r.id);
}

export interface CertidaoMin {
  tipo: string;
  orgaoEmissor: string;
  status?: string;
  diasRestantes?: number;
  dataVencimento?: string;
}

// Devolve as certidões da carteira que atendem o documento exigido.
// Match por categoria compartilhada (federal↔federal, fgts↔fgts...).
export function matchCertidoes<T extends CertidaoMin>(
  docTexto: string,
  certidoes: T[]
): T[] {
  const cats = categoriasDe(docTexto);
  if (!cats.length) return [];
  return certidoes.filter((c) => {
    const certCats = categoriasDe(`${c.tipo} ${c.orgaoEmissor}`);
    return certCats.some((cc) => cats.includes(cc));
  });
}

export type EmissorRenovacao = "tst" | "federal";

// Qual emissor automático atende essa certidão (null = renovação manual).
// Só lógica de match — usado tanto pela API quanto pela página.
export function emissorPara(tipo: string, orgaoEmissor: string): EmissorRenovacao | null {
  const cats = categoriasDe(`${tipo} ${orgaoEmissor}`);
  if (cats.includes("trabalhista")) return "tst";
  if (cats.includes("federal")) return "federal";
  return null;
}

// Custo ao usuário por emissor — exibido na UI antes de renovar.
export const EMISSOR_INFO: Record<EmissorRenovacao, { nome: string; pago: boolean }> = {
  tst: { nome: "TST — Justiça do Trabalho", pago: false },
  federal: { nome: "Receita Federal / PGFN", pago: true },
};

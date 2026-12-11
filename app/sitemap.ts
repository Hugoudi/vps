import { MetadataRoute } from "next";
import { prisma } from "@/lib/db";

/**
 * Sitemap das páginas públicas de homologação.
 *
 * Por que existe: `app/homologacao/[cnpj]/[ano]/[seq]/page.tsx` renderiza uma
 * página pública por contrato do PNCP, com órgão, objeto, valor, itens,
 * histórico do fornecedor e concorrentes. O cache tem 168.155 contratos de
 * 49.334 fornecedores e 6.443 órgãos — e o sitemap listava 4 URLs estáticas,
 * então o Google não descobria nenhuma delas. É o único canal de aquisição
 * com CAC perto de zero: o fornecedor procura o próprio nome, o concorrente
 * que ganhou dele ou o número do edital, cai na página e vê o dossiê.
 *
 * Paginação: o protocolo limita 50.000 URLs por arquivo, então usamos
 * `generateSitemaps` — o Next publica /sitemap/0.xml, /sitemap/1.xml, …
 * e o robots.ts aponta para /sitemap.xml, que vira o índice.
 */

const BASE_URL = "https://www.liciteagora.com.br";
const CHUNK = 40_000;

// Revalida diariamente: o PNCP publica contratos novos todo dia útil.
export const revalidate = 86400;

const STATIC_PAGES: MetadataRoute.Sitemap = [
  { url: BASE_URL, lastModified: new Date(), changeFrequency: "weekly", priority: 1.0 },
  { url: `${BASE_URL}/apresentacao`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.7 },
  { url: `${BASE_URL}/login`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.3 },
  { url: `${BASE_URL}/signup`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.5 },
];

export async function generateSitemaps() {
  try {
    const total = await prisma.pncpContratoCache.count();
    const paginas = Math.max(1, Math.ceil(total / CHUNK));
    return Array.from({ length: paginas }, (_, id) => ({ id }));
  } catch {
    // Banco indisponível no build: publica ao menos as páginas estáticas em
    // vez de quebrar o deploy inteiro por causa do sitemap.
    return [{ id: 0 }];
  }
}

/**
 * Converte o identificador do PNCP de volta para a rota pública.
 * Formato gravado: `CNPJ-2-SEQUENCIAL/ANO` (ver fetchData da página, que
 * remonta `${cnpj}-2-${seq.padStart(6,"0")}/${ano}`).
 */
function rotaDoContrato(numeroControlePNCP: string): string | null {
  const m = /^(\d{14})-\d+-(\d+)\/(\d{4})$/.exec(numeroControlePNCP);
  if (!m) return null;
  const [, cnpj, seq, ano] = m;
  return `${BASE_URL}/homologacao/${cnpj}/${ano}/${Number(seq)}`;
}

export default async function sitemap({ id }: { id: number }): Promise<MetadataRoute.Sitemap> {
  let contratos: MetadataRoute.Sitemap = [];

  try {
    const rows = await prisma.pncpContratoCache.findMany({
      select: { numeroControlePNCP: true, dataPublicacao: true, enrichedAt: true },
      orderBy: { dataPublicacao: "desc" },
      skip: id * CHUNK,
      take: CHUNK,
    });

    contratos = rows.flatMap((r) => {
      const url = rotaDoContrato(r.numeroControlePNCP);
      if (!url) return [];
      return [{
        url,
        lastModified: r.enrichedAt ?? r.dataPublicacao ?? new Date(),
        changeFrequency: "monthly" as const,
        priority: 0.6,
      }];
    });
  } catch {
    contratos = [];
  }

  // As estáticas entram só no primeiro arquivo, para não duplicar.
  return id === 0 ? [...STATIC_PAGES, ...contratos] : contratos;
}

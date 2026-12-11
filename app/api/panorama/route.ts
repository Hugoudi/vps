/**
 * POST /api/panorama
 *
 * Retorna panorama completo de um termo de busca:
 * - FUTURO: PCA (planos de contratacao)
 * - PRESENTE: licitacoes abertas no PNCP
 * - PASSADO: preco praticado, vencedores, volume
 * - DESCOBERTO: licitacoes fracassadas/desertas
 *
 * Tudo em uma unica resposta, buscando em tempo real
 * e complementando com dados do banco (minimo 6 meses).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 55;

const MINIMO_MESES = 6;
const DIAS_RETROATIVO = MINIMO_MESES * 30;

interface PanoramaRequest {
  termo: string;
  uf?: string;
}

// ── Helpers ───────────────────────────────────────────────

function normalizarTermo(t: string) {
  return t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function contemTermo(texto: string | null, termo: string): boolean {
  if (!texto) return false;
  const n = normalizarTermo(texto);
  const termos = normalizarTermo(termo).split(/\s+/);
  return termos.every((t) => n.includes(t));
}

// Busca contratos no banco (minimo 6 meses)
async function buscarPassado(termo: string, uf?: string) {
  const desde = new Date(Date.now() - DIAS_RETROATIVO * 24 * 60 * 60 * 1000);

  const where: any = {
    dataPublicacao: { gte: desde },
    objeto: { not: null },
  };
  if (uf) where.ufOrgao = uf;

  // Busca todos os contratos do periodo (limitado para performance)
  const contratos = await prisma.pncpContratoCache.findMany({
    where,
    select: {
      id: true,
      objeto: true,
      valorGlobal: true,
      dataPublicacao: true,
      cnpjFornecedor: true,
      nomeFornecedor: true,
      cnpjOrgao: true,
      nomeOrgao: true,
      ufOrgao: true,
      municipioOrgao: true,
      segmento: true,
    },
    orderBy: { dataPublicacao: "desc" },
    take: 2000,
  });

  // Filtra por termo na aplicacao (ilike nao funciona bem com acentos)
  const filtrados = contratos.filter((c) => contemTermo(c.objeto, termo));

  if (filtrados.length === 0) {
    return {
      count: 0,
      precoMedio: null,
      faixa: null,
      topVencedores: [],
      ufs: {},
      ultimos: [],
    };
  }

  // Calcula estatisticas
  const valores = filtrados
    .map((c) => c.valorGlobal)
    .filter((v): v is number => v != null && v > 0);

  const precoMedio = valores.length > 0
    ? valores.reduce((a, b) => a + b, 0) / valores.length
    : null;

  const faixa = valores.length > 0
    ? { min: Math.min(...valores), max: Math.max(...valores) }
    : null;

  // Top vencedores
  const vencedoresMap = new Map<string, { nome: string; count: number; valorTotal: number }>();
  for (const c of filtrados) {
    if (!c.cnpjFornecedor) continue;
    const ex = vencedoresMap.get(c.cnpjFornecedor);
    if (ex) {
      ex.count++;
      ex.valorTotal += c.valorGlobal ?? 0;
    } else {
      vencedoresMap.set(c.cnpjFornecedor, {
        nome: c.nomeFornecedor || "Desconhecido",
        count: 1,
        valorTotal: c.valorGlobal ?? 0,
      });
    }
  }
  const topVencedores = Array.from(vencedoresMap.entries())
    .map(([cnpj, d]) => ({ cnpj, ...d }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  // Por UF
  const ufs: Record<string, number> = {};
  for (const c of filtrados) {
    const u = c.ufOrgao || "N/A";
    ufs[u] = (ufs[u] || 0) + 1;
  }

  // Ultimos 10
  const ultimos = filtrados.slice(0, 10).map((c) => ({
    objeto: c.objeto,
    valor: c.valorGlobal,
    orgao: c.nomeOrgao,
    uf: c.ufOrgao,
    data: c.dataPublicacao.toISOString().slice(0, 10),
  }));

  return {
    count: filtrados.length,
    precoMedio,
    faixa,
    topVencedores,
    ufs,
    ultimos,
  };
}

// Busca PCA no banco
async function buscarFuturo(termo: string, orgId?: string) {
  const desde = new Date(Date.now() - DIAS_RETROATIVO * 24 * 60 * 60 * 1000);

  const where: any = {
    createdAt: { gte: desde },
    matchedKeyword: { not: null },
  };
  if (orgId) where.organizationId = orgId;

  const matches = await prisma.pcaMatch.findMany({
    where,
    select: {
      id: true,
      matchedKeyword: true,
      orgaoNome: true,
      orgaoCnpj: true,
      valorTotal: true,
      descricao: true,
      dataDesejada: true,
      categoriaItem: true,
    },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });

  // Filtra por termo
  const filtrados = matches.filter(
    (m) =>
      contemTermo(m.matchedKeyword, termo) ||
      contemTermo(m.descricao, termo)
  );

  if (filtrados.length === 0) {
    return { count: 0, valorTotal: 0, orgaos: [], porUf: {}, primeirasCompras: [] };
  }

  const totalValor = filtrados.reduce((s, m) => s + (m.valorTotal ?? 0), 0);

  const orgaosMap = new Map<string, { nome: string; cnpj: string; count: number; valor: number }>();
  for (const m of filtrados) {
    const key = m.orgaoCnpj || m.orgaoNome || "unknown";
    const ex = orgaosMap.get(key);
    if (ex) {
      ex.count++;
      ex.valor += m.valorTotal ?? 0;
    } else {
      orgaosMap.set(key, {
        nome: m.orgaoNome || "Desconhecido",
        cnpj: m.orgaoCnpj || "",
        count: 1,
        valor: m.valorTotal ?? 0,
      });
    }
  }
  const orgaos = Array.from(orgaosMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  const porUf: Record<string, number> = {}; // PCA nao tem UF direto, tentar extrair de pncpOrgaoUrl se disponivel

  const primeirasCompras = filtrados
    .filter((m) => m.dataDesejada)
    .sort((a, b) => new Date(a.dataDesejada!).getTime() - new Date(b.dataDesejada!).getTime())
    .slice(0, 10)
    .map((m) => ({
      orgao: m.orgaoNome,
      objeto: m.descricao,
      valor: m.valorTotal,
      data: m.dataDesejada,
    }));

  return {
    count: filtrados.length,
    valorTotal: totalValor,
    orgaos,
    porUf,
    primeirasCompras,
  };
}

// Busca licitacoes abertas em tempo real no PNCP
async function buscarPresente(termo: string, uf?: string) {
  const hoje = new Date();
  const future = new Date(hoje.getTime() + 365 * 24 * 60 * 60 * 1000);
  const hojeFmt = hoje.toISOString().slice(0, 10).replace(/-/g, "");
  const futureFmt = future.toISOString().slice(0, 10).replace(/-/g, "");

  // Busca propostas abertas (contratacoes/proposta)
  const ufParam = uf ? `&uf=${encodeURIComponent(uf)}` : "";
  const url = `https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataInicial=${hojeFmt}&dataFinal=${futureFmt}&tamanhoPagina=50&pagina=1${ufParam}`;

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { count: 0, licitacoes: [], erro: `PNCP respondeu ${res.status}` };

    const json = await res.json().catch(() => null);
    if (!json?.data) return { count: 0, licitacoes: [] };

    // Filtra por termo no cliente (a API do PNCP nao suporta busca por termo em propostas)
    const filtrados = (json.data as any[]).filter((p: any) => {
      const texto = `${p.objetoCompra || ""} ${p.orgaoEntidade?.razaoSocial || ""}`;
      return contemTermo(texto, termo);
    });

    const licitacoes = filtrados.slice(0, 20).map((p: any) => ({
      numeroCompra: p.numeroCompra,
      objeto: p.objetoCompra,
      orgao: p.orgaoEntidade?.razaoSocial,
      cnpjOrgao: p.orgaoEntidade?.cnpj,
      uf: p.orgaoEntidade?.ufSigla,
      municipio: p.unidadeOrgao?.municipioNome,
      valorEstimado: p.valorTotalEstimado,
      dataEncerramento: p.dataEncerramentoProposta,
      modalidade: p.modalidadeId === 6 ? "Eletronico" : "Presencial",
      link: `https://pncp.gov.br/app/editais/${p.orgaoEntidade?.cnpj}/${p.sequencialCompra}/${p.anoCompra}`,
    }));

    return {
      count: filtrados.length,
      totalDisponivel: json.data.length,
      licitacoes,
    };
  } catch (e: any) {
    return { count: 0, licitacoes: [], erro: e.message };
  }
}

// Busca fracassadas/desertas em tempo real
async function buscarDescoberto(termo: string, uf?: string) {
  // Usa a API de fracassadas existente
  const dias = 180; // 6 meses
  const params = new URLSearchParams();
  if (uf) params.set("uf", uf);
  params.set("termo", termo);
  params.set("dias", String(dias));

  try {
    const res = await fetch(`http://localhost:3000/api/market-price/fracassadas?${params.toString()}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { count: 0, itens: [], erro: `API fracassadas respondeu ${res.status}` };

    const json = await res.json().catch(() => null);
    if (!json) return { count: 0, itens: [] };

    return {
      count: json.total ?? 0,
      periodo: json.periodo,
      porUf: json.porUf ?? [],
      itens: (json.itens ?? []).slice(0, 10).map((it: any) => ({
        objeto: it.objeto,
        situacao: it.situacao,
        orgao: it.orgao,
        uf: it.uf,
        municipio: it.municipio,
        valor: it.valor,
        url: it.url,
      })),
    };
  } catch (e: any) {
    return { count: 0, itens: [], erro: e.message };
  }
}

// ── Handler principal ─────────────────────────────────────

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;

  const body = await req.json().catch(() => ({}));
  const termo = body?.termo?.trim();
  const uf = body?.uf?.trim() || undefined;

  if (!termo || termo.length < 2) {
    return NextResponse.json({ error: "Informe um termo de busca (min 2 caracteres)" }, { status: 400 });
  }

  // Busca tudo em paralelo
  const [presente, futuro, passado, descoberto] = await Promise.all([
    buscarPresente(termo, uf),
    buscarFuturo(termo, user.organizationId ?? undefined),
    buscarPassado(termo, uf),
    buscarDescoberto(termo, uf),
  ]);

  return NextResponse.json({
    ok: true,
    termo,
    uf: uf || null,
    coberturaDias: DIAS_RETROATIVO,
    resumo: {
      presente: presente.count,
      futuro: futuro.count,
      passado: passado.count,
      descoberto: descoberto.count,
      totalOportunidades: presente.count + futuro.count + descoberto.count,
    },
    presente,
    futuro,
    passado,
    descoberto,
  });
}

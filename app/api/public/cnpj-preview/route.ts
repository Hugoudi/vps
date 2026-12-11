/**
 * GET /api/public/cnpj-preview?cnpj=00000000000000[&termo=...][&uf=...]
 *
 * Preview público para a landing: o que o PNCP já registrou para um CNPJ
 * de fornecedor + editais abertos do segmento.
 * Read-only, rate-limited (10 req/IP/min), não expõe e-mail/telefone.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { fetchPncpOpenProposals, type PncpContratacao } from "@/lib/pncp";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

const STOPWORDS = new Set([
  "aquisicao","compra","contratacao","fornecimento","prestacao","servico","servicos",
  "material","materiais","secretaria","municipal","publica","necessidade","objeto",
  "registro","precos","preco","para","com","das","dos","uma","por","ate","fins",
  // termos de CNAE que casam com qualquer edital ("empresa especializada", "comércio varejista")
  "comercio","varejista","atacadista","especializado","especializada","outros","outras",
  "geral","nao","classificados","anteriormente","especificados","especificadas","produtos",
  "artigos","bens","equipamentos","diversos","diversas","empresa","empresas","tipo","tipos",
]);

function fmtCnpj(d: string) {
  return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8,12)}-${d.slice(12)}`;
}

function fmtBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Extrai termos de busca a partir do objeto/CNAE do último contrato
function extrairTermos(objeto: string | null, cnae: string | null): string[] {
  const fonte = `${objeto ?? ""} ${cnae ?? ""}`.toLowerCase();
  return fonte
    .split(/[\s,;./\-–—()\[\]]+/)
    .filter(t => t.length > 3 && !STOPWORDS.has(normalize(t)))
    .slice(0, 3);
}

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim()
    ?? req.headers.get("x-real-ip")
    ?? "unknown";

  const rl = await rateLimit(`cnpj-preview:${ip}`, 10, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Muitas consultas. Tente novamente em 1 minuto." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } },
    );
  }

  const { searchParams } = new URL(req.url);
  const cnpjRaw = searchParams.get("cnpj") ?? "";
  const digits = cnpjRaw.replace(/\D/g, "");
  const termoParam = (searchParams.get("termo") ?? "").trim();
  const ufParam = (searchParams.get("uf") ?? "").trim().toUpperCase() || undefined;

  if (digits.length !== 14) {
    return NextResponse.json({ error: "CNPJ precisa ter 14 dígitos." }, { status: 400 });
  }

  // Segundo limite por CNPJ consultado — mitiga enumeração mesmo quando o
  // rate limit por IP degrada para in-memory (sem Redis).
  const rlCnpj = await rateLimit(`cnpj-preview:cnpj:${digits}`, 30, 3_600_000);
  if (!rlCnpj.ok) {
    return NextResponse.json(
      { error: "Muitas consultas para este CNPJ. Tente mais tarde." },
      { status: 429 },
    );
  }

  try {
    // Contratos do fornecedor — aceita CNPJ em dígitos ou formatado
    const whereCnpj = { OR: [{ cnpjFornecedor: digits }, { cnpjFornecedor: fmtCnpj(digits) }] };
    const [contratos, totalRegistros, soma, minMax, porTipo] = await Promise.all([
      prisma.pncpContratoCache.findMany({
        where: whereCnpj,
        select: {
          nomeOrgao: true, ufOrgao: true, municipioOrgao: true,
          objeto: true, valorGlobal: true, dataPublicacao: true,
          tipoContratoNome: true, numeroControlePNCP: true,
          nomeFornecedor: true, nomeFantasiaFornecedor: true,
          cnaeDescricaoFornecedor: true, porteFornecedor: true,
        },
        orderBy: { dataPublicacao: "desc" },
        take: 200,
      }),
      prisma.pncpContratoCache.count({ where: whereCnpj }),
      prisma.pncpContratoCache.aggregate({ where: whereCnpj, _sum: { valorGlobal: true } }),
      prisma.pncpContratoCache.aggregate({
        where: whereCnpj,
        _min: { dataPublicacao: true }, _max: { dataPublicacao: true },
      }),
      prisma.pncpContratoCache.groupBy({ by: ["tipoContratoNome"], where: whereCnpj, _count: { _all: true } }),
    ]);

    // Breakdown por tipo de instrumento — atas, empenhos e contratos vivem no mesmo cache
    const tipos = {
      contratos: 0, atas: 0, empenhos: 0, aditivos: 0, outros: 0,
    };
    const classifica = (n: string) => {
      const t = n.toLowerCase();
      if (t.includes("ata")) return "atas" as const;
      if (t.includes("empenho")) return "empenhos" as const;
      if (t.includes("contrato") || t.includes("adesão") || t.includes("adesao") || t.includes("comodato") || t.includes("concessão") || t.includes("concessao") || t.includes("arrendamento")) return "contratos" as const;
      return "outros" as const;
    };
    for (const t of porTipo) {
      tipos[classifica(t.tipoContratoNome ?? "")] += t._count._all;
    }

    // Cache sem histórico: busca ao vivo no PNCP — /api/search indexa o niFornecedor.
    // É a mesma busca do portal público, então cobre atas/empenhos que o sync ainda não trouxe.
    // A API é instável (200 com corpo vazio) — retry por página com backoff curto.
    let contratosLive: { orgao: string; objeto: string; valor: number | null; data: string; tipo: string }[] = [];
    let liveTotal = 0;
    if (totalRegistros === 0) {
      const fetchPage = async (pagina: number) => {
        for (let tentativa = 0; tentativa < 3; tentativa++) {
          try {
            const r = await fetch(
              `https://pncp.gov.br/api/search/?tipos_documento=contrato&q=${digits}&pagina=${pagina}&tamanhoPagina=10`,
              { signal: AbortSignal.timeout(12000), headers: { Accept: "application/json" } },
            );
            if (!r.ok) continue;
            const j = await r.json().catch(() => null);
            if (j && Array.isArray(j.items)) return j;
          } catch { /* timeout/abort — tenta de novo */ }
          await new Promise(r2 => setTimeout(r2, 400 * (tentativa + 1)));
        }
        return null;
      };
      try {
        const seen = new Set<string>();
        for (let pagina = 1; pagina <= 3; pagina++) {
          const j = await fetchPage(pagina);
          if (!j?.items?.length) break;
          liveTotal = j.total ?? 0;
          for (const it of j.items) {
            const key = it.numero_controle_pncp ?? it.id;
            if (seen.has(key)) continue;
            seen.add(key);
            contratosLive.push({
              orgao: it.orgao_nome ?? "",
              objeto: it.description ?? it.title ?? "",
              valor: it.valor_global ?? null,
              data: it.data_publicacao_pncp ?? it.createdAt ?? null,
              tipo: it.tipo_contrato_nome ?? "Contrato",
            });
            tipos[classifica(it.tipo_contrato_nome ?? "")] += 1;
          }
          if (j.items.length < 10 || contratosLive.length >= liveTotal) break;
        }
      } catch { /* PNCP fora/timeout — segue com o que tiver */ }
    }

    const valorTotal = totalRegistros > 0
      ? (soma._sum.valorGlobal ?? 0)
      : contratosLive.reduce((a, c) => a + (c.valor ?? 0), 0);
    const anos = minMax._min.dataPublicacao && minMax._max.dataPublicacao
      ? new Date(minMax._max.dataPublicacao).getFullYear() - new Date(minMax._min.dataPublicacao).getFullYear() + 1
      : contratosLive.length > 1
        ? (() => {
            const ds = contratosLive.map(c => new Date(c.data).getFullYear()).filter(Boolean);
            return ds.length ? Math.max(...ds) - Math.min(...ds) + 1 : 0;
          })()
        : 0;
    const top3 = totalRegistros > 0
      ? [...contratos]
        .sort((a, b) => (b.valorGlobal ?? 0) - (a.valorGlobal ?? 0))
        .slice(0, 3)
        .map(c => ({
          orgao: c.nomeOrgao ?? "",
          objeto: c.objeto ?? "",
          valor: c.valorGlobal != null ? fmtBRL(c.valorGlobal) : null,
          data: c.dataPublicacao,
          tipo: c.tipoContratoNome ?? "Contrato",
        }))
      : [...contratosLive]
        .sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0))
        .slice(0, 3)
        .map(c => ({ ...c, valor: c.valor != null ? fmtBRL(c.valor) : null }));

    const totalFinal = totalRegistros > 0 ? totalRegistros : contratosLive.length;

    let razaoSocial = contratos[0]?.nomeFantasiaFornecedor || contratos[0]?.nomeFornecedor || null;
    let segmento = contratos[0]?.cnaeDescricaoFornecedor || null;

    // CNPJ sem histórico no cache: busca dados cadastrais na BrasilAPI (Receita)
    // para dar razão social + segmento e permitir scan de editais pelo CNAE.
    if (totalRegistros === 0 && !razaoSocial) {
      try {
        const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`, {
          headers: { "User-Agent": "LiciteAgora/1.0 (consulta publica de CNPJ)" },
          signal: AbortSignal.timeout(6000),
        });
        if (r.ok) {
          const cad = await r.json().catch(() => null);
          if (cad) {
            razaoSocial = cad.nome_fantasia || cad.razao_social || null;
            segmento = cad.cnae_fiscal_descricao || null;
          }
        }
      } catch { /* cadastro falhou — segue sem enriquecimento */ }
    }

    // Termos para o scan de editais: param explícito > tokens do objeto > CNAE
    const termos = termoParam
      ? [termoParam]
      : extrairTermos(contratos[0]?.objeto ?? contratosLive[0]?.objeto ?? null, segmento);

    // Scan de editais abertos (mesma lógica do welcome/scan, menos páginas p/ latência)
    let editais: { total: number; items: any[] } = { total: 0, items: [] };
    if (termos.length > 0) {
      const termosNorm = termos.map(t => ({
        full: normalize(t),
        tokens: t.split(/[\s,;]+/).map(normalize).filter(tt => tt.length >= 2),
      }));
      let contratacoes = await fetchPncpOpenProposals(3, ufParam, 90, 1);
      if (contratacoes.length === 0 && ufParam) {
        contratacoes = await fetchPncpOpenProposals(3, undefined, 90, 1);
      }
      const matches = contratacoes.filter((c: PncpContratacao) => {
        const obj = normalize(c.objetoCompra ?? "");
        const kw = normalize(c.palavrasChave ?? "");
        return termosNorm.some(t =>
          obj.includes(t.full) || kw.includes(t.full) ||
          t.tokens.some(tt => obj.includes(tt) || kw.includes(tt))
        );
      });
      matches.sort((a, b) => {
        const da = a.dataPublicacaoPncp ? new Date(a.dataPublicacaoPncp).getTime() : 0;
        const db = b.dataPublicacaoPncp ? new Date(b.dataPublicacaoPncp).getTime() : 0;
        return db - da;
      });
      editais = {
        total: matches.length,
        items: matches.slice(0, 5).map(c => ({
          orgao: c.orgaoEntidade?.razaoSocial ?? "",
          objeto: c.objetoCompra ?? "",
          valorEstimado: c.valorTotalEstimado ?? null,
          dataPublicacao: c.dataPublicacaoPncp ?? null,
          dataEncerramento: c.dataEncerramentoProposta ?? null,
          modalidade: c.modalidadeNome ?? "",
          uf: c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade?.ufSigla ?? null,
          pncpUrl: `https://pncp.gov.br/app/editais/${c.orgaoEntidade?.cnpj}/${c.anoCompra}/${String(c.sequencialCompra).padStart(8, "0")}`,
        })),
      };
    }

    return NextResponse.json({
      cnpj: fmtCnpj(digits),
      razaoSocial,
      segmento,
      totalRegistros: totalFinal,
      valorTotal: valorTotal > 0 ? fmtBRL(valorTotal) : null,
      tipos,
      anos,
      top: top3,
      termos,
      editais,
    });
  } catch (e) {
    // Endpoint público: nunca devolver detalhes internos (Prisma, URLs, stack)
    logger.error({ err: e, cnpj: digits }, "[cnpj-preview] Erro ao consultar");
    return NextResponse.json({ error: "Não conseguimos consultar o PNCP agora. Tente em 1 minuto." }, { status: 502 });
  }
}

/**
 * GET /api/auth/signup-token?t=TOKEN
 *
 * Resolve um token de pré-cadastro gerado pelo email de prospecção.
 * Retorna os dados de pré-preenchimento sem expô-los na URL.
 * O token é marcado como usado mas permanece válido (1 uso não esgota o link).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { randomBytes } from "crypto";
import { combineKeywords, getCnaeKeywords } from "@/lib/cnae-keywords";

// Stopwords pt-BR comuns em objetos de licitação — extração de keywords
// dos objetos dos contratos do lead (o que ele de fato vende).
const OBJ_STOPWORDS = new Set([
  "aquisicao", "aquisição", "compra", "contratacao", "contratação", "fornecimento",
  "prestacao", "prestação", "servico", "serviço", "servicos", "serviços", "material",
  "materiais", "secretaria", "municipal", "publica", "pública", "necessidade",
  "registro", "precos", "preços", "empresa", "especializada", "objeto", "item",
  "para", "com", "dos", "das", "uma", "por", "nos", "nas", "ate", "até",
]);

function extractObjetoKeywords(objetos: string[]): string[] {
  const freq = new Map<string, number>();
  for (const obj of objetos) {
    for (const t of obj.toLowerCase().split(/[\s,;./\-–—()\[\]]+/)) {
      const tok = t.normalize("NFD").replace(/[̀-ͯ]/g, "");
      // tokens com dígito ("2021" de "LEI 14.133/2021") casam qualquer
      // descrição que cite o ano — nunca são keywords de produto
      if (tok.length < 4 || /\d/.test(tok) || OBJ_STOPWORDS.has(tok)) continue;
      freq.set(t, (freq.get(t) ?? 0) + 1);
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t]) => t);
}

// "móveis" como adjetivo = mobile/cellular, não mobiliário:
// "unidades móveis", "telecomunica-ções móveis", "estações móveis"
const MOBILE_CTX_RE =
  /(unidades?|esta[çc][õo]es?|telecom\S*|smp|redes?|plataformas?|antenas?|c[ée]lulas|bases?|terminais|pontos?|r[áa]dio|telefonia|celular)[\s\-–—]*m[oó]ve(?:l|is)\b/i;
const FURNITURE_CTX_RE =
  /(mobili[aá]rio|escrit[oó]rio|escolar|cadeira|mesa|arm[aá]rio|estante|gaveta|sof[aá]|poltrona|esta[çc][aã]o de trabalho)/i;

// Match por palavra inteira (evita "óleo" casando "petróleo") + guarda
// de contexto pra "móvel/móveis" usado como adjetivo.
function descHitsKeyword(desc: string, kw: string): boolean {
  const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^\\p{L}])${esc}([^\\p{L}]|$)`, "iu");
  if (!re.test(desc)) return false;
  if (/^m[oó]ve(?:l|is)$/i.test(kw) && MOBILE_CTX_RE.test(desc) && !FURNITURE_CTX_RE.test(desc)) {
    return false;
  }
  return true;
}

// Descrições de PCA têm o item no início e justificativa longa depois —
// um texto de 3.000 chars menciona "mobiliário" e "móvel" mesmo quando o
// item é telecom. Só a cabeça da descrição define o que está sendo comprado.
const descHead = (desc: string | null) => (desc ?? "").slice(0, 220);

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

/**
 * POST /api/auth/signup-token
 *
 * Cria um token de pré-cadastro opaco contendo dados de homologação.
 * Retorna apenas o token, evitando exposição de dados pessoais na URL.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));

    const data = {
      orgao: body.orgao ?? null,
      uf: body.uf ?? null,
      pncp: body.pncp ?? null,
      valor: body.valor ?? null,
      vigenciaFim: body.vigenciaFim ?? null,
      cnpjForn: body.cnpjForn ?? null,
      objeto: body.objeto ?? null,
      compraKey: body.compraKey ?? null,
      nomeForn: body.nomeForn ?? null,
      emailForn: body.emailForn ?? null,
      telForn: body.telForn ?? null,
      cnaeForn: body.cnaeForn ?? null,
      utm_source: body.utm_source ?? null,
      utm_campaign: body.utm_campaign ?? null,
    };

    const token = generateToken();
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

    await prisma.signupToken.create({
      data: {
        token,
        expiresAt,
        data,
      },
    });

    return NextResponse.json({ token });
  } catch (error) {
    console.error("[signup-token] POST error:", error);
    return NextResponse.json({ error: "Erro ao criar token" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("t");
  if (!token) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 400 });
  }

  const record = await prisma.signupToken.findUnique({ where: { token } });

  if (!record) {
    return NextResponse.json({ error: "Token inválido" }, { status: 404 });
  }

  // Token expirado: renova em vez de falhar — a cadência de follow-ups
  // (D8/D14/D21) reutiliza o mesmo token, que viveria menos que a cadência.
  // O registro existir já prova que o link veio de um e-mail nosso.
  if (record.expiresAt < new Date()) {
    await prisma.signupToken.update({
      where: { token },
      data:  { expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
    });
  }

  // Marca como acessado (não invalida — usuário pode voltar)
  if (!record.usedAt) {
    await prisma.signupToken.update({
      where: { token },
      data:  { usedAt: new Date() },
    });
  }

  // Preview do que já está mapeado para o CNPJ do lead — tudo do nosso
  // banco, zero chamada ao PNCP. Alimenta a vitrine do /convite.
  const d = record.data as Record<string, any> | null;

  // Janela de acesso: o dossiê completo fica aberto por
  // CONVITE_WINDOW_HOURS (default 24) a partir do envio do e-mail.
  // Depois disso o preview é suprimido — continuar vendo exige conta.
  // Quem já se cadastrou nunca é bloqueado aqui (cadastro = conversão,
  // não queremos trancar usuário existente no convite).
  const windowMs = Number(process.env.CONVITE_WINDOW_HOURS ?? 24) * 60 * 60 * 1000;
  let gated = false;
  if (Date.now() - record.createdAt.getTime() > windowMs) {
    const emailForn = typeof d?.emailForn === "string" ? d.emailForn : null;
    gated = emailForn
      ? !(await prisma.user.findFirst({ where: { email: emailForn }, select: { id: true } }))
      : true;
  }
  if (gated) {
    return NextResponse.json({ data: record.data, preview: null, gated: true });
  }

  // Preview cacheado e fresco (<12h): resposta instantânea, sem pagar as
  // ~9 queries de dossiê de novo. Scanners de email costumam abrir o link
  // primeiro — aquecem o cache pra abertura humana que vem depois.
  const PREVIEW_TTL_MS = 12 * 60 * 60 * 1000;
  if (record.preview && record.previewAt &&
      Date.now() - record.previewAt.getTime() < PREVIEW_TTL_MS) {
    return NextResponse.json({ data: record.data, preview: record.preview });
  }

  const cnpjForn = typeof d?.cnpjForn === "string" ? d.cnpjForn : null;
  const cnaeForn = typeof d?.cnaeForn === "string" ? d.cnaeForn : null;
  let preview: any = null;

  if (cnpjForn) {
    try {
      const digits = cnpjForn.replace(/\D/g, "");
      const formatted = digits.length === 14
        ? `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`
        : null;
      const cnpjVariants = [...new Set([cnpjForn, digits, formatted].filter((v): v is string => Boolean(v)))];
      const whereCnpj = { cnpjFornecedor: { in: cnpjVariants } };

      // Keywords combinadas: CNAE (o que o CNAE diz) + objetos dos contratos
      // dele (o que ele vende de verdade). CNAE sem classe no dicionário
      // cai em keywords genéricas de divisão — os objetos resgatam precisão.
      const objetosRecentes = await prisma.pncpContratoCache.findMany({
        where: { ...whereCnpj, objeto: { not: null } },
        orderBy: { dataPublicacao: "desc" },
        take: 10,
        select: { objeto: true },
      });
      // cnaeForn às vezes é o label ("Comércio varejista de móveis"), não o
      // código — getCnaeKeywords retorna []. Extrai tokens do próprio label
      // como fallback ("comércio"/"varejista" caem no GENERIC_KWS abaixo).
      const labelKws =
        cnaeForn && getCnaeKeywords(cnaeForn).length === 0
          ? extractObjetoKeywords([cnaeForn])
          : [];
      const pcaKeywords = combineKeywords(cnaeForn, [
        ...extractObjetoKeywords(objetosRecentes.map((r) => r.objeto!)),
        ...labelKws,
      ]);
      // Keywords genéricas de divisão CNAE ("varejo", "atacado",
      // "distribuição") casam qualquer descrição — ex.: "distribuição de
      // água" para um atacadista de alimentos. No match por descrição,
      // só keywords específicas; matchedKeyword aceita todas (é keyword
      // real de monitor, já curada).
      const GENERIC_KWS = new Set([
        "varejo", "varejista", "atacado", "atacadista", "distribuição", "distribuicao",
        "comércio", "comercio", "comércio varejista", "comércio atacadista",
        "serviços", "servicos", "serviço", "servico", "produtos", "diversos",
        "diversas", "outros", "geral", "gerais",
      ]);
      const descKeywords = pcaKeywords.filter((k) => !GENERIC_KWS.has(k.toLowerCase()));
      const pcaOr: any[] = [];
      if (pcaKeywords.length > 0) pcaOr.push({ matchedKeyword: { in: pcaKeywords } });
      for (const k of descKeywords) {
        pcaOr.push({ descricao: { contains: k, mode: "insensitive" as const } });
      }
      const pcaWhere = pcaOr.length > 0 ? { OR: pcaOr } : null;
      const leadUf = typeof d?.uf === "string" ? d.uf : null;
      const pcaSelect = {
        orgaoCnpj: true, orgaoNome: true, uf: true,
        sequencialPca: true, numeroItem: true,
        descricao: true, valorTotal: true, dataDesejada: true,
        matchedKeyword: true,
      } as const;

      const [totalRegistros, soma, registrosRecentes, orgaos, pcaRowsTop, pcaRowsUf] = await Promise.all([
        prisma.pncpContratoCache.count({ where: whereCnpj }),
        prisma.pncpContratoCache.aggregate({ _sum: { valorGlobal: true }, _max: { valorGlobal: true }, where: whereCnpj }),
        prisma.pncpContratoCache.findMany({
          where: whereCnpj,
          orderBy: { dataPublicacao: "desc" },
          take: 3,
          select: {
            tipoContratoNome: true,
            nomeOrgao: true,
            valorGlobal: true,
            dataPublicacao: true,
            numeroContratoEmpenho: true,
            segmento: true,
          },
        }),
        prisma.pncpContratoCache.groupBy({ by: ["cnpjOrgao"], where: whereCnpj }),
        pcaWhere
          ? prisma.pcaMatch.findMany({
              where: pcaWhere,
              orderBy: { valorTotal: "desc" },
              take: 400,
              select: pcaSelect,
            })
          : Promise.resolve([]),
        // Janela separada pro UF do lead — itens regionais de menor valor
        // ficariam de fora do top-400 global ordenado por valorTotal.
        pcaWhere && leadUf
          ? prisma.pcaMatch.findMany({
              where: { ...pcaWhere, uf: leadUf },
              orderBy: { valorTotal: "desc" },
              take: 200,
              select: pcaSelect,
            })
          : Promise.resolve([]),
      ]);

      // Pós-filtro: `contains` é substring — "móveis" casa "telecomunicações
      // móveis". Só vale match por palavra inteira na cabeça da descrição,
      // ou matchedKeyword de monitor real (já curado pelo cliente).
      const pcaKwSet = new Set(pcaKeywords.map((k) => k.toLowerCase()));
      const seenRaw = new Set<string>();
      const pcaRows = [...pcaRowsTop, ...pcaRowsUf].filter((r) => {
        const k = `${r.orgaoCnpj}|${r.sequencialPca}|${r.numeroItem}`;
        if (seenRaw.has(k)) return false;
        seenRaw.add(k);
        return true;
      });
      // Keywords fracas = termos de domínio que casam qualquer PCA
      // ("manutenção" casa frota, metal, predial, militar...). Sozinhas
      // não qualificam um item — precisam de keyword específica junto
      // ou de ser do UF do lead.
      const WEAK_KWS = new Set([
        "manutenção", "manutencao", "conservação", "conservacao",
        "obra", "obras", "reforma", "reformas", "locação", "locacao",
        "equipamento", "equipamentos", "transporte", "engenharia",
      ]);
      // Teto de escala: lead de R$ 30k não converte com item de R$ 683mi.
      // Cap = 25× o maior contrato dele (mín. R$ 100k pra não punir micro).
      const leadMax = soma._max.valorGlobal ?? 0;
      const valueCap = Math.max(leadMax * 25, 100_000);
      const relevant = pcaRows.filter((r) => {
        if ((r.valorTotal ?? 0) > valueCap) return false;
        if (r.matchedKeyword && pcaKwSet.has(r.matchedKeyword.toLowerCase())) return true;
        const hits = descKeywords.filter((k) => descHitsKeyword(descHead(r.descricao), k));
        if (hits.some((k) => !WEAK_KWS.has(k.toLowerCase()))) return true;
        return hits.length > 0 && leadUf != null && r.uf === leadUf;
      });
      // Ranking: UF do lead primeiro, depois itens que casam >1 keyword,
      // valor como desempate — não mostra ônibus de R$ 12mi pra quem
      // vende móveis de R$ 500.
      const kwCount = (r: (typeof relevant)[number]) =>
        descKeywords.filter((k) => descHitsKeyword(descHead(r.descricao), k)).length;
      relevant.sort((a, b) => {
        const sa = (leadUf && a.uf === leadUf ? 4 : 0) + Math.min(kwCount(a), 3);
        const sb = (leadUf && b.uf === leadUf ? 4 : 0) + Math.min(kwCount(b), 3);
        return sb - sa || (b.valorTotal ?? 0) - (a.valorTotal ?? 0);
      });

      // Dedup de PCA: o mesmo item pode ter dado match em orgs distintas
      const seen = new Set<string>();
      const pcaItems: any[] = [];
      let pcaTotal = 0;
      for (const r of relevant) {
        const k = `${r.orgaoCnpj}|${r.sequencialPca}|${r.numeroItem}`;
        if (seen.has(k)) continue;
        seen.add(k);
        pcaTotal++;
        if (pcaItems.length < 3) {
          pcaItems.push({
            orgao: r.orgaoNome,
            uf: r.uf,
            descricao: r.descricao,
            valor: r.valorTotal,
            dataDesejada: r.dataDesejada,
          });
        }
      }

      // Inteligência competitiva: outros fornecedores vencendo no mesmo
      // segmento do lead. O teaser (contagem + R$) entra no convite; nomes
      // e detalhes ficam bloqueados até o signup — é o gancho do blur-gate.
      // Os 2 top concorrentes vêm mascarados NO SERVIDOR ("M█████ LTDA"):
      // dados reais mantêm autenticidade mesmo se o lead inspecionar o
      // payload — e o nome completo só existe pós-signup.
      const maskNome = (n: string | null) =>
        (n ?? "")
          .replace(/\p{L}(\p{L}+)/gu, (_m, rest: string) => "█".repeat(Math.min(rest.length, 7)))
          .slice(0, 40) || "F███████ LTDA";
      let concorrentes: { total: number; valorTotal: number; items: { nome: string; tipo: string | null; valor: number | null }[] } | null = null;
      const leadSegmento = registrosRecentes[0]?.segmento ?? null;
      if (leadSegmento) {
        const [concGroup, concSoma, concTop] = await Promise.all([
          prisma.pncpContratoCache.groupBy({
            by: ["cnpjFornecedor"],
            where: { segmento: leadSegmento, cnpjFornecedor: { not: null, notIn: cnpjVariants } },
          }),
          prisma.pncpContratoCache.aggregate({
            _sum: { valorGlobal: true },
            where: { segmento: leadSegmento, cnpjFornecedor: { notIn: cnpjVariants } },
          }),
          prisma.pncpContratoCache.findMany({
            where: { segmento: leadSegmento, cnpjFornecedor: { notIn: cnpjVariants, not: null } },
            orderBy: { valorGlobal: "desc" },
            take: 8,
            select: { nomeFornecedor: true, tipoContratoNome: true, valorGlobal: true, cnpjFornecedor: true },
          }),
        ]);
        if (concGroup.length > 0) {
          const seenC = new Set<string>();
          const items = [];
          for (const r of concTop) {
            if (!r.cnpjFornecedor || seenC.has(r.cnpjFornecedor)) continue;
            seenC.add(r.cnpjFornecedor);
            items.push({ nome: maskNome(r.nomeFornecedor), tipo: r.tipoContratoNome, valor: r.valorGlobal });
            if (items.length >= 2) break;
          }
          concorrentes = { total: concGroup.length, valorTotal: concSoma._sum.valorGlobal ?? 0, items };
        }
      }

      preview = {
        registros: {
          total: totalRegistros,
          valorTotal: soma._sum.valorGlobal ?? 0,
          orgaos: orgaos.length,
          items: registrosRecentes.map((r) => ({
            tipo: r.tipoContratoNome,
            orgao: r.nomeOrgao,
            valor: r.valorGlobal,
            dataPublicacao: r.dataPublicacao,
            numero: r.numeroContratoEmpenho,
          })),
        },
        pca: { total: pcaTotal, items: pcaItems },
        concorrentes,
      };
    } catch (e) {
      console.error("[signup-token] preview error:", e);
      preview = null;
    }
  }

  // Persiste o preview no token — reaberturas (scanner→humano, follow-up
  // D8/D14/D21) retornam do cache em vez de refazer o dossiê inteiro.
  if (preview) {
    await prisma.signupToken.update({
      where: { token },
      data:  { preview, previewAt: new Date() },
    }).catch(() => {});
  }

  return NextResponse.json({ data: record.data, preview });
}

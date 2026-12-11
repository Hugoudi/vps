/**
 * GET /api/welcome/stream
 *
 * Server-Sent Events (SSE) que faz a busca PNCP em tempo real
 * e envia logs do processo para o frontend.
 *
 * Fluxo:
 *  1. Autentica usuário e obtém CNPJ
 *  2. Verifica cache local — se já tem dados, retorna imediatamente
 *  3. Se cache vazio, busca no PNCP e envia logs de cada etapa
 *  4. Salva no cache, extrai keywords, detecta concorrentes
 *  5. Envia payload final completo
 */

import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { extractMarcaModelo } from "@/lib/pncp";
import { fetchAndCacheContratosFromPNCP } from "@/lib/pncp-contrato-cache";
import { combineKeywords } from "@/lib/cnae-keywords";
import { KEYWORD_STOPWORDS, isKeywordJunk, normalizeKeywordTerm } from "@/lib/keyword-stopwords";
import { enrichCnpj } from "@/lib/enrich-cnpj";
import { syncAtasFromPncpCache } from "@/lib/welcome-sync-atas";
import { fetchCompetitorsFromPNCP } from "@/lib/welcome-competitors";
import { trackOnboardingStarted, trackOnboardingSetup } from "@/lib/funnel-db";
import { isJunkKeyword } from "@/lib/keyword-filter";

export const runtime     = "nodejs";
export const maxDuration = 120;

const SESSION_COOKIE = "sessionToken";
const PNCP_SEARCH = "https://pncp.gov.br/api/search/";

async function searchContratosByCnpj(cnpj: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  const MAX_RETRIES = 3;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const cnpjLimpo = cnpj.replace(/\D/g, "");
      const params = new URLSearchParams({
        q: cnpjLimpo,
        tipos_documento: "contrato",
        ordenacao: "-data",
        pagina: String(pagina),
        tam_pagina: String(tamPagina),
      });
      const res = await fetch(`${PNCP_SEARCH}?${params}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 429) {
        // Rate limited — espera com backoff exponencial
        await new Promise((r) => setTimeout(r, 500 * attempt * 2));
        continue;
      }
      if (!res.ok) return { items: [], total: 0 };
      const j = await res.json().catch(() => null);
      if (!j) return { items: [], total: 0 };
      return { items: j.items ?? [], total: j.total ?? j.count ?? 0 };
    } catch (e: any) {
      if (attempt === MAX_RETRIES) {
        console.warn(`[welcome/stream] searchContratosByCnpj falhou após ${MAX_RETRIES} tentativas: ${e?.name ?? "erro"}`);
        return { items: [], total: 0 };
      }
      // Retry com backoff
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  return { items: [], total: 0 };
}

// ── Extração de keywords ─────────────────────────────────────────────────────

const STOP_WORDS = new Set([
  "para", "com", "por", "dos", "das", "uma", "que", "seu", "sua",
  "este", "esta", "esse", "essa", "mais", "como", "ate", "sobre",
  "entre", "apos", "bem", "muito", "todo", "toda", "pelo", "pela",
  "nas", "nos", "num", "numa", "nem", "sem", "sob", "nao",
  "aquisicao", "contratacao", "fornecimento", "prestacao",
  "servico", "servicos", "material", "materiais",
  "produto", "produtos", "item", "itens", "contrato",
]);
for (const w of KEYWORD_STOPWORDS) STOP_WORDS.add(w);

function extractKeywords(objects: string[]): string[] {
  const text = objects.join(" ").toLowerCase();
  const tokens = text.split(/[\s,;./\-–—()\[\]]+/);
  const freq = new Map<string, number>();
  for (const token of tokens) {
    const norm = normalizeKeywordTerm(token);
    if (norm.length <= 3 || STOP_WORDS.has(norm) || isKeywordJunk(norm)) continue;
    freq.set(norm, (freq.get(norm) || 0) + 1);
  }
  // Palavras repetidas primeiro; singletons (possível ruído) como fallback
  const sorted = [...freq.entries()].sort((a, b) => b[1] - a[1]);
  const repeated = sorted.filter(([, c]) => c >= 2);
  const singles  = sorted.filter(([, c]) => c === 1);
  return [...repeated, ...singles].slice(0, 5).map(([k]) => k);
}

// ── Handler SSE ──────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const send = (event: string, data: any) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    return encoder.encode(payload);
  };

  // Autentica ANTES de criar o stream (lê cookie diretamente da request)
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(send("error", { message: "Usuário não autenticado" }));
        controller.close();
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive" },
    });
  }

  const session = await prisma.session.findUnique({
    where: { token },
    include: {
      user: {
        include: {
          organization: {
            select: { id: true, name: true, cnpj: true, razaoSocial: true },
          },
        },
      },
    },
  });

  if (!session || session.expiresAt < new Date() || !session.user.isActive) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(send("error", { message: "Sessão inválida ou expirada" }));
        controller.close();
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "Connection": "keep-alive" },
    });
  }

  const user = session.user;
  const orgId = user.organizationId!;

  // Tracking de funil: onboarding iniciado
  trackOnboardingStarted(orgId, user.id).catch(() => {});

  // Busca CNPJ ANTES do stream
  const [org, company] = await Promise.all([
    prisma.organization.findUnique({
      where:  { id: orgId },
      select: { cnpj: true, razaoSocial: true, name: true, onboardingUf: true, onboardingOrgao: true },
    }),
    prisma.company.findFirst({
      where:   { organizationId: orgId },
      select:  { cnpj: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const cnpjRaw = (org?.cnpj || company?.cnpj || "").replace(/\D/g, "");
  const cnpj    = cnpjRaw.length >= 14 ? cnpjRaw : null;
  const empresa = org?.razaoSocial || org?.name || company?.name || "";

  const stream = new ReadableStream({
    async start(controller) {
      try {
        // 1. Log inicial
        controller.enqueue(send("log", { message: "Autenticando usuário...", step: 0 }));
        controller.enqueue(send("log", { message: `CNPJ: ${cnpj || "não encontrado"}`, step: 0 }));
        controller.enqueue(send("log", { message: `Empresa: ${empresa}`, step: 0 }));

        // 1a. Preview instantâneo — mostra dados do contrato do email imediatamente
        // O frontend usa isto para renderizar valor antes do PNCP terminar
        if (org?.onboardingOrgao || org?.razaoSocial) {
          controller.enqueue(send("preview", {
            empresa,
            cnpj,
            uf: org?.onboardingUf ?? undefined,
            orgao: org?.onboardingOrgao ?? undefined,
          }));
        }

        if (!cnpj) {
          trackOnboardingSetup(orgId, user.id).catch(() => {});
          controller.enqueue(send("complete", { empty: true, reason: "no_cnpj", empresa }));
          controller.close();
          return;
        }

        // 3. Verifica cache local (sem filtro de data — traz todos os contratos do CNPJ)
        controller.enqueue(send("log", { message: "Verificando cache local...", step: 1 }));

        let contratos = await prisma.pncpContratoCache.findMany({
          where: {
            cnpjFornecedor: cnpj,
          },
          select: {
            objeto: true, valorGlobal: true, nomeOrgao: true, ufOrgao: true,
            cnpjOrgao: true,
            cnaeFornecedor: true, cnaeDescricaoFornecedor: true, dataPublicacao: true, categoriaObjeto: true,
            numeroControlePNCP: true, dataVigenciaInicio: true, dataVigenciaFim: true,
            totalItensCompra: true, urlContrato: true, id: true, municipioOrgao: true,
            numeroContratoEmpenho: true, processo: true, nomeFornecedor: true, numeroControlePncpCompra: true,
            itensCompra: true, tipoContratoNome: true, segmento: true,
          },
          orderBy: { dataPublicacao: "desc" },
          take: 1000,
        });

        if (contratos.length > 0) {
          controller.enqueue(send("log", { message: `Cache local: ${contratos.length} contratos encontrados`, step: 1 }));

          // Verifica se há contratos sem itens — dispara atualização em background
          // (não bloqueia o stream; o usuário verá os itens na próxima visita)
          const semItens = contratos.filter((c: any) => !c.totalItensCompra || c.totalItensCompra === 0);
          if (semItens.length > 0) {
            controller.enqueue(send("log", { message: `${semItens.length} contratos sem itens — atualização em background`, step: 1 }));
            fetchAndCacheContratosFromPNCP(cnpj)
              .then((n) => console.log(`[welcome/stream] background item-update: ${n} contratos`))
              .catch((e) => console.warn(`[welcome/stream] background item-update falhou:`, e?.message));
          }

          controller.enqueue(send("log", { message: "Processando dados...", step: 3 }));
        } else {
          // 4. Cache vazio — busca no PNCP
          controller.enqueue(send("log", { message: "Cache vazio. Conectando à API do PNCP...", step: 2 }));

          const first = await searchContratosByCnpj(cnpj, 1);

          if (first.items.length === 0) {
            controller.enqueue(send("log", { message: "Nenhum contrato no PNLP. Verificando perfil cadastrado...", step: 2 }));

            // ── Primeiro verifica se já tem keywords salvas do signup (contrato do email) ──
            const savedKeywords = await prisma.pncpKeyword.findMany({
              where:  { organizationId: orgId, isActive: true },
              select: { keyword: true },
            });

            let keywords: string[];
            let cnaeCode: string | null = null;
            let cnaeDescricao: string | null = null;

            if (savedKeywords.length > 0) {
              // ── Usa keywords específicas extraídas do contrato do email ──
              keywords = savedKeywords.map((k: any) => k.keyword);
              controller.enqueue(send("log", { message: `Keywords do contrato: ${keywords.join(", ")}`, step: 3 }));
            } else {
              // ── Fallback: busca CNAE via Receita Federal ──
              controller.enqueue(send("log", { message: "Buscando CNAE da empresa...", step: 2 }));
              try {
                const enrich = await enrichCnpj(cnpj);
                if (enrich?.cnae) {
                  cnaeCode = enrich.cnae;
                  cnaeDescricao = enrich.cnaeDescricao ?? null;
                  controller.enqueue(send("log", { message: `CNAE encontrado: ${enrich.cnae} — ${enrich.cnaeDescricao ?? ""}`, step: 3 }));
                }
              } catch {
                controller.enqueue(send("log", { message: "Não foi possível obter CNAE — usando keywords genéricas", step: 3 }));
              }

              keywords = cnaeCode
                ? combineKeywords(cnaeCode, [])
                : ["material", "fornecimento", "servico"]; // fallback mínimo
              controller.enqueue(send("log", { message: `Keywords do segmento: ${keywords.join(", ")}`, step: 3 }));

              // Salva keywords no banco
              const existing = await prisma.pncpKeyword.findMany({
                where:  { organizationId: orgId },
                select: { keyword: true },
              });
              const existingSet = new Set(existing.map((k: any) => k.keyword.toLowerCase()));
              const newKeywords = keywords.filter((k) => !existingSet.has(k.toLowerCase()) && !isJunkKeyword(k));

              if (newKeywords.length > 0) {
                await prisma.pncpKeyword.createMany({
                  data: newKeywords.map((k) => ({
                    organizationId: orgId,
                    keyword: k,
                    uf: null, // nacional por padrão — UF é escolha explícita
                  })),
                  skipDuplicates: true,
                });
                const escopoFb = org?.onboardingUf ? `em ${org.onboardingUf}` : "nacional";
                controller.enqueue(send("log", { message: `${newKeywords.length} keywords salvas (${escopoFb})`, step: 3 }));
              }
            }

            // Completa com keywords configuradas — o frontend busca editais no complete event
            trackOnboardingSetup(orgId, user.id).catch(() => {});
            controller.enqueue(send("complete", {
              empty: true,
              reason: "no_history_but_keywords",
              cnpj,
              empresa,
              uf: org?.onboardingUf ?? undefined,
              keywords,
              cnae: cnaeCode,
              cnaeDescricao,
              stats: {
                contratos: 0,
                atas: 0,
                contratosReais: 0,
                valorTotal: 0,
                orgaos: 0,
                keywordsConfiguradas: keywords.length,
                empenhos: 0,
              },
            }));
            controller.close();
            return;
          }

          controller.enqueue(send("log", { message: `PNCP: ${first.total} contratos encontrados!`, step: 2 }));

          // Busca páginas adicionais
          const totalPages = Math.min(Math.ceil(first.total / 50), 10);
          if (totalPages > 1) {
            controller.enqueue(send("log", { message: `Baixando ${totalPages} páginas...`, step: 2 }));
          }

          // Faz a busca e cacheamento completo — com teto de 45s.
          // Se o PNCP demorar demais, seguimos sem histórico: melhor um
          // welcome honesto e rápido que um spinner de 2 minutos.
          controller.enqueue(send("log", { message: "Salvando contratos no banco de dados...", step: 2 }));
          const importados = await Promise.race([
            fetchAndCacheContratosFromPNCP(cnpj),
            new Promise<number>((r) => setTimeout(() => r(-1), 45_000)),
          ]);
          if (importados === -1) {
            controller.enqueue(send("log", { message: "PNCP está lento agora — seguimos com o que já temos e completamos seu histórico em background.", step: 2 }));
          } else {
            controller.enqueue(send("log", { message: `${importados} contratos salvos no cache!`, step: 2 }));
          }

          // Re-busca do cache agora populado (sem filtro de data)
          contratos = await prisma.pncpContratoCache.findMany({
            where: {
              cnpjFornecedor: cnpj,
            },
            select: {
              objeto: true, valorGlobal: true, nomeOrgao: true, ufOrgao: true,
              cnpjOrgao: true,
              cnaeFornecedor: true, cnaeDescricaoFornecedor: true, dataPublicacao: true, categoriaObjeto: true,
              numeroControlePNCP: true, dataVigenciaInicio: true, dataVigenciaFim: true,
              totalItensCompra: true, urlContrato: true, id: true, municipioOrgao: true,
              numeroContratoEmpenho: true, processo: true, nomeFornecedor: true, numeroControlePncpCompra: true,
              itensCompra: true, tipoContratoNome: true, segmento: true,
            },
            orderBy: { dataPublicacao: "desc" },
            take: 1000,
          });

          // Fallback: se o cache retornar 0 mas o PNCP encontrou itens, usa os dados diretos
          if (contratos.length === 0 && first.items.length > 0) {
            controller.enqueue(send("log", { message: "Usando dados diretos do PNCP...", step: 3 }));
            contratos = first.items.map((item: any) => ({
              id: item.numero_controle_pncp || "",
              objeto: item.description ?? item.title ?? null,
              valorGlobal: Number(item.valor_global ?? 0) || null,
              nomeOrgao: item.orgao_nome ?? null,
              ufOrgao: (item.uf ?? "").toUpperCase() || null,
              municipioOrgao: item.municipio_nome ?? null,
              cnaeDescricaoFornecedor: null,
              dataPublicacao: item.data_publicacao_pncp ? new Date(item.data_publicacao_pncp) : new Date(),
              categoriaObjeto: null,
              numeroControlePNCP: item.numero_controle_pncp ?? null,
              dataVigenciaInicio: item.data_inicio_vigencia ? new Date(item.data_inicio_vigencia) : null,
              dataVigenciaFim: item.data_fim_vigencia ? new Date(item.data_fim_vigencia) : null,
              totalItensCompra: null,
              urlContrato: null,
              numeroContratoEmpenho: null,
              processo: null,
              nomeFornecedor: item.nome_razao_social_fornecedor ?? null,
              itensCompra: null,
              tipoContratoNome: item.tipo_contrato_nome ?? null,
            })) as any;
          }

          if (contratos.length === 0) {
            trackOnboardingSetup(orgId, user.id).catch(() => {});
            controller.enqueue(send("complete", { empty: true, reason: "no_history", cnpj, empresa }));
            controller.close();
            return;
          }

          controller.enqueue(send("log", { message: "Processando dados...", step: 3 }));
        }

        // 5. Estatísticas
        const valorTotal = contratos.reduce((s: number, c: any) => s + (c.valorGlobal || 0), 0);
        const orgaos     = [...new Set(contratos.map((c: any) => c.nomeOrgao).filter(Boolean))] as string[];

        controller.enqueue(send("log", { message: `Valor total: R$ ${valorTotal.toLocaleString("pt-BR")}`, step: 3 }));
        controller.enqueue(send("log", { message: `Órgãos: ${orgaos.length}`, step: 3 }));

        // 6. Keywords — CNAE é a base, objetos complementam
        controller.enqueue(send("log", { message: "Extraindo palavras-chave...", step: 3 }));
        const objects  = contratos.map((c: any) => c.objeto || "").filter(Boolean);
        const objetoKws = extractKeywords(objects);
        // Combina keywords do CNAE (prioridade) com keywords dos objetos
        let cnaeCode = contratos.find((c: any) => c.cnaeFornecedor)?.cnaeFornecedor;
        // Fallback: se CNAE não está no cache, busca via enrichCnpj
        if (!cnaeCode && cnpj) {
          controller.enqueue(send("log", { message: "Buscando CNAE da empresa...", step: 3 }));
          try {
            const enrich = await enrichCnpj(cnpj);
            if (enrich?.cnae) {
              cnaeCode = enrich.cnae;
              controller.enqueue(send("log", { message: `CNAE encontrado: ${enrich.cnae} — ${enrich.cnaeDescricao ?? ""}`, step: 3 }));
            }
          } catch {
            controller.enqueue(send("log", { message: "Não foi possível obter CNAE — usando keywords dos objetos", step: 3 }));
          }
        }
        const keywords = combineKeywords(cnaeCode, objetoKws);

        const existing    = await prisma.pncpKeyword.findMany({
          where:  { organizationId: orgId },
          select: { keyword: true },
        });
        const existingSet  = new Set(existing.map((k: any) => k.keyword.toLowerCase()));
        const newKeywords  = keywords.filter((k) => !existingSet.has(k.toLowerCase()) && !isJunkKeyword(k));

        if (newKeywords.length > 0) {
          await prisma.pncpKeyword.createMany({
            data:            newKeywords.map((k) => ({
              organizationId: orgId,
              keyword: k,
              // Nacional por padrão — UF/cidade é escolha explícita
              // em /config/radar, nunca herdada do cadastro.
              uf: null,
            })),
            skipDuplicates:  true,
          });
          controller.enqueue(send("log", { message: `${newKeywords.length} novas palavras-chave salvas (nacional)`, step: 3 }));
        } else {
          controller.enqueue(send("log", { message: "Palavras-chave já configuradas", step: 3 }));
        }

        // 7. Concorrentes — busca LOCAL no cache (mesmas compras PNCP, outros
        //    fornecedores). Instantâneo, sem chamada externa. A análise profunda
        //    (60-120s) continua sob demanda em /api/competitors/raio-x.
        let concorrentes: Array<{ cnpj: string; nome: string; contratos: number; valor: number; orgaos: string[] }> = [];
        try {
          const comprasKeys = [...new Set(
            contratos.map((c: any) => c.numeroControlePncpCompra).filter(Boolean) as string[]
          )].slice(0, 30);

          if (comprasKeys.length > 0) {
            const rivais = await prisma.pncpContratoCache.findMany({
              where: {
                numeroControlePncpCompra: { in: comprasKeys },
                cnpjFornecedor:          { not: cnpj },
              },
              select: { cnpjFornecedor: true, nomeFornecedor: true, nomeOrgao: true, valorGlobal: true },
              take: 400,
            });
            const map = new Map<string, { nome: string; contratos: number; valor: number; orgaos: Set<string> }>();
            for (const r of rivais) {
              if (!r.cnpjFornecedor) continue;
              const cur = map.get(r.cnpjFornecedor) ?? {
                nome: r.nomeFornecedor || r.cnpjFornecedor,
                contratos: 0,
                valor: 0,
                orgaos: new Set<string>(),
              };
              cur.contratos++;
              cur.valor += r.valorGlobal ?? 0;
              if (r.nomeOrgao) cur.orgaos.add(r.nomeOrgao);
              map.set(r.cnpjFornecedor, cur);
            }
            concorrentes = [...map.entries()]
              .map(([cnpjR, v]) => ({ cnpj: cnpjR, nome: v.nome, contratos: v.contratos, valor: Math.round(v.valor), orgaos: [...v.orgaos].slice(0, 3) }))
              .sort((a, b) => b.contratos - a.contratos)
              .slice(0, 6);
          }
        } catch (e: any) {
          console.warn("[welcome/stream] concorrentes locais falhou:", e?.message);
        }
        controller.enqueue(send("log", {
          message: concorrentes.length > 0
            ? `${concorrentes.length} concorrentes venceram nas mesmas licitações que você`
            : "Concorrentes: análise completa no painel Raio-X",
          step: 4,
        }));

        // 8. Monta payload final
        controller.enqueue(send("log", { message: "Preparando dados para exibição...", step: 4 }));

        const todosContratosFront = contratos.map((c: any) => {
          let itens: any[] = [];
          try {
            itens = typeof c.itensCompra === "string" ? JSON.parse(c.itensCompra) : (c.itensCompra ?? []);
          } catch { itens = []; }

          const itensDetalhados = itens.map((item: any) => {
            const { marca, modelo } = extractMarcaModelo(item.descricao ?? "");
            return {
              numeroItem:     item.numeroItem ?? null,
              descricao:      item.descricao ?? "",
              marca:          marca,
              modelo:         modelo,
              valorUnitario:  item.valorUnitarioEstimado ?? item.valorUnitario ?? null,
              valorTotal:     item.valorTotal ?? null,
              quantidade:     item.quantidade ?? null,
              unidadeMedida:  item.unidadeMedida ?? null,
              situacao:       item.situacaoCompraItemNome ?? null,
              materialOuServico: item.materialOuServicoNome ?? null,
            };
          });

          const { marca: marcaObj, modelo: modeloObj } = extractMarcaModelo(c.objeto ?? "");

          return {
            id:              c.id,
            orgao:           c.nomeOrgao ?? "Órgão",
            uf:              c.ufOrgao ?? "",
            municipio:       c.municipioOrgao ?? "",
            objeto:          c.objeto ?? "",
            valor:           c.valorGlobal ?? 0,
            tipo:            c.categoriaObjeto === "ATA" ? "ATA" : (c.tipoContratoNome ?? "Contrato"),
            numeroContrato:  c.numeroContratoEmpenho ?? null,
            processo:        c.processo ?? null,
            fornecedor:      c.nomeFornecedor ?? null,
            totalItens:      c.totalItensCompra ?? 0,
            itens:           itensDetalhados,
            marcaPrincipal:  marcaObj,
            modeloPrincipal: modeloObj,
            dataPublicacao:  c.dataPublicacao?.toISOString() ?? null,
            vigenciaInicio:  c.dataVigenciaInicio?.toISOString() ?? null,
            vigenciaFim:     c.dataVigenciaFim?.toISOString() ?? null,
            url:             c.urlContrato ?? null,
            numeroControlePNCP: c.numeroControlePNCP ?? null,
          };
        });

        const totalAtas = contratos.filter((c: any) => c.categoriaObjeto === "ATA").length;
        const totalContratos = contratos.length - totalAtas;

        const atasRecentes = contratos
          .filter((c: any) => c.categoriaObjeto === "ATA")
          .slice(0, 5)
          .map((c: any) => ({
            orgao:         c.nomeOrgao ?? "Órgão",
            uf:            c.ufOrgao ?? "",
            objeto:        c.objeto?.substring(0, 120) ?? "",
            valor:         c.valorGlobal ?? 0,
            totalItens:    c.totalItensCompra ?? 0,
            dataPublicacao: c.dataPublicacao?.toISOString() ?? null,
            vigenciaInicio: c.dataVigenciaInicio?.toISOString() ?? null,
            vigenciaFim:    c.dataVigenciaFim?.toISOString() ?? null,
            url:           c.urlContrato ?? null,
          }));

        // Busca empenhos
        const orgAtas = await prisma.ata.findMany({
          where: { proposal: { bid: { organizationId: orgId } } },
          select: { id: true },
        });
        const orgAtaIds = orgAtas.map((a: any) => a.id);

        const todosEmpenhos = await prisma.commitment.findMany({
          where: { ataId: { in: orgAtaIds } },
          select: {
            id: true, numero: true, data: true, obs: true, status: true,
            ata: { select: { numero: true, secretaria: true, departamento: true, proposal: { select: { bid: { select: { orgao: true, title: true, description: true } } } } } },
            commitmentItem: { select: { quantity: true, valorTotal: true, valorUnitario: true, ataItem: { select: { valorUnitario: true, marca: true, modelo: true, quantidadeContratada: true, bidItem: { select: { description: true, unit: true } } } } } },
          },
          orderBy: { data: "desc" },
          take: 500,
        });

        // 9. Sincroniza ATAs do usuário em background (cria Bid → Proposal → Ata → AtaItem)
        //    Não bloqueia o complete — o dashboard popula na próxima visita.
        controller.enqueue(send("log", { message: "Sincronizando suas ATAs em background...", step: 4 }));
        syncAtasFromPncpCache(orgId, cnpj)
          .then((r) => console.log(`[welcome/stream] ATAs sincronizadas: ${r.atasCriadas} criadas, ${r.atasAtualizadas} atualizadas, ${r.itensCriados} itens`))
          .catch((e) => console.warn(`[welcome/stream] syncAtas falhou:`, e?.message));

        // Mapeia cada contrato pro registro interno (Ata/Bid da org) — o card
        // do /welcome abre a página interna do empenho/ata, não o PNCP externo.
        const ctrls = todosContratosFront.map((c: any) => c.numeroControlePNCP).filter(Boolean);
        if (ctrls.length) {
          const [orgBids, orgAtas] = await Promise.all([
            prisma.bid.findMany({
              where: { organizationId: orgId, pncpControle: { in: ctrls } },
              select: { id: true, pncpControle: true },
            }),
            prisma.ata.findMany({
              where: { pncpControle: { in: ctrls }, proposal: { bid: { organizationId: orgId } } },
              select: { id: true, pncpControle: true },
            }),
          ]);
          const bidByCtrl = new Map(orgBids.map((b: any) => [b.pncpControle, b.id]));
          const ataByCtrl = new Map(orgAtas.map((a: any) => [a.pncpControle, a.id]));
          for (const c of todosContratosFront as any[]) {
            const ctrl = c.numeroControlePNCP;
            if (!ctrl) continue;
            const ataId = ataByCtrl.get(ctrl);
            const bidId = bidByCtrl.get(ctrl);
            c.internalPath = ataId ? `/atas/${ataId}` : bidId ? `/bids/${bidId}` : null;
          }
        }

        // 10. Envia payload final
        controller.enqueue(send("log", { message: "Concluído!", step: 4 }));

        trackOnboardingSetup(orgId, user.id).catch(() => {});
        controller.enqueue(send("complete", {
          ok:      true,
          cnpj,
          empresa,
          uf:      org?.onboardingUf ?? undefined,
          stats: {
            contratos:             contratos.length,
            atas:                  totalAtas,
            contratosReais:        totalContratos,
            valorTotal:            Math.round(valorTotal),
            orgaos:                orgaos.length,
            keywordsConfiguradas:  newKeywords.length + existingSet.size,
            empenhos:              todosEmpenhos.length,
          },
          keywords,
          keywordsNovas:  newKeywords.length,
          orgaos:         orgaos.slice(0, 5),
          concorrentes,
          atasRecentes,
          todosContratos: todosContratosFront,
          todosEmpenhos,
        }));

        controller.close();
      } catch (error: any) {
        console.error("[welcome/stream] Error:", error);
        controller.enqueue(send("error", { message: error?.message || "Erro interno" }));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
    },
  });
}


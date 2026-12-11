/**
 * Jornada WhatsApp de 7 dias — "assistente" que monitora cada passo do
 * trial e cobra exatamente o que falta, ancorada num edital real do radar.
 *
 * Detecção (dados, não auto-relato):
 *   passo 1  viu edital/IA   → FunnelEvent app:bid_view | Bid | AiUsageLog
 *   passo 2  proposta        → Proposal via Bid.organizationId
 *   passo 3  certidões       → Certidao
 *   passo 4  preços/mercado  → app:page_view/feature_used em tela de concorrentes
 *   passo 5  checklist       → conteúdo (dispara quando 1-4 ok OU prazo ≤2d)
 *   passo 6  envio no portal → pergunta (dispara no dia/véspera do prazo)
 *   passo 7  fechamento      → pergunta + checkout/atendente (trial acabando)
 *
 * Regra da "secretária": no máximo 1 mensagem/dia; se o passo cobrado
 * continuar pendente, a mensagem seguinte é NUDGE (cobrança), nunca o
 * capítulo seguinte.
 */
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { normalizeWaNumber } from "@/lib/whatsapp-notify";

export type JourneyFlags = {
  view: boolean;
  ai: boolean;
  proposal: boolean;
  docs: boolean;
  price: boolean;
};

export type EditalAnchor = {
  pncpId: string;
  orgao: string;
  objeto: string;
  prazo: string | null; // ISO
  portal: string; // "ComprasNet" | "Licitanet" | "portal do órgão"
  link: string | null;
  valor: number | null;
};

const DIA_MS = 24 * 60 * 60 * 1000;

/** Reavalia o que o usuário REALMENTE fez — fonte de verdade da jornada. */
export async function evaluateJourneySteps(organizationId: string): Promise<JourneyFlags> {
  const [viewEv, aiCount, proposalCount, certidaoCount, priceEv, readNotif] =
    await Promise.all([
      prisma.funnelEvent.count({
        where: { organizationId, event: "app:bid_view" },
      }),
      prisma.aiUsageLog.count({ where: { organizationId } }),
      // só proposta criada pelo usuário — HOMOLOGADA é import automático do signup
      prisma.proposal.count({
        where: { bid: { organizationId }, status: { not: "HOMOLOGADA" } },
      }),
      prisma.certidao.count({ where: { organizationId } }),
      prisma.$queryRaw<[{ n: bigint }]>`
        SELECT COUNT(*)::bigint n FROM "FunnelEvent"
        WHERE "organizationId" = ${organizationId}
          AND event IN ('app:page_view','app:feature_used')
          AND data::text ~* 'compet|concorrente|preco|winner'
      `.then((r) => Number(r[0].n)),
      prisma.pncpNotification.count({
        where: { organizationId, isRead: true },
      }),
    ]);
  return {
    // bids são importados no signup (hasBidAuto) — não contam como ação
    view: viewEv > 0 || readNotif > 0,
    ai: aiCount > 0,
    proposal: proposalCount > 0,
    docs: certidaoCount > 0,
    price: priceEv > 0,
  };
}

/**
 * Edital âncora: a notificação aberta com prazo mais próximo; se nenhuma
 * tiver prazo, a mais recente. É o "caso real" da semana do usuário.
 */
export async function pickEditalAnchor(organizationId: string): Promise<EditalAnchor | null> {
  const now = new Date();
  const comPrazo = await prisma.pncpNotification.findFirst({
    where: { organizationId, dataEncerramentoProposta: { gte: now } },
    orderBy: { dataEncerramentoProposta: "asc" },
  });
  const ed =
    comPrazo ??
    (await prisma.pncpNotification.findFirst({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
    }));
  if (!ed) return null;
  const url = ed.linkSistemaOrigem || ed.urlEdital || ed.pncpUrl || "";
  const portal = /comprasnet|cnetmobile|estaleiro/i.test(url)
    ? "ComprasNet"
    : /bll|licitanet|licitam/i.test(url)
      ? "Licitanet"
      : /pncp\.gov\.br/i.test(url)
        ? "PNCP"
        : "portal do órgão";
  return {
    pncpId: ed.pncpId,
    orgao: ed.orgaoNome ?? "órgão público",
    objeto: (ed.objeto ?? "").slice(0, 90),
    prazo: ed.dataEncerramentoProposta?.toISOString() ?? null,
    portal,
    link: ed.pncpUrl ?? ed.urlEdital ?? null,
    valor: ed.valorEstimado ?? null,
  };
}

/** Faixa de preço real de vencedores de licitações parecidas (D4). */
async function faixaHistorica(organizationId: string): Promise<{ min: number; max: number } | null> {
  const kw = await prisma.pncpKeyword.findFirst({
    where: { organizationId },
    select: { keyword: true },
  });
  if (!kw?.keyword) return null;
  const palavras = kw.keyword.trim().split(/\s+/).filter((w: string) => w.length > 3);
  if (!palavras.length) return null;
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      valorGlobal: { not: null, gt: 0 },
      OR: palavras.slice(0, 2).map((w: string) => ({ objeto: { contains: w, mode: "insensitive" as const } })),
    },
    select: { valorGlobal: true },
    orderBy: { dataPublicacao: "desc" },
    take: 40,
  });
  const vals = rows.map((r) => Number(r.valorGlobal)).filter((v) => v > 0).sort((a, b) => a - b);
  if (vals.length < 3) return null;
  return { min: vals[Math.floor(vals.length * 0.25)], max: vals[Math.floor(vals.length * 0.75)] };
}

function firstName(full: string | null | undefined): string {
  const n = (full ?? "").trim();
  // "Usuário" é o default do cadastro — não é nome de verdade
  if (!n || /^usu[aá]rio$/i.test(n)) return "";
  return n.split(/\s+/)[0];
}

function fmtPrazo(iso: string | null): string {
  if (!iso) return "sem prazo fechado ainda";
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function fmtReal(v: number): string {
  return v >= 1e6
    ? `R$ ${(v / 1e6).toFixed(1).replace(".", ",")} mi`
    : v >= 1e3
      ? `R$ ${Math.round(v / 1e3)} mil`
      : `R$ ${Math.round(v)}`;
}

type MsgCtx = {
  nome: string;
  ed: EditalAnchor | null;
  trialEndsAt: Date | null;
  faixa: { min: number; max: number } | null;
  flags?: JourneyFlags;
  editaisCount?: number; // novos editais detectados na semana — para msg de expiração
  bfPromo?: boolean;     // preço Black Friday quando a org é elegível
};

const editalCurto = (c: MsgCtx) =>
  c.ed ? `${c.ed.orgao} — ${c.ed.objeto}` : "os editais do seu nicho";
const prazoTxt = (c: MsgCtx) => fmtPrazo(c.ed?.prazo ?? null);

/**
 * Mensagem do próximo passo pendente (voz: assistente que monitora).
 * kind=step é a primeira cobrança do passo; kind=nudge é a recobrança.
 */
const saudacao = () => {
  const h = new Date().getHours(); // mensagem é gerada na hora do envio/enfileiramento
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
};

export function buildStepMessage(step: number, kind: "step" | "nudge", c: MsgCtx): string {
  const n = firstName(c.nome);
  const sd = saudacao();
  const oi = n ? `${sd}, ${n}! ` : `${sd}! `; // sem nome real, não força
  const nn = n ? `${n}, ` : "";
  // urgência real: prazo em até 2 dias entra no corpo da mensagem
  const prazoProximo =
    c.ed?.prazo && new Date(c.ed.prazo).getTime() - Date.now() <= 2 * DIA_MS
      ? ` O prazo fecha ${prazoTxt(c)}.`
      : "";
  const msgs: Record<number, { step: string; nudge: string }> = {
    1: {
      step: c.ed
        ? `${oi}Aqui é o Gabriel, do LiciteAgora.\n\nAchei um pregão de ${c.ed.objeto.slice(0, 70)} na ${c.ed.orgao}${c.ed.valor ? ` (valor est. ${fmtReal(c.ed.valor)})` : ""} que fecha dia ${prazoTxt(c)}.\n\nPra ver se tem pegadinha, faz aqui mesmo no WhatsApp:\n1️⃣ Digita *editais*\n2️⃣ Escolhe o número desse edital\n3️⃣ Digita *ler* — a IA lê tudo e te manda o parecer aqui\n\nConsegue fazer isso agora?`
        : `${oi}Aqui é o Gabriel, do LiciteAgora.\n\nSeu radar já está rodando e os editais do seu segmento estão chegando.\n\nPra ver se tem pegadinha em qualquer edital, faz aqui no WhatsApp:\n1️⃣ Digita *editais*\n2️⃣ Escolhe o número do edital\n3️⃣ Digita *ler* — a IA lê tudo e te manda o parecer aqui\n\nConsegue testar agora?`,
      nudge: c.ed
        ? `${nn}sobre aquele pregão da ${c.ed.orgao}: digita *editais* aqui, escolhe esse edital e manda *ler* — a IA te entrega os riscos de desclassificação aqui mesmo no WhatsApp. Consegue fazer isso agora?`
        : `${nn}seu radar já identificou editais do seu nicho. Digita *editais* aqui, escolhe um e manda *ler* — a IA aponta os riscos aqui mesmo. Quer tentar?`,
    },
    2: {
      step: `${oi}Vi que você abriu o edital${c.ed ? ` da ${c.ed.orgao}` : ""} 👏\n\nSe quiser economizar o trabalho de montar a planilha do zero, o sistema já gera a proposta em PDF com sua margem calculada. Já chegou a testar essa parte?`,
      nudge: `${nn}a proposta${c.ed ? ` da ${c.ed.orgao}` : ""} continua pendente e o prazo corre (${prazoTxt(c)}). Digita *proposta* com o edital aberto e me fala onde travou.`,
    },
    3: {
      step: `${oi}Sua proposta está encaminhada 👏 agora a habilitação — a parte que mais desclassifica gente.\n\nAbre o painel, aba Documentos/Certidões, e me diz quais já estão anexadas: FGTS, CND federal, estadual... Eu te digo o que falta e quando vence cada uma.`,
      nudge: `${nn}certidão ainda pendente — é o motivo nº 1 de desclassificação. Abre a aba Documentos no painel e me fala o que está faltando que eu te guio.`,
    },
    4: {
      step: c.faixa
        ? `${oi}Puxei o histórico do PNCP pro seu segmento: os últimos vencedores fecharam entre ${fmtReal(c.faixa.min)} e ${fmtReal(c.faixa.max)}. Você costuma trabalhar dentro dessa faixa de preço?`
        : `${oi}Documentação em dia — agora é o preço.\n\nAbre a aba de preços do edital: lá tem quem venceu licitações parecidas e por quanto. Me fala o valor que você pensou em cobrar que a gente compara com o histórico real.`,
      nudge: `${nn}o preço da proposta ainda não foi fechado. Sem comparar com o histórico dos vencedores é chute no escuro — quer os números do PNCP?`,
    },
    5: {
      step: `Checklist final${c.ed ? ` da ${c.ed.orgao}` : ""}, falta pouco: 1) certidões em dia 2) planilha no formato do edital 3) declarações assinadas 4) cadastro ativo no ${c.ed?.portal ?? "portal"} 5) proposta salva em PDF. Falta algum desses?`,
      nudge: `${nn}o checklist continua com pendência e o prazo é ${prazoTxt(c)}. Qual dos 5 itens travou?`,
    },
    6: {
      step: `${nn}chegou a hora — o envio é no ${c.ed?.portal ?? "portal do órgão"}, não aqui no sistema. Conseguiu entrar na sessão de disputa? Se travar em qualquer tela me chama AGORA que ainda dá tempo.`,
      nudge: `${nn}o prazo${c.ed ? ` da ${c.ed.orgao}` : ""} fecha ${prazoTxt(c)} e não registrei envio da sua parte. Ainda dá tempo de entrar no ${c.ed?.portal ?? "portal"} — precisa de ajuda?`,
    },
    7: {
      step: `${nn}seus 7 dias de teste encerram amanhã. Só pra eu saber: o monitoramento e a leitura dos editais te ajudaram essa semana ou faltou algum portal que vocês usam?`,
      nudge: `${nn}o prazo${c.ed ? ` da ${c.ed.orgao}` : ""} passou. Conseguiu enviar a proposta ou ficou pelo caminho?`,
    },
  };
  const m = msgs[step];
  return (kind === "nudge" ? m.nudge : m.step) + (step <= 4 ? prazoProximo : "");
}

/** Resposta do desfecho — registrada via `wa-jornada --mark`. */
export function buildOutcomeMessage(outcome: string, c: MsgCtx): string | null {
  const n = firstName(c.nome);
  const nn = n ? `${n}, ` : "";
  const checkout = process.env.NEXT_PUBLIC_APP_URL
    ? `${process.env.NEXT_PUBLIC_APP_URL}/checkout/professional`
    : "https://liciteagora.com.br/checkout/professional";
  const preco = c.bfPromo ? "R$97/mês (sua condição Black Friday)" : "R$197/mês";
  switch (outcome) {
    case "enviou":
      return `Ótimo${n ? `, ${n}` : ""}! 🎉 Agora é esperar o resultado. Enquanto isso, seu acesso${c.trialEndsAt ? ` termina dia ${c.trialEndsAt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}` : " está perto do fim"} — quer continuar recebendo os editais do seu nicho? Te libero por ${preco}: ${checkout}`;
    case "checkout_retomada":
      return `${nn}vi que você começou a assinatura e não finalizou — travou em alguma coisa? Se foi o pagamento, te passo o link direto: ${checkout}`;
    case "nao_enviou":
      return `Sem problema${n ? `, ${n}` : ""} — me conta o que faltou? Tempo, documento, ou travou em alguma tela?`;
    case "expired":
      return `${nn}seu teste encerrou hoje${c.editaisCount ? `, mas seu radar já detectou ${c.editaisCount} novos editais do seu segmento essa semana` : ""}. Quer que eu mantenha seu radar ativo por ${preco}? Link direto: ${checkout}`;
    default:
      return null;
  }
}

/**
 * Decide a próxima ação de uma jornada ativa.
 * Retorna { step, kind, text } ou null (nada a fazer hoje).
 */
export async function nextJourneyAction(journey: {
  id: string;
  organizationId: string;
  lastStepSent: number;
  lastMsgAt: Date | null;
  stepsDone: string;
}): Promise<{ step: number; kind: "step" | "nudge"; text: string; flags: JourneyFlags } | null> {
  const org = await prisma.organization.findUnique({
    where: { id: journey.organizationId },
    include: {
      user: { orderBy: { createdAt: "asc" }, take: 1 },
      company: { take: 1 },
    },
  });
  if (!org || org.status === "ACTIVE") return null;

  const u = org.user[0];
  if (!resolveZap(u, org)) return null;

  const flags = await evaluateJourneySteps(org.id);
  // Edital âncora: snapshot salvo na jornada; só busca um novo se não houver
  const saved = await prisma.whatsJourney.findUnique({
    where: { id: journey.id },
    select: { edital: true },
  });
  let edital: EditalAnchor | null = saved?.edital
    ? (JSON.parse(saved.edital) as EditalAnchor)
    : null;
  // âncora vencida ou inexistente → re-ancora num edital ainda aberto
  const prazoPassou = edital?.prazo && new Date(edital.prazo).getTime() < Date.now() - DIA_MS;
  if (!edital || prazoPassou) {
    edital = await pickEditalAnchor(org.id);
  }
  if (edital && saved?.edital !== JSON.stringify(edital)) {
    await prisma.whatsJourney.updateMany({
      where: { id: journey.id },
      data: { edital: JSON.stringify(edital) },
    });
  }
  const faixa = flags.proposal ? await faixaHistorica(org.id) : null;

  const ctx: MsgCtx = { nome: u.name ?? org.name, ed: edital, trialEndsAt: org.trialEndsAt, faixa, flags, bfPromo: org.bfPromo === true };

  // gate sequencial: primeiro passo detectável não feito
  const gates: [number, boolean][] = [
    [1, flags.view || flags.ai],
    [2, flags.proposal],
    [3, flags.docs],
    [4, flags.price],
  ];
  let step = gates.find(([, done]) => !done)?.[0] ?? 0;

  if (step === 0) {
    // detectáveis feitos — passos 5-7 andam por calendário/prazo
    const prazo = edital?.prazo ? new Date(edital.prazo).getTime() : null;
    const trialEnd = org.trialEndsAt?.getTime() ?? null;
    const now = Date.now();
    if (journey.lastStepSent < 5) step = 5;
    else if (prazo && prazo - now <= DIA_MS) step = 6;
    else if (journey.lastStepSent === 5) step = 6; // sequência sem prazo conhecido
    else if (trialEnd && trialEnd - now <= DIA_MS) step = 7;
    else if (journey.lastStepSent === 6 && now - (journey.lastMsgAt?.getTime() ?? 0) >= DIA_MS) step = 7;
    else return null;
  }

  const kind: "step" | "nudge" =
    journey.lastStepSent === step && journey.lastMsgAt ? "nudge" : "step";
  // já mandou hoje? não repete
  if (journey.lastMsgAt && Date.now() - journey.lastMsgAt.getTime() < 20 * 3600 * 1000) return null;

  return { step, kind, text: buildStepMessage(step, kind, ctx), flags };
}

/**
 * Número de destino da jornada: o whatsappNumber do usuário; se vazio ou
 * inválido, cai pro telefone da empresa (vem do cadastro PNCP — muitas vezes
 * é celular sem o 9, que a Evolution resolve sozinho). Sem fallback, leads
 * com telefone só na empresa ficavam sem boas-vindas.
 */
function resolveZap(
  u: { whatsappNumber?: string | null } | null | undefined,
  org: { company?: { telefone: string | null }[] } | null | undefined
): string | null {
  return normalizeWaNumber(u?.whatsappNumber) ?? normalizeWaNumber(org?.company?.[0]?.telefone);
}

/** wa.me com mensagem pré-preenchida. */
export function waLink(whatsapp: string, text: string): string | null {
  const n = normalizeWaNumber(whatsapp);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

export type WaJourneyStats = {
  criadas: number;
  mensagens: number;
  convertidas: number;
  expiradas: number;
  sem_zap: number;
};

/**
 * Loop diário: garante jornada pra todo TRIAL com whatsapp, enfileira a
 * mensagem do passo pendente (ou nudge), e resolve os desfechos
 * automáticos (ACTIVE → converted; trial vencido → oferta final + expired).
 * Compartilhado entre o cron /api/cron/wa-journey e o script local.
 */
export async function runWaJourneyDaily(): Promise<WaJourneyStats> {
  const stats: WaJourneyStats = { criadas: 0, mensagens: 0, convertidas: 0, expiradas: 0, sem_zap: 0 };
  const now = new Date();

  const users = await prisma.user.findMany({
    // SUSPENDED também: senão jornada de trial vencido vira zumbi "active"
    // para sempre e o lead nunca recebe nem a oferta de expiração (step 8).
    where: { organization: { status: { in: ["TRIAL", "SUSPENDED"] } } },
    include: { organization: { include: { company: { take: 1 } } } },
    orderBy: { createdAt: "asc" },
  });

  const converted = await prisma.whatsJourney.updateMany({
    where: { status: "active", organization: { status: "ACTIVE" } },
    data: { status: "converted", outcome: "pagou" },
  });
  stats.convertidas = converted.count;

  for (const u of users) {
    const org = u.organization;
    // Fixo/inválido não recebe zap — antes a jornada era criada mesmo
    // assim e a mensagem ficava na fila sem destino.
    const zap = resolveZap(u, org);
    if (!org || !zap) {
      stats.sem_zap++;
      continue;
    }

    let journey = await prisma.whatsJourney.findUnique({ where: { organizationId: org.id } });
    if (!journey) {
      const anchor = await pickEditalAnchor(org.id);
      journey = await prisma.whatsJourney.create({
        data: {
          organizationId: org.id,
          userId: u.id,
          edital: anchor ? JSON.stringify(anchor) : null,
        },
      });
      stats.criadas++;
    } else if (journey.status === "attendant") {
      // parked pela IA atendente — promove pra jornada real sem perder o histórico
      const anchor = await pickEditalAnchor(org.id);
      await prisma.whatsJourney.update({
        where: { id: journey.id },
        data: {
          status: "active",
          userId: u.id,
          ...(journey.edital ? {} : { edital: anchor ? JSON.stringify(anchor) : null }),
        },
      });
      journey.status = "active";
    }
    if (journey.status !== "active") continue;

    if (org.status === "SUSPENDED" || (org.trialEndsAt && org.trialEndsAt.getTime() < now.getTime())) {
      const jaTeveExpired = await prisma.whatsJourneyMessage.count({
        where: { journeyId: journey.id, kind: "expired" },
      });
      if (!jaTeveExpired) {
        const editaisCount = await prisma.pncpNotification.count({
          where: {
            organizationId: org.id,
            createdAt: { gte: new Date(now.getTime() - 7 * DIA_MS) },
          },
        });
        const text = buildOutcomeMessage("expired", {
          nome: u.name ?? org.name,
          ed: journey.edital ? (JSON.parse(journey.edital) as EditalAnchor) : null,
          trialEndsAt: org.trialEndsAt,
          faixa: null,
          editaisCount: editaisCount || undefined,
          bfPromo: org.bfPromo === true,
        });
        if (text) {
          await prisma.whatsJourneyMessage.create({
            data: { journeyId: journey.id, step: 8, kind: "expired", text, waLink: waLink(zap, text) },
          });
          stats.mensagens++;
        }
      }
      await prisma.whatsJourney.update({ where: { id: journey.id }, data: { status: "expired" } });
      stats.expiradas++;
      continue;
    }

    const action = await nextJourneyAction(journey);
    if (!action) continue;

    await prisma.$transaction([
      prisma.whatsJourneyMessage.create({
        data: {
          journeyId: journey.id,
          step: action.step,
          kind: action.kind,
          text: action.text,
          waLink: waLink(zap, action.text),
        },
      }),
      prisma.whatsJourney.update({
        where: { id: journey.id },
        data: { lastStepSent: action.step, lastMsgAt: now, stepsDone: JSON.stringify(action.flags) },
      }),
    ]);
    stats.mensagens++;
  }
  return stats;
}

/**
 * Disparo imediato no cadastro: garante a jornada da org e enfileira a
 * primeira mensagem na hora — o service local drena em ~60s, em vez de o
 * lead esperar o próximo cron diário. Idempotente (jornada existente sai
 * pelo caminho normal do cron). Fire-and-forget: nunca quebra o signup.
 */
export async function enqueueSignupJourney(organizationId: string): Promise<void> {
  try {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        user: { orderBy: { createdAt: "asc" }, take: 1 },
        company: { take: 1 },
      },
    });
    const u = org?.user[0];
    const zap = resolveZap(u, org);
    if (!org || !zap || !u || org.status !== "TRIAL") return;

    let journey = await prisma.whatsJourney.findUnique({ where: { organizationId } });
    if (!journey) {
      const anchor = await pickEditalAnchor(organizationId);
      journey = await prisma.whatsJourney.create({
        data: {
          organizationId,
          userId: u.id,
          edital: anchor ? JSON.stringify(anchor) : null,
        },
      });
    }
    if (journey.status !== "active") return;

    const action = await nextJourneyAction(journey);
    if (!action) return;

    await prisma.$transaction([
      prisma.whatsJourneyMessage.create({
        data: {
          journeyId: journey.id,
          step: action.step,
          kind: action.kind,
          text: action.text,
          waLink: waLink(zap, action.text),
        },
      }),
      prisma.whatsJourney.update({
        where: { id: journey.id },
        data: { lastStepSent: action.step, lastMsgAt: new Date(), stepsDone: JSON.stringify(action.flags) },
      }),
    ]);
  } catch (err) {
    // fila de zap nunca pode derrubar o cadastro — mas precisa aparecer no log
    logger.error({ err: err instanceof Error ? err.message : String(err), organizationId }, "[wa-journey] enqueueSignupJourney falhou");
  }
}

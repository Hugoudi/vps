/**
 * Cadência de follow-up PVP (D4, D8, D14, D21) — lógica compartilhada.
 *
 * Chamada por:
 *   - pipeline/followup.ts         (execução local diária)
 *   - app/api/cron/outreach-followup/route.ts  (wrapper Vercel — desabilitado)
 *
 * Cadência:
 *   Step 1 (D1)  — Email inicial com contrato real (disparado por enviar-emails)
 *   Step 2 (D4)  — Cumpre promessa: entrega editais do segmento
 *   Step 3 (D8)  — Prova social: concorrente ganhando
 *   Step 4 (D14) — Urgência: editais fechando esta semana
 *   Step 5 (D21) — Breakup: "devo parar de te avisar?"
 *   Após step 5 → status SENT (encerra).
 *
 * Segurança anti-reenvio (o motivo do disable histórico):
 *   - Opt-out em EmailOptOut → UNSUBSCRIBED, nunca reenvia
 *   - Preflight falhou → suprime + UNSUBSCRIBED
 *   - Já converteu → CONVERTED. Detecta por 3 sinais: User existente,
 *     Organization com mesmo CNPJ, OU FunnelEvent de conversão para o
 *     email/CNPJ (sobrevive à deleção da conta — o caso que motivou o disable).
 */

import { prisma } from "@/lib/db";
import { sendProspectoFollowUp, sendLandingRecoveryEmail } from "@/lib/email";
import { preflightEmail } from "@/lib/email-preflight";
import { fetchPncpOpenProposals, type PncpContratacao } from "@/lib/pncp";
import { trackFunnelEvent } from "@/lib/funnel-db";
import { logger } from "@/lib/logger";

// Intervalos (em dias) desde o D1 (criação da sequência) até cada step
const STEP_DAYS_FROM_D1: Record<number, number> = {
  2: 4,   // D4
  3: 8,   // D8
  4: 14,  // D14
  5: 21,  // D21
};

// Cadência inbound da landing (lead quente, veio sozinho): 2 toques bastam
const RECOVERY_CAMPAIGN = "landing_recovery";
const RECOVERY_STEP3_DELAY_MS = 3 * 24 * 60 * 60 * 1000;
const RECOVERY_RETRY_DELAY_MS = 3 * 24 * 60 * 60 * 1000;

const THROTTLE_MS = 600; // ~100 emails/min

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function normalize(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

async function findEditaisForProspect(
  cnpjFornecedor: string | null,
  uf: string | null,
  keywords: string[]
): Promise<{ orgao: string; objeto: string; valor: number | null; fechaEm: string | null }[]> {
  if (keywords.length === 0) return [];

  try {
    const contratacoes = await fetchPncpOpenProposals(5, uf ?? undefined, 60, 1);
    if (contratacoes.length === 0) return [];

    const matches = contratacoes.filter((c: PncpContratacao) => {
      const obj = normalize(c.objetoCompra ?? "");
      const kw = normalize(c.palavrasChave ?? "");
      return keywords.some((k) => {
        const kn = normalize(k);
        return obj.includes(kn) || kw.includes(kn);
      });
    });

    matches.sort((a, b) => {
      const da = a.dataPublicacaoPncp ? new Date(a.dataPublicacaoPncp).getTime() : 0;
      const db = b.dataPublicacaoPncp ? new Date(b.dataPublicacaoPncp).getTime() : 0;
      return db - da;
    });

    return matches.slice(0, 3).map((c) => ({
      orgao: c.orgaoEntidade?.razaoSocial ?? "Órgão público",
      objeto: c.objetoCompra ?? "",
      valor: c.valorTotalEstimado ?? null,
      fechaEm: c.dataEncerramentoProposta
        ? new Date(c.dataEncerramentoProposta).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })
        : null,
    }));
  } catch (e) {
    logger.warn({ err: e }, "[outreach-followup] Erro ao buscar editais");
    return [];
  }
}

async function findConcorrenteExemplo(
  cnpjFornecedor: string | null,
  orgaoNome: string | null
): Promise<{ nome: string; valor: number; orgao: string } | null> {
  if (!orgaoNome) return null;

  try {
    const concorrentes = await prisma.pncpContratoCache.findMany({
      where: {
        nomeOrgao: { contains: orgaoNome.split(" ")[0], mode: "insensitive" },
        cnpjFornecedor: cnpjFornecedor ? { not: cnpjFornecedor } : undefined,
        valorGlobal: { gte: 10000 },
      },
      select: {
        nomeFornecedor: true,
        valorGlobal: true,
        nomeOrgao: true,
        dataPublicacao: true,
      },
      orderBy: { dataPublicacao: "desc" },
      take: 10,
    });

    if (concorrentes.length === 0) return null;

    const top = concorrentes.sort((a, b) => (b.valorGlobal ?? 0) - (a.valorGlobal ?? 0))[0];
    return {
      nome: top.nomeFornecedor ?? "Concorrente",
      valor: top.valorGlobal ?? 0,
      orgao: top.nomeOrgao ?? orgaoNome,
    };
  } catch (e) {
    logger.warn({ err: e }, "[outreach-followup] Erro ao buscar concorrente");
    return null;
  }
}

async function getProspectKeywords(contratoCacheId: string | null): Promise<string[]> {
  if (!contratoCacheId) return [];
  try {
    const contrato = await prisma.pncpContratoCache.findUnique({
      where: { id: contratoCacheId },
      select: { objeto: true },
    });
    if (!contrato?.objeto) return [];

    const STOP = new Set(["para", "com", "por", "dos", "das", "uma", "que", "seu", "sua",
      "este", "esta", "esse", "essa", "mais", "como", "ate", "sobre",
      "entre", "apos", "bem", "muito", "todo", "toda", "pelo", "pela",
      "nas", "nos", "num", "numa", "nem", "sem", "sob", "nao",
      "aquisicao", "contratacao", "fornecimento", "prestacao",
      "servico", "servicos", "material", "materiais",
      "produto", "produtos", "item", "itens", "contrato"]);

    const tokens = contrato.objeto.toLowerCase()
      .split(/[\s,;./\-–—()\[\]]+/)
      .filter((t) => t.length > 3 && !STOP.has(t));

    const freq = new Map<string, number>();
    for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);

    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k]) => k);
  } catch {
    return [];
  }
}

export interface FollowupResult {
  ok: boolean;
  enviados: number;
  falhas: number;
  skippedOptOut: number;
  skippedConverted: number;
  msg?: string;
  detalhes: { enviados: { id: string; email: string; step: number }[]; falhas: { id: string; email: string; erro: string }[] };
}

export async function runOutreachFollowup(opts: { maxPerRun?: number } = {}): Promise<FollowupResult> {
  const maxPerRun = opts.maxPerRun ?? 100;
  const now = new Date();

  const pending = await prisma.outreachSequence.findMany({
    where: {
      status: "PENDING",
      nextStepAt: { lte: now },
      step: { gte: 2, lte: 5 },
    },
    take: maxPerRun,
    orderBy: { nextStepAt: "asc" },
  });

  // Leads inbound da landing saem primeiro quando a cota aperta.
  pending.sort((a, b) =>
    (b.utmCampaign === RECOVERY_CAMPAIGN ? 1 : 0) - (a.utmCampaign === RECOVERY_CAMPAIGN ? 1 : 0)
  );

  if (pending.length === 0) {
    return { ok: true, enviados: 0, falhas: 0, skippedOptOut: 0, skippedConverted: 0, msg: "Nenhum follow-up pendente", detalhes: { enviados: [], falhas: [] } };
  }

  const allEmails = pending.map((p) => p.email.toLowerCase().trim()).filter(Boolean);
  const optOuts = await prisma.emailOptOut.findMany({
    where: { email: { in: allEmails } },
    select: { email: true },
  });
  const suppressed = new Set(optOuts.map((o) => o.email.toLowerCase()));

  const enviados: { id: string; email: string; step: number }[] = [];
  const falhas: { id: string; email: string; erro: string }[] = [];
  let skippedOptOut = 0;
  let skippedConverted = 0;

  for (const seq of pending) {
    const email = seq.email.toLowerCase().trim();

    if (suppressed.has(email)) {
      skippedOptOut++;
      await prisma.outreachSequence.update({ where: { id: seq.id }, data: { status: "UNSUBSCRIBED" } });
      continue;
    }

    const pre = await preflightEmail(email);
    if (!pre.ok) {
      await prisma.emailOptOut.upsert({
        where:  { email },
        create: { email, source: pre.reason === "disposable" ? "disposable" : "bounce", reason: pre.reason },
        update: { source: pre.reason === "disposable" ? "disposable" : "bounce", reason: pre.reason },
      }).catch(() => {});
      await prisma.outreachSequence.update({ where: { id: seq.id }, data: { status: "UNSUBSCRIBED" } });
      skippedOptOut++;
      continue;
    }

    // Conversão: user existente, org com mesmo CNPJ, OU evento de conversão
    // no funil (cobre conta deletada — o FunnelEvent permanece).
    const cnpjDigits = seq.cnpjFornecedor?.replace(/\D/g, "") ?? null;
    const [existingUser, existingOrg, conversionEvent] = await Promise.all([
      prisma.user.findFirst({ where: { email: seq.email }, select: { id: true } }),
      cnpjDigits
        ? prisma.organization.findFirst({
            where: { OR: [{ cnpj: cnpjDigits }, { cnpj: seq.cnpjFornecedor! }] },
            select: { id: true },
          })
        : null,
      prisma.funnelEvent.findFirst({
        where: {
          event: { in: ["signup:complete", "trial:started", "checkout:completed"] },
          OR: [
            { email: seq.email },
            ...(cnpjDigits ? [{ data: { path: ["cnpjForn"], string_contains: cnpjDigits } }] : []),
          ],
        },
        select: { id: true },
      }),
    ]);
    if (existingUser || existingOrg || conversionEvent) {
      skippedConverted++;
      await prisma.outreachSequence.update({
        where: { id: seq.id },
        data: { status: "CONVERTED", convertedAt: new Date() },
      });
      continue;
    }

    try {
      const isRecovery = seq.utmCampaign === RECOVERY_CAMPAIGN;
      const step = seq.step as 2 | 3 | 4 | 5;

      if (isRecovery) {
        let keywords: string[] = [];
        if (seq.signupToken) {
          const tok = await prisma.signupToken.findUnique({
            where: { token: seq.signupToken ?? undefined },
            select: { data: true },
          });
          const t = (tok?.data as any)?.termos;
          if (Array.isArray(t)) keywords = t.filter((x: unknown) => typeof x === "string");
        }
        if (keywords.length === 0) keywords = await getProspectKeywords(seq.contratoCacheId);

        const editaisResumo = await findEditaisForProspect(seq.cnpjFornecedor, null, keywords);

        if (step === 2 && editaisResumo.length === 0) {
          await prisma.outreachSequence.update({
            where: { id: seq.id },
            data: seq.sentAt
              ? { status: "SENT", nextStepAt: null }
              : { sentAt: now, nextStepAt: new Date(now.getTime() + RECOVERY_RETRY_DELAY_MS) },
          });
          continue;
        }

        const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";
        const signupLink = seq.signupToken
          ? `${appUrl}/convite?t=${seq.signupToken}&utm_source=landing&utm_medium=email&utm_campaign=${RECOVERY_CAMPAIGN}`
          : `${appUrl}/signup?utm_source=landing&utm_medium=email&utm_campaign=${RECOVERY_CAMPAIGN}`;

        await sendLandingRecoveryEmail({
          to: seq.email,
          nomeEmpresa: seq.nomeEmpresa,
          step: step === 3 ? 3 : 2,
          editaisResumo,
          signupLink,
        });

        await trackFunnelEvent({
          stage: "acquisition",
          event: "landing:recovery_sent",
          email: seq.email,
          source: RECOVERY_CAMPAIGN,
          data: { step, cnpj: seq.cnpjFornecedor },
        });

        if (step >= 3) {
          await prisma.outreachSequence.update({
            where: { id: seq.id },
            data: { step, status: "SENT", sentAt: now, nextStepAt: null },
          });
        } else {
          await prisma.outreachSequence.update({
            where: { id: seq.id },
            data: { step: 3, sentAt: now, nextStepAt: new Date(now.getTime() + RECOVERY_STEP3_DELAY_MS) },
          });
        }
        enviados.push({ id: seq.id, email: seq.email, step });
        await sleep(THROTTLE_MS);
        continue;
      }

      let editaisResumo: { orgao: string; objeto: string; valor: number | null; fechaEm: string | null }[] = [];
      let concorrenteExemplo: { nome: string; valor: number; orgao: string } | null = null;

      if (step === 2 || step === 4) {
        const keywords = await getProspectKeywords(seq.contratoCacheId);
        editaisResumo = await findEditaisForProspect(seq.cnpjFornecedor, null, keywords);
      }

      if (step === 3) {
        const contrato = seq.contratoCacheId
          ? await prisma.pncpContratoCache.findUnique({
              where: { id: seq.contratoCacheId ?? undefined },
              select: { nomeOrgao: true },
            })
          : null;
        concorrenteExemplo = await findConcorrenteExemplo(seq.cnpjFornecedor, contrato?.nomeOrgao ?? null);
      }

      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";
      const signupLink = seq.signupToken
        ? `${appUrl}/convite?t=${seq.signupToken}&utm_source=outreach&utm_medium=email&utm_campaign=${seq.utmCampaign ?? "licitantes_followup"}`
        : `${appUrl}/signup?utm_source=outreach&utm_medium=email&utm_campaign=${seq.utmCampaign ?? "licitantes_followup"}`;

      await sendProspectoFollowUp({
        to: seq.email,
        nomeEmpresa: seq.nomeEmpresa ?? "Empresa",
        nomeFantasia: seq.nomeFantasia,
        step,
        editaisResumo,
        concorrenteExemplo,
        signupLink,
      });

      const nextStep = step + 1;
      const isLastStep = step === 5;

      if (isLastStep) {
        await prisma.outreachSequence.update({
          where: { id: seq.id },
          data: { step, status: "SENT", sentAt: now, nextStepAt: null },
        });
      } else {
        const nextDayFromD1 = STEP_DAYS_FROM_D1[nextStep] ?? 21;
        const nextStepAt = new Date(seq.createdAt.getTime() + nextDayFromD1 * 24 * 60 * 60 * 1000);
        await prisma.outreachSequence.update({
          where: { id: seq.id },
          data: { step: nextStep, sentAt: now, nextStepAt },
        });
      }

      enviados.push({ id: seq.id, email: seq.email, step });
    } catch (e: unknown) {
      falhas.push({ id: seq.id, email: seq.email, erro: e instanceof Error ? e.message : String(e) });
    }

    await sleep(THROTTLE_MS);
  }

  return {
    ok: true,
    enviados: enviados.length,
    falhas: falhas.length,
    skippedOptOut,
    skippedConverted,
    detalhes: { enviados, falhas },
  };
}

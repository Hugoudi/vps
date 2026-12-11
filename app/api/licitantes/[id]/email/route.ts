/**
 * POST /api/licitantes/[id]/email
 *
 * Envia email de prospecção personalizado para um licitante,
 * com os últimos contratos ganhos no PNCP incluídos no corpo.
 * Atualiza o status para CONTATADO e registra contatadoEm.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { sendProspectoOutreach } from "@/lib/email";
import { isMarketingEmailEnabled } from "@/lib/email-marketing";
import { fetchUltimaHomologacao } from "@/lib/pncp";
import { createSignupConviteLink } from "@/lib/signup-link";
import { trackEmailSent } from "@/lib/funnel-db";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const [user, err] = await requirePermission("canAccessConfig");
  if (err) return err;
  if (!user?.isSuperAdmin) return NextResponse.json({ error: "Apenas superadmin" }, { status: 403 });

  if (!isMarketingEmailEnabled()) {
    return NextResponse.json(
      { error: "Envio de prospecção desabilitado (EMAIL_MARKETING_ENABLED)" },
      { status: 403 },
    );
  }

  const { id } = await params;

  // ── Busca prospecto ─────────────────────────────────────────────────────────
  const prospecto = await prisma.licitanteProspecto.findFirst({
    where: { id, isActive: true },
  });
  if (!prospecto) return NextResponse.json({ error: "Prospecto não encontrado" }, { status: 404 });
  if (!prospecto.email) return NextResponse.json({ error: "Este prospecto não tem email cadastrado" }, { status: 422 });

  // ── Supressão: nunca envia para opt-out/bounce/complaint ────────────────────
  // A rota em massa já faz esse check — o envio individual precisa da mesma
  // disciplina para não queimar a reputação do domínio.
  const optOut = await prisma.emailOptOut.findUnique({
    where: { email: prospecto.email.toLowerCase().trim() },
    select: { email: true, source: true },
  });
  if (optOut) {
    return NextResponse.json(
      { error: `Email suprimido (${optOut.source ?? "opt-out"}). Não reenviar.` },
      { status: 422 },
    );
  }

  // ── Verifica se já foi contatado recentemente (últimos 30 dias) ─────────────
  if (prospecto.contatadoEm) {
    const diasDesdeContato = Math.floor(
      (Date.now() - new Date(prospecto.contatadoEm).getTime()) / 86_400_000,
    );
    if (diasDesdeContato < 30) {
      return NextResponse.json(
        { error: `Email já enviado há ${diasDesdeContato} dia(s). Aguarde 30 dias para reenviar.` },
        { status: 429 },
      );
    }
  }

  // ── Busca últimos contratos do CNPJ no cache PncpContractDetail ─────────────
  const contratos = await prisma.pncpContractDetail.findMany({
    where:   { cnpjFornecedor: prospecto.cnpj },
    orderBy: { dataAssinatura: "desc" },
    take:    10,
    select:  { objeto: true, valor: true, nomeOrgao: true, cnpjOrgao: true, uf: true, dataAssinatura: true, numeroControle: true },
  });

  // ── Busca última homologação com data exata (enriquecimento ao vivo) ────────
  const ultimaHomologacao = await fetchUltimaHomologacao(
    prospecto.cnpj,
    contratos.map((c) => ({
      ...c,
      cnpjOrgao:      c.cnpjOrgao      ?? null,
      numeroControle: c.numeroControle ?? "",
    })).filter((c) => c.numeroControle !== ""),
  );

  // ── Calcula stats do PNCP se não estiverem no cadastro ──────────────────────
  const totalContratos = prospecto.totalContratos ?? contratos.length;
  const valorTotal     = prospecto.valorTotal
    ?? contratos.reduce((s, c) => s + (c.valor ?? 0), 0);
  const ufsAtuacao     = prospecto.ufsAtuacao.length > 0
    ? prospecto.ufsAtuacao
    : [...new Set(contratos.map((c) => c.uf).filter(Boolean))] as string[];

  // ── Gera link /convite com token (contexto do contrato + dados do lead) ────
  // Sem isso o e-mail cai no /signup genérico (4 campos, sem contexto) —
  // principal causa de abandono do funil PVP.
  const contratoRecente = contratos[0];
  const signupLink = await createSignupConviteLink(
    {
      orgao:          contratoRecente?.nomeOrgao ?? ultimaHomologacao?.nomeOrgao ?? null,
      uf:             contratoRecente?.uf ?? null,
      valor:          contratoRecente?.valor ?? ultimaHomologacao?.valor ?? null,
      objeto:         contratoRecente?.objeto ?? null,
      pncp:           contratoRecente?.numeroControle ?? null,
      dataPublicacao: contratoRecente?.dataAssinatura ?? ultimaHomologacao?.dataAssinatura ?? null,
      cnpjForn:       prospecto.cnpj,
      nomeForn:       prospecto.nomeFantasia ?? prospecto.nome ?? null,
      emailForn:      prospecto.email,
      telForn:        prospecto.telefone ?? null,
      plan:           "professional",
    },
    { utmSource: "email", utmCampaign: "licitantes_pvp", utmMedium: "email" },
  );

  // ── Prova de escala real (vai no email: "já mapeamos N contratos") ───────────
  const totalMapeado = await prisma.pncpContratoCache.count().catch(() => 0);

  // ── Dispara email ────────────────────────────────────────────────────────────
  try {
    await sendProspectoOutreach({
      to:                prospecto.email,
      nomeEmpresa:       prospecto.nome    ?? prospecto.cnpj,
      nomeFantasia:      prospecto.nomeFantasia,
      totalContratos,
      valorTotal,
      ufsAtuacao,
      contratos,
      ultimaHomologacao: ultimaHomologacao ?? undefined,
      signupLink:        signupLink ?? undefined,
      totalMapeado:      totalMapeado || undefined,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logger.error({ err: msg, prospecto: id }, "[licitantes/email] falha no envio");
    return NextResponse.json({ error: `Falha ao enviar: ${msg}` }, { status: 500 });
  }

  // ── Atualiza status no banco ─────────────────────────────────────────────────
  await prisma.licitanteProspecto.update({
    where: { id },
    data: {
      status:      "CONTATADO",
      contatadoEm: new Date(),
      updatedAt:   new Date(),
    },
  });

  // ── Tracking do funil — sem isso, envios individuais não aparecem no /admin/funnel
  const signupTokenValue = signupLink ? new URL(signupLink).searchParams.get("t") ?? undefined : undefined;
  trackEmailSent({
    email:          prospecto.email,
    cnpjFornecedor: prospecto.cnpj,
    nomeEmpresa:    prospecto.nome ?? undefined,
    signupToken:    signupTokenValue,
    source:         "outreach-licitantes",
  }).catch(() => {});

  // ── Entrada na cadência de follow-up (D4/D8/D14/D21) ────────────────────────
  // A rota em massa já enrola cada envio numa OutreachSequence — o envio
  // individual precisa do mesmo tratamento ou o prospect morre no D1.
  try {
    const nextStepAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000); // D4
    await prisma.outreachSequence.create({
      data: {
        email:          prospecto.email.toLowerCase().trim(),
        cnpjFornecedor: prospecto.cnpj,
        nomeEmpresa:    prospecto.nome ?? null,
        nomeFantasia:   prospecto.nomeFantasia ?? null,
        step:           2,
        status:         "PENDING",
        sentAt:         new Date(),
        nextStepAt,
        signupToken:    signupTokenValue ?? null,
        utmCampaign:    "licitantes_pvp",
        utmSource:      "email",
      },
    });
  } catch (seqErr) {
    logger.warn({ err: seqErr, prospecto: id }, "[licitantes/email] OutreachSequence não criada");
  }

  logger.info({ prospecto: id, email: prospecto.email }, "[licitantes/email] enviado com sucesso");
  return NextResponse.json({ ok: true, to: prospecto.email });
}

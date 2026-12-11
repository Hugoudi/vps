/**
 * lib/signup-link.ts
 *
 * Gera um SignupToken opaco com os dados de contexto do lead
 * (contrato, fornecedor, campanha) e retorna o link /convite?t=TOKEN
 * usado nos e-mails de prospecção.
 *
 * Centraliza a lógica para que todos os remetentes de e-mail
 * (enviar-emails, licitantes/[id]/email, outreach-followup)
 * gerem links idênticos.
 */

import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";

export interface SignupTokenData {
  // Contexto do contrato/homologação que motivou o contato
  orgao?:          string | null;
  uf?:             string | null;
  pncp?:           string | null;
  valor?:          number | null;
  objeto?:         string | null;
  compraKey?:      string | null;
  numeroContrato?: string | null;
  dataPublicacao?: string | null;
  tipoContrato?:   string | null;
  vigenciaInicio?: string | null;
  vigenciaFim?:    string | null;
  // Dados do fornecedor (pré-preenchimento do cadastro)
  cnpjForn?:  string | null;
  nomeForn?:  string | null;
  emailForn?: string | null;
  telForn?:   string | null;
  cnaeForn?:  string | null;
  // Atribuição
  campaignId?:   string | null;
  plan?:         string | null;
  utm_source?:   string | null;
  utm_campaign?: string | null;
  // Keywords que originaram o lead (landing) — usadas pela cadência recovery
  termos?:       string[] | null;
}

const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias (cadência vai até D21)

/**
 * Cria um SignupToken e retorna a URL absoluta /convite?t=...&utm_...
 * Retorna null se a criação falhar (caller deve usar fallback /signup).
 */
export async function createSignupConviteLink(
  data: SignupTokenData,
  opts?: {
    ttlMs?: number;
    utmSource?: string;
    utmCampaign?: string;
    utmMedium?: string;
  },
): Promise<string | null> {
  try {
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + (opts?.ttlMs ?? DEFAULT_TTL_MS));

    await prisma.signupToken.create({
      data: {
        token,
        expiresAt,
        data: JSON.parse(JSON.stringify({
          ...data,
          utm_source:   data.utm_source   ?? opts?.utmSource   ?? null,
          utm_campaign: data.utm_campaign ?? opts?.utmCampaign ?? null,
        })),
      },
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";
    const url = new URL("/convite", appUrl);
    url.searchParams.set("t", token);
    if (opts?.utmSource)   url.searchParams.set("utm_source", opts.utmSource);
    if (opts?.utmCampaign) url.searchParams.set("utm_campaign", opts.utmCampaign);
    if (opts?.utmMedium)   url.searchParams.set("utm_medium", opts.utmMedium);
    return url.toString();
  } catch (err) {
    console.error("[signup-link] Erro ao criar SignupToken:", err);
    return null;
  }
}

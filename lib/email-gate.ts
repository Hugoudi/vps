/**
 * Email Gate — controle centralizado de quem pode receber emails transacionais.
 *
 * Regra de negócio: apenas organizações com status TRIAL ou ACTIVE podem
 * receber emails transacionais (alertas PNCP, diários, certidões, monitores,
 * digests, etc.). Organizações SUSPENDED e CANCELLED são silenciadas.
 *
 * Superadmins bypassam esta verificação (emails operacionais/sistema).
 *
 * Uso típico em crons:
 *   import { orgsEligibleForEmail } from "@/lib/email-gate";
 *   const orgs = await orgsEligibleForEmail({ includeKeywords: true });
 *
 * Uso em endpoints autenticados:
 *   import { canReceiveEmails } from "@/lib/email-gate";
 *   if (!(await canReceiveEmails(user))) return;
 *
 * Uso em Prisma where:
 *   import { EMAIL_ELIGIBLE_STATUS } from "@/lib/email-gate";
 *   where: { status: { in: EMAIL_ELIGIBLE_STATUS }, ... }
 */

import { prisma } from "./db";

/** Status de organização que permitem envio de emails transacionais */
export const EMAIL_ELIGIBLE_STATUS = ["TRIAL", "ACTIVE"] as const;

/** Status de organização que bloqueiam envio de emails transacionais */
export const EMAIL_BLOCKED_STATUS = ["SUSPENDED", "CANCELLED"] as const;

export type EmailEligibleStatus = (typeof EMAIL_ELIGIBLE_STATUS)[number];
export type EmailBlockedStatus = (typeof EMAIL_BLOCKED_STATUS)[number];

/**
 * Verifica se um usuário pode receber emails transacionais.
 * Considera: isActive do usuário, status da organização e flag isSuperAdmin.
 */
export async function canReceiveEmails(user: {
  isActive?: boolean;
  isSuperAdmin?: boolean;
  organizationId?: string | null;
}): Promise<boolean> {
  // Usuário inativo nunca recebe email
  if (user.isActive === false) return false;

  // Superadmin bypassa gate de organização (emails operacionais)
  if (user.isSuperAdmin) return true;

  // Sem organização: permite (ex.: fluxos de signup/landing)
  if (!user.organizationId) return true;

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId },
    select: { status: true },
  });

  if (!org) return false;

  return EMAIL_ELIGIBLE_STATUS.includes(org.status as EmailEligibleStatus);
}

/**
 * Verifica se uma organização (por ID) pode receber emails transacionais.
 * Cache-friendly: uma única query leve (apenas coluna status).
 */
export async function orgCanReceiveEmails(organizationId: string): Promise<boolean> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { status: true },
  });

  if (!org) return false;

  return EMAIL_ELIGIBLE_STATUS.includes(org.status as EmailEligibleStatus);
}

/**
 * Filtra uma lista de IDs de organização, retornando apenas as elegíveis.
 * Usa uma única query com `findMany` + `in` para evitar N+1.
 */
export async function filterEligibleOrgIds(organizationIds: string[]): Promise<Set<string>> {
  if (organizationIds.length === 0) return new Set();

  const eligible = await prisma.organization.findMany({
    where: {
      id: { in: organizationIds },
      status: { in: [...EMAIL_ELIGIBLE_STATUS] },
    },
    select: { id: true },
  });

  return new Set(eligible.map((o) => o.id));
}

/**
 * Busca organizações elegíveis para envio de email, com includes opcionais.
 * Substitui o padrão `prisma.organization.findMany({})` sem filtro de status
 * que era usado em vários crons.
 *
 * @param options.includeKeywords  - inclui pncpKeyword ativas
 * @param options.includeUsers     - inclui users ativos (email, name)
 * @param options.includeCompany   - inclui company ativa com CNPJ
 * @param options.extraWhere       - condições adicionais de filtro
 */
export async function orgsEligibleForEmail(options?: {
  includeKeywords?: boolean;
  includeUsers?: boolean;
  includeCompany?: boolean;
  extraWhere?: Record<string, unknown>;
}) {
  const where = {
    status: { in: [...EMAIL_ELIGIBLE_STATUS] },
    ...(options?.extraWhere ?? {}),
  };

  const include: Record<string, unknown> = {};

  if (options?.includeKeywords) {
    include.pncpKeyword = {
      where: { isActive: true },
      select: { keyword: true, uf: true, valorMaximo: true },
    };
  }

  if (options?.includeUsers) {
    include.user = {
      where: { isActive: true },
      select: { id: true, email: true, name: true, organizationId: true },
    };
  }

  if (options?.includeCompany) {
    include.company = {
      where: { isActive: true, cnpj: { not: null } },
      select: { cnpj: true, name: true },
    };
  }

  const hasIncludes = Object.keys(include).length > 0;

  const args: Record<string, unknown> = { where };
  if (hasIncludes) {
    args.include = include;
  } else {
    args.select = { id: true, name: true, status: true };
  }

  return prisma.organization.findMany(args as any) as Promise<any[]>;
}

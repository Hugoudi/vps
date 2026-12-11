
import { prisma } from "./db";
import { logger } from "./logger";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { cache as reactCache } from "react";

const SESSION_COOKIE = "sessionToken";
const SESSION_DURATION_DAYS = 30;

export function generateSessionToken(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Versão interna sem cache — faz a query ao banco.
 * Envolve getCurrentUser com React.cache() para deduplicar chamadas
 * dentro do mesmo request (Server Components + Route Handlers compartilham).
 */
async function fetchCurrentUser() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE)?.value;

    if (!token) return null;

    const session = await prisma.session.findUnique({
      where: { token },
      include: {
        user: {
          include: {
            organization: {
              select: { id: true, name: true, slug: true, plan: true, status: true, trialEndsAt: true, currentPeriodEnd: true, maxUsers: true, maxBids: true, bfPromo: true },
            },
          },
        },
      },
    });

    if (!session) return null;
    if (session.expiresAt < new Date()) {
      await prisma.session.delete({ where: { token } }).catch(() => {});
      return null;
    }
    if (!session.user.isActive) return null;

    // Atualiza lastSeenAt de forma assíncrona (fire-and-forget), máx 1x por 5 min
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const lastSeen = (session.user as any).lastSeenAt as Date | null | undefined;
    if (!lastSeen || lastSeen < fiveMinutesAgo) {
      prisma.user.update({ where: { id: session.user.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
    }

    return session.user;
  } catch (error) {
    logger.error({ err: error }, "[auth] Error getting current user");
    return null;
  }
}

/**
 * Retorna o usuário autenticado, com cache por request.
 * Usa React.cache() para que múltiplas chamadas no mesmo request
 * (ex: middleware + handler + Server Components) façam apenas 1 query ao banco.
 */
export const getCurrentUser = reactCache(fetchCurrentUser);

export async function getUserSession() {
  const user = await getCurrentUser();
  if (!user) return null;
  return {
    ...user,
    userId: user.id,
    organizationId: user.organizationId ?? null,
  };
}

export async function getOrganizationId(): Promise<string | null> {
  const user = await getCurrentUser();
  return user?.organizationId ?? null;
}

export async function isAuthenticated() {
  const user = await getCurrentUser();
  return !!user;
}

export async function requireAuth() {
  const user = await getCurrentUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function requireOrgAuth() {
  const user = await getCurrentUser();
  if (!user) throw new Error("Unauthorized");
  if (!user.organizationId) throw new Error("No organization associated with this user");
  return { ...user, organizationId: user.organizationId };
}

export function hasOrganizationAccess(
  user: Pick<AuthedUser, "organizationId" | "isSuperAdmin">,
  resourceOrganizationId: string | null | undefined,
) {
  if (user.isSuperAdmin) return true;
  return (user.organizationId ?? null) === (resourceOrganizationId ?? null);
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    name: SESSION_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export function sessionExpiresAt(): Date {
  const d = new Date();
  d.setDate(d.getDate() + SESSION_DURATION_DAYS);
  return d;
}

export { SESSION_COOKIE };

// ---------------------------------------------------------------------------
// RBAC — verificação de permissões granulares
// ---------------------------------------------------------------------------

export type PermissionKey =
  | "canViewBids" | "canCreateBids" | "canEditBids" | "canDeleteBids"
  | "canViewProposals" | "canCreateProposals" | "canEditProposals" | "canDeleteProposals"
  | "canViewAtas" | "canCreateAtas" | "canEditAtas" | "canDeleteAtas"
  | "canViewCommitments" | "canCreateCommitments" | "canEditCommitments" | "canDeleteCommitments"
  | "canAccessConfig" | "canManageUsers" | "canManageMonitors";

type AuthedUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/**
 * Verifica autenticação + permissão granular + plano/trial da org.
 * - ADMIN: passa sempre (RBAC).
 * - GERENTE: passa em qualquer permissão canView*.
 * - Outros: checam a flag booleana correspondente no usuário.
 * - Mutations (non-canView): exige org ACTIVE ou TRIAL não expirado.
 * Retorna [user, null] em sucesso ou [null, NextResponse 401/403] em falha.
 */
export async function requirePermission(
  permission: PermissionKey,
): Promise<[AuthedUser, null] | [null, NextResponse]> {
  const user = await getCurrentUser();
  if (!user) {
    return [null, NextResponse.json({ error: "Não autenticado" }, { status: 401 })];
  }

  // --- RBAC ---
  const isViewOnly = permission.startsWith("canView");
  if (user.role !== "ADMIN" && !user.isSuperAdmin) {
    if (isViewOnly && user.role === "GERENTE") {
      // ok
    } else if (!(user as Record<string, unknown>)[permission]) {
      return [null, NextResponse.json({ error: "Sem permissão para esta ação" }, { status: 403 })];
    }
  }

  // --- Plan / Trial enforcement --- (superadmin bypassa tudo)
  if (user.organization && !user.isSuperAdmin) {
    const org = user.organization;
    const now = new Date();
    // canAccessConfig sempre passa (necessário para renovar/assinar)
    const isConfigAccess = permission === "canAccessConfig";
    // SUSPENDED e CANCELLED: bloqueia qualquer acesso (exceto config para renovar)
    if (!isConfigAccess && org.status === "SUSPENDED") {
      return [null, NextResponse.json({ error: "Organização suspensa. Entre em contato com o suporte." }, { status: 403 })];
    }
    if (!isConfigAccess && org.status === "CANCELLED") {
      return [null, NextResponse.json({ error: "Assinatura cancelada. Renove para continuar." }, { status: 403 })];
    }
    // Trial expirado: bloqueia apenas mutations (exceto config, que é necessário para assinar)
    if (!isViewOnly && !isConfigAccess && org.status === "TRIAL" && org.trialEndsAt && org.trialEndsAt < now) {
      return [null, NextResponse.json({ error: "Período de avaliação encerrado. Assine um plano para continuar." }, { status: 403 })];
    }
  }

  return [user, null];
}

/**
 * Apenas verifica se o usuário está autenticado, sem exigir permissão específica.
 * Também bloqueia se o trial expirou ou org está suspensa/cancelada.
 * Retorna [user, null] ou [null, NextResponse 401/403].
 */
export async function checkAuth(): Promise<[AuthedUser, null] | [null, NextResponse]> {
  const user = await getCurrentUser();
  if (!user) {
    return [null, NextResponse.json({ error: "Não autenticado" }, { status: 401 })];
  }

  // --- Verificação de status da organização --- (superadmin bypassa tudo)
  if (user.organization && !user.isSuperAdmin) {
    const org = user.organization;
    const now = new Date();

    // SUSPENDED ou CANCELLED: bloqueia tudo
    if (org.status === "SUSPENDED") {
      return [null, NextResponse.json({ error: "Organização suspensa. Entre em contato com o suporte." }, { status: 403 })];
    }
    if (org.status === "CANCELLED") {
      return [null, NextResponse.json({ error: "Assinatura cancelada. Renove para continuar." }, { status: 403 })];
    }
    // Trial expirado: também bloqueia (redireciona para pagamento)
    if (org.status === "TRIAL" && org.trialEndsAt && org.trialEndsAt < now) {
      return [null, NextResponse.json({ error: "Trial expirado", redirectTo: "/config/plan" }, { status: 403 })];
    }
  }

  return [user, null];
}

export async function requireSuperAdmin(): Promise<[AuthedUser, null] | [null, NextResponse]> {
  const user = await getCurrentUser();
  if (!user) {
    return [null, NextResponse.json({ error: "Não autenticado" }, { status: 401 })];
  }
  if (!user.isSuperAdmin) {
    return [null, NextResponse.json({ error: "Acesso negado" }, { status: 403 })];
  }
  return [user, null];
}

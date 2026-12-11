import { prisma } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { requirePermission } from '@/lib/auth';
import { createAuditLog } from '@/lib/audit';
import { upsertSetting } from '@/lib/settings';
import { z } from 'zod';

const createUserSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  password: z.string().min(1),
  role: z.string().optional(),
  isActive: z.boolean().optional(),
  canViewBids: z.boolean().optional(),
  canCreateBids: z.boolean().optional(),
  canEditBids: z.boolean().optional(),
  canDeleteBids: z.boolean().optional(),
  canViewProposals: z.boolean().optional(),
  canCreateProposals: z.boolean().optional(),
  canEditProposals: z.boolean().optional(),
  canDeleteProposals: z.boolean().optional(),
  canViewAtas: z.boolean().optional(),
  canCreateAtas: z.boolean().optional(),
  canEditAtas: z.boolean().optional(),
  canDeleteAtas: z.boolean().optional(),
  canViewCommitments: z.boolean().optional(),
  canCreateCommitments: z.boolean().optional(),
  canEditCommitments: z.boolean().optional(),
  canDeleteCommitments: z.boolean().optional(),
  canAccessConfig: z.boolean().optional(),
  canManageUsers: z.boolean().optional(),
  canViewHomeBids: z.boolean().optional(),
  canViewHomeAtas: z.boolean().optional(),
  canViewHomeProposals: z.boolean().optional(),
  canViewHomeCommitments: z.boolean().optional(),
  canViewHomeExpiredAtas: z.boolean().optional(),
  canViewHomeExpiringSoonAtas: z.boolean().optional(),
  canViewHomePinnedReports: z.boolean().optional(),
}).passthrough();

const HOME_PERMISSION_FIELDS = [
  'canViewHomeBids',
  'canViewHomeAtas',
  'canViewHomeProposals',
  'canViewHomeCommitments',
  'canViewHomeExpiredAtas',
  'canViewHomeExpiringSoonAtas',
  'canViewHomePinnedReports',
] as const;

function getInvalidHomePermissionFields(payload: Record<string, unknown>) {
  return HOME_PERMISSION_FIELDS.filter(
    (field) => payload[field] !== undefined && typeof payload[field] !== 'boolean'
  );
}

function stripHomePermissionFields(payload: Record<string, unknown>) {
  const sanitized = { ...payload };
  for (const field of HOME_PERMISSION_FIELDS) {
    delete sanitized[field];
  }
  return sanitized;
}

function isHomePermissionColumnError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes('canViewHome') ||
    message.includes('Unknown arg') ||
    message.includes('column')
  );
}

function getHomePermissionsFromPayload(payload: Record<string, unknown>) {
  return {
    canViewHomeBids: Boolean(payload.canViewHomeBids),
    canViewHomeAtas: Boolean(payload.canViewHomeAtas),
    canViewHomeProposals: Boolean(payload.canViewHomeProposals),
    canViewHomeCommitments: Boolean(payload.canViewHomeCommitments),
    canViewHomeExpiredAtas: Boolean(payload.canViewHomeExpiredAtas),
    canViewHomeExpiringSoonAtas: Boolean(payload.canViewHomeExpiringSoonAtas),
    canViewHomePinnedReports: Boolean(payload.canViewHomePinnedReports),
  };
}

async function persistHomePermissionsIfPossible(userId: string, payload: Record<string, unknown>) {
  try {
    await prisma.$executeRaw`
      UPDATE "User"
      SET
        "canViewHomeBids" = ${Boolean(payload.canViewHomeBids)},
        "canViewHomeAtas" = ${Boolean(payload.canViewHomeAtas)},
        "canViewHomeProposals" = ${Boolean(payload.canViewHomeProposals)},
        "canViewHomeCommitments" = ${Boolean(payload.canViewHomeCommitments)},
        "canViewHomeExpiredAtas" = ${Boolean(payload.canViewHomeExpiredAtas)},
        "canViewHomeExpiringSoonAtas" = ${Boolean(payload.canViewHomeExpiringSoonAtas)},
        "canViewHomePinnedReports" = ${Boolean(payload.canViewHomePinnedReports)}
      WHERE "id" = ${userId}
    `;
  } catch {
    // Ignora quando a coluna ainda não existe no banco
  }
}

async function persistHomePermissionsInSettings(userId: string, payload: Record<string, unknown>) {
  const key = `home_permissions_user_${userId}`;
  const value = JSON.stringify(getHomePermissionsFromPayload(payload));
  await upsertSetting(key, value, null);
}

async function readHomePermissionsMapIfPossible() {
  try {
    const rows = await prisma.$queryRaw<Array<any>>`
      SELECT
        "id",
        "canViewHomeBids",
        "canViewHomeAtas",
        "canViewHomeProposals",
        "canViewHomeCommitments",
        "canViewHomeExpiredAtas",
        "canViewHomeExpiringSoonAtas",
        "canViewHomePinnedReports"
      FROM "User"
    `;

    return rows.reduce((acc, row) => {
      acc[row.id] = row;
      return acc;
    }, {} as Record<string, any>);
  } catch {
    return {} as Record<string, any>;
  }
}

async function readHomePermissionsFromSettingsMap(userIds: string[]) {
  if (!userIds.length) {
    return {} as Record<string, any>;
  }

  const keys = userIds.map((id) => `home_permissions_user_${id}`);
  const settings = await prisma.appSettings.findMany({
    where: { key: { in: keys } },
  });

  return settings.reduce((acc, setting) => {
    const id = setting.key.replace("home_permissions_user_", "");
    try {
      acc[id] = JSON.parse(setting.value);
    } catch {
      acc[id] = null;
    }
    return acc;
  }, {} as Record<string, any>);
}

export async function GET() {
  try {
    const [user, err] = await requirePermission('canManageUsers');
    if (err) return err;
    const orgId = user.organizationId ?? null;
    const usersRaw = await prisma.user.findMany({
      where: orgId ? { organizationId: orgId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const homePermissionsByUserId = await readHomePermissionsMapIfPossible();
    const homePermissionsFromSettingsByUserId = await readHomePermissionsFromSettingsMap(
      usersRaw.map((user: any) => user.id)
    );

    const users = usersRaw.map((user: any) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
      canViewBids: user.canViewBids,
      canCreateBids: user.canCreateBids,
      canEditBids: user.canEditBids,
      canDeleteBids: user.canDeleteBids,
      canViewProposals: user.canViewProposals,
      canCreateProposals: user.canCreateProposals,
      canEditProposals: user.canEditProposals,
      canDeleteProposals: user.canDeleteProposals,
      canViewAtas: user.canViewAtas,
      canCreateAtas: user.canCreateAtas,
      canEditAtas: user.canEditAtas,
      canDeleteAtas: user.canDeleteAtas,
      canViewCommitments: user.canViewCommitments,
      canCreateCommitments: user.canCreateCommitments,
      canEditCommitments: user.canEditCommitments,
      canDeleteCommitments: user.canDeleteCommitments,
      canAccessConfig: user.canAccessConfig,
      canManageUsers: user.canManageUsers,
      canViewHomeBids:
        homePermissionsByUserId[user.id]?.canViewHomeBids ??
        homePermissionsFromSettingsByUserId[user.id]?.canViewHomeBids ??
        user.canViewHomeBids ??
        true,
      canViewHomeAtas:
        homePermissionsByUserId[user.id]?.canViewHomeAtas ??
        homePermissionsFromSettingsByUserId[user.id]?.canViewHomeAtas ??
        user.canViewHomeAtas ??
        true,
      canViewHomeProposals:
        homePermissionsByUserId[user.id]?.canViewHomeProposals ??
        homePermissionsFromSettingsByUserId[user.id]?.canViewHomeProposals ??
        user.canViewHomeProposals ??
        true,
      canViewHomeCommitments:
        homePermissionsByUserId[user.id]?.canViewHomeCommitments ??
        homePermissionsFromSettingsByUserId[user.id]?.canViewHomeCommitments ??
        user.canViewHomeCommitments ??
        true,
      canViewHomeExpiredAtas:
        homePermissionsByUserId[user.id]?.canViewHomeExpiredAtas ??
        homePermissionsFromSettingsByUserId[user.id]?.canViewHomeExpiredAtas ??
        user.canViewHomeExpiredAtas ??
        true,
      canViewHomeExpiringSoonAtas:
        homePermissionsByUserId[user.id]?.canViewHomeExpiringSoonAtas ??
        homePermissionsFromSettingsByUserId[user.id]?.canViewHomeExpiringSoonAtas ??
        user.canViewHomeExpiringSoonAtas ??
        true,
      canViewHomePinnedReports:
        homePermissionsByUserId[user.id]?.canViewHomePinnedReports ??
        homePermissionsFromSettingsByUserId[user.id]?.canViewHomePinnedReports ??
        user.canViewHomePinnedReports ??
        true,
    }));

    return NextResponse.json({ users });
  } catch (error) {
    console.error('Erro ao buscar usuários:', error);
    return NextResponse.json(
      { error: 'Erro ao buscar usuários' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const [authUser, permErr] = await requirePermission('canManageUsers');
    if (permErr) return permErr;

    // Checar limite de usuários do plano
    if (authUser.organizationId) {
      const org = await prisma.organization.findUnique({ where: { id: authUser.organizationId }, select: { maxUsers: true } });
      if (org) {
        const count = await prisma.user.count({ where: { organizationId: authUser.organizationId, isActive: true } });
        if (count >= org.maxUsers) {
          return NextResponse.json({ error: `Limite de ${org.maxUsers} usuários atingido. Faça upgrade do plano.` }, { status: 403 });
        }
      }
    }

    const data = createUserSchema.parse(await request.json());

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return NextResponse.json(
        { error: 'Payload inválido' },
        { status: 400 }
      );
    }

    const invalidHomePermissionFields = getInvalidHomePermissionFields(data as Record<string, unknown>);
    if (invalidHomePermissionFields.length > 0) {
      return NextResponse.json(
        {
          error: 'Permissões da tela principal inválidas',
          invalidFields: invalidHomePermissionFields,
        },
        { status: 400 }
      );
    }

    const { password, ...userData } = data;

    // Validar e-mail único
    const existingUser = await prisma.user.findFirst({
      where: { email: data.email },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: 'E-mail já cadastrado' },
        { status: 400 }
      );
    }

    // Hash da senha
    const hashedPassword = await bcrypt.hash(password, 10);

    // Criar usuário
    let user;
    const orgId = authUser.organizationId ?? undefined;
    try {
      user = await prisma.user.create({
        data: {
          ...(userData as any),
          password: hashedPassword,
          organizationId: orgId,
          emailVerifiedAt: new Date(),
          updatedAt: new Date(),
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      });
    } catch (createError) {
      if (!isHomePermissionColumnError(createError)) {
        throw createError;
      }

      const fallbackData = stripHomePermissionFields(userData as Record<string, unknown>);
      user = await prisma.user.create({
        data: {
          ...(fallbackData as any),
          password: hashedPassword,
          organizationId: orgId,
          emailVerifiedAt: new Date(),
          updatedAt: new Date(),
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      });
    }

    await persistHomePermissionsIfPossible(user.id, data as Record<string, unknown>);
    await persistHomePermissionsInSettings(user.id, data as Record<string, unknown>);

    // Log de criação de usuário
    if (authUser?.id) {
      await createAuditLog({
        userId: authUser.id,
        organizationId: authUser.organizationId ?? undefined,
        action: "USER_CREATED",
        entityType: "User",
        entityId: user.id,
        description: `Novo usuário criado: ${user.name} (${user.email})`,
        newValues: user as any,
      });
    }

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Erro ao criar usuário:', error);
    return NextResponse.json(
      { error: 'Erro ao criar usuário' },
      { status: 500 }
    );
  }
}

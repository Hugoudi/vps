export const dynamic = "force-dynamic";

import { prisma } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { requirePermission } from '@/lib/auth';
import { createAuditLog } from '@/lib/audit';
import { upsertSetting } from '@/lib/settings';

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

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [authUser, permErr] = await requirePermission('canManageUsers');
    if (permErr) return permErr;
    const resolvedParams = await params;
    const data = await request.json();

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

    // Buscar dados antigos para auditoria
    const oldUser = await prisma.user.findUnique({
      where: { id: resolvedParams.id },
    });

    const updateData: any = userData;

    // Se uma nova senha foi fornecida, fazer hash
    if (password && password.trim()) {
      updateData.password = await bcrypt.hash(password, 10);
    }

    let user;
    try {
      user = await prisma.user.update({
        where: { id: resolvedParams.id },
        data: updateData,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      });
    } catch (updateError) {
      if (!isHomePermissionColumnError(updateError)) {
        throw updateError;
      }

      const fallbackData = stripHomePermissionFields(updateData as Record<string, unknown>);
      user = await prisma.user.update({
        where: { id: resolvedParams.id },
        data: fallbackData,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      });
    }

    await persistHomePermissionsIfPossible(resolvedParams.id, data as Record<string, unknown>);
    await persistHomePermissionsInSettings(resolvedParams.id, data as Record<string, unknown>);

    // Se o usuário foi desativado, invalidar todas as sessões ativas imediatamente
    if ((data as any).isActive === false) {
      await prisma.session.deleteMany({ where: { userId: resolvedParams.id } });
    }

    // Log de atualização de usuário
    if (authUser?.id) {
      await createAuditLog({
        userId: authUser.id,
        organizationId: authUser.organizationId ?? undefined,
        action: "USER_UPDATED",
        entityType: "User",
        entityId: resolvedParams.id,
        description: `Usuário atualizado: ${user.name}`,
        oldValues: oldUser as any,
        newValues: user as any,
      });
    }

    return NextResponse.json({ user });
  } catch (error) {
    console.error('Erro ao atualizar usuário:', error);
    return NextResponse.json(
      { error: 'Erro ao atualizar usuário' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [authUser, permErr] = await requirePermission('canManageUsers');
    if (permErr) return permErr;
    const resolvedParams = await params;

    // Buscar dados antigos para auditoria
    const oldUser = await prisma.user.findUnique({
      where: { id: resolvedParams.id },
      select: { id: true, name: true, email: true },
    });

    // Invalidar todas as sessões ativas antes de deletar o usuário
    await prisma.session.deleteMany({ where: { userId: resolvedParams.id } });
    // Limpar registros dependentes que não têm onDelete: Cascade
    await prisma.auditLog.deleteMany({ where: { userId: resolvedParams.id } });
    await prisma.aiUsageLog.deleteMany({ where: { userId: resolvedParams.id } });

    await prisma.user.delete({
      where: { id: resolvedParams.id },
    });

    // Log de exclusão de usuário
    if (authUser?.id && oldUser) {
      await createAuditLog({
        userId: authUser.id,
        organizationId: authUser.organizationId ?? undefined,
        action: "USER_DELETED",
        entityType: "User",
        entityId: resolvedParams.id,
        description: `Usuário excluído: ${oldUser.name} (${oldUser.email})`,
        oldValues: oldUser as any,
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Erro ao excluir usuário:', error);
    return NextResponse.json(
      { error: 'Erro ao excluir usuário' },
      { status: 500 }
    );
  }
}

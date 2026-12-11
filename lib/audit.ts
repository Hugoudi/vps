import { prisma } from "./db";
import { logger } from "./logger";

export interface LogParams {
  userId?: string;
  organizationId?: string;
  action: string;
  entityType: string;
  entityId: string;
  description?: string;
  oldValues?: any;
  newValues?: any;
  ipAddress?: string;
  userAgent?: string;
}

export async function createAuditLog(params: LogParams) {
  try {
    await prisma.auditLog.create({
      data: {
        userId: params.userId,
        organizationId: params.organizationId,
        action: params.action as any,
        entityType: params.entityType,
        entityId: params.entityId,
        description: params.description,
        oldValues: params.oldValues,
        newValues: params.newValues,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      },
    });
  } catch (error) {
    logger.error({ err: error }, "[audit] Erro ao criar audit log");
    // Não lançar erro para não quebrar a operação principal
  }
}

export async function getAuditLogs(options?: {
  userId?: string;
  entityType?: string;
  action?: string;
  limit?: number;
  skip?: number;
}) {
  try {
    const logs = await prisma.auditLog.findMany({
      where: {
        ...(options?.userId && { userId: options.userId }),
        ...(options?.entityType && { entityType: options.entityType }),
        ...(options?.action && { action: options.action as any }),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: options?.limit || 100,
      skip: options?.skip || 0,
    });

    return logs;
  } catch (error) {
    logger.error({ err: error }, "[audit] Erro ao buscar audit logs");
    return [];
  }
}

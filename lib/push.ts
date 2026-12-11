/**
 * lib/push.ts
 *
 * Web Push (VAPID) para o Licite Agora Monitor.
 *
 * - Assinaturas ficam na tabela PushSubscription (uma por dispositivo/navegador).
 * - sendPushToOrg() dispara para todos os usuários ativos da organização.
 * - Endpoints mortos (410/404) são removidos automaticamente.
 *
 * Env necessário:
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY  (também vai pro client no subscribe)
 *   VAPID_PRIVATE_KEY
 *   VAPID_SUBJECT                 (mailto: ou https:)
 */

import webpush from "web-push";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";

export interface PushPayload {
  title: string;
  body: string;
  url?: string;      // destino ao clicar (padrão: /monitor)
  tag?: string;      // substitui notificação anterior com a mesma tag
  icon?: string;
}

let vapidReady = false;

function ensureVapid(): boolean {
  if (vapidReady) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) {
    logger.warn("[push] VAPID keys ausentes — push desabilitado");
    return false;
  }
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:contato@liciteagora.com.br",
    pub,
    priv,
  );
  vapidReady = true;
  return true;
}

async function deliver(
  sub: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
): Promise<void> {
  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      JSON.stringify(payload),
      { TTL: 300 }, // mensagens de pregão são urgentes mas perecíveis
    );
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 410) {
      // Inscrição expirada/revogada — remove para não ficar tentando de novo
      await prisma.pushSubscription
        .delete({ where: { id: sub.id } })
        .catch(() => {});
      logger.info({ endpoint: sub.endpoint.slice(0, 60) }, "[push] inscrição removida (expirada)");
    } else {
      logger.warn({ err: (err as Error)?.message }, "[push] falha ao enviar");
    }
  }
}

/**
 * Envia push para uma lista de usuários (todos os dispositivos inscritos).
 */
export async function sendPushToUsers(
  userIds: string[],
  payload: PushPayload,
): Promise<number> {
  if (!ensureVapid() || userIds.length === 0) return 0;

  const subs = await prisma.pushSubscription.findMany({
    where: { userId: { in: userIds } },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
    take: userIds.length * 10,
  });

  await Promise.all(subs.map((s) => deliver(s, payload)));
  return subs.length;
}

/**
 * Envia push para todos os usuários ativos de uma organização.
 */
export async function sendPushToOrg(
  organizationId: string,
  payload: PushPayload,
): Promise<number> {
  const users = await prisma.user.findMany({
    where: { organizationId, isActive: true },
    select: { id: true },
    take: 50,
  });
  return sendPushToUsers(users.map((u) => u.id), payload);
}

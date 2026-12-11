/**
 * Invalidação de cache de status por organização (server-side).
 *
 * Vive fora de lib/session-cache.ts de propósito: aquele módulo é importado
 * pelo middleware (edge runtime), que não pode carregar o Prisma. Aqui o
 * import é estático e o módulo só é usado em rotas Node.
 */
import { prisma } from "@/lib/db";
import { invalidateSessionCache } from "@/lib/session-cache";

/**
 * Invalida o cache de TODAS as sessões de uma organização.
 *
 * Obrigatório ao ativar uma org após pagamento: sem isso o cliente que acabou
 * de pagar seguia com o status "suspensa" cacheado por até 300s (TTL) e
 * continuava sendo redirecionado para /config/plan — atrito no pior momento
 * possível. Também usado ao cancelar, para o corte valer na hora.
 */
export async function invalidateOrgSessionCache(organizationId: string): Promise<void> {
  try {
    const sessions = await prisma.session.findMany({
      where: { organizationId },
      select: { token: true },
    });
    await Promise.all(sessions.map((s) => invalidateSessionCache(s.token)));
  } catch {
    // best-effort: no pior caso o status propaga no fim do TTL
  }
}

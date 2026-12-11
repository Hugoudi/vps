import { prisma } from "./db";
import { getOrganizationId } from "./auth";

/**
 * Upsert de AppSettings com suporte a organizationId nulo.
 * Prisma não suporta upsert em índices compostos com campos nullable via where compound key.
 */
export async function upsertSetting(key: string, value: string, orgId: string | null): Promise<void> {
  const existing = await prisma.appSettings.findFirst({ where: { key, organizationId: orgId } });
  if (existing) {
    await prisma.appSettings.update({ where: { id: existing.id }, data: { value } });
  } else {
    await prisma.appSettings.create({ data: { key, value, organizationId: orgId } });
  }
}

export async function getOpenAIKey(): Promise<string | null> {
  // Tenta buscar do banco filtrado pela organização atual; fallback global; fallback env.
  try {
    const orgId = await getOrganizationId();

    // 1. Chave da organização
    if (orgId) {
      const setting = await prisma.appSettings.findUnique({
        where: { key_organizationId: { key: "OPENAI_API_KEY", organizationId: orgId } },
      });
      if (setting?.value) return setting.value;
    }

    // 2. Chave global (organizationId nulo) — usada em instalações single-tenant
    const globalSetting = await prisma.appSettings.findFirst({
      where: { key: "OPENAI_API_KEY", organizationId: null },
    });
    if (globalSetting?.value) return globalSetting.value;
  } catch (err) {
    console.error("[getOpenAIKey] Erro ao buscar chave no banco:", err);
  }

  // 3. Env var — desenvolvimento local
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;

  return null;
}

export function clearApiKeyCache() {
  // Mantido por compatibilidade — sem cache agora, não faz nada.
}

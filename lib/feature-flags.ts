/**
 * Feature Flags da Plataforma — helper server-side
 *
 * Uso em API routes / Server Components:
 *   import { getFeatureFlags, isEnabled } from "@/lib/feature-flags";
 *
 *   const flags = await getFeatureFlags();
 *   if (!flags.whatsappEnabled) return NextResponse.json({ error: "Feature disabled" }, { status: 503 });
 *
 *   // ou direto:
 *   if (!(await isEnabled("whatsappEnabled"))) return NextResponse.json({ error: "Feature disabled" }, { status: 503 });
 */

import { prisma } from "@/lib/db";

export type FeatureFlag =
  | "trialBlockEnabled"
  | "whatsappEnabled"
  | "maisPortaisEnabled"
  | "ocrAvancadoEnabled"
  | "pwaEnabled"
  | "whiteLabelEnabled"
  | "publicApiEnabled"
  | "ecnpjEnabled";

export interface FeatureFlags {
  id: number;
  trialBlockEnabled:  boolean;
  whatsappEnabled:    boolean;
  maisPortaisEnabled: boolean;
  ocrAvancadoEnabled: boolean;
  pwaEnabled:         boolean;
  whiteLabelEnabled:  boolean;
  publicApiEnabled:   boolean;
  ecnpjEnabled:       boolean;
  createdAt: Date;
  updatedAt: Date;
}

const DEFAULTS: Omit<FeatureFlags, "id" | "createdAt" | "updatedAt"> = {
  trialBlockEnabled:  false,
  whatsappEnabled:    false,
  maisPortaisEnabled: false,
  ocrAvancadoEnabled: false,
  pwaEnabled:         false,
  whiteLabelEnabled:  false,
  publicApiEnabled:   false,
  ecnpjEnabled:       false,
};

/**
 * Retorna os feature flags atuais do banco.
 * Cria o singleton (id=1) com todos os defaults se ainda não existir.
 */
export async function getFeatureFlags(): Promise<FeatureFlags> {
  return prisma.platformFeatureFlags.upsert({
    where:  { id: 1 },
    create: { id: 1, ...DEFAULTS },
    update: {},
  }) as Promise<FeatureFlags>;
}

/**
 * Verifica se uma feature específica está habilitada.
 * Atalho para evitar carregar todos os flags quando só precisa de um.
 */
export async function isEnabled(flag: FeatureFlag): Promise<boolean> {
  const flags = await getFeatureFlags();
  return flags[flag] ?? false;
}

/**
 * Retorna uma resposta de feature desabilitada para uso em API routes.
 * @example
 * import { assertEnabled } from "@/lib/feature-flags";
 * const err = await assertEnabled("whatsappEnabled", "WhatsApp");
 * if (err) return err;
 */
export async function assertEnabled(
  flag: FeatureFlag,
  featureName: string
): Promise<Response | null> {
  const enabled = await isEnabled(flag);
  if (!enabled) {
    const { NextResponse } = await import("next/server");
    return NextResponse.json(
      {
        error: `${featureName} está desabilitado.`,
        hint: `Habilite a feature flag "${flag}" em /admin/feature-flags.`,
      },
      { status: 503 }
    );
  }
  return null;
}

/**
 * Backfill de prospeccaoTier/prospeccaoScore no PncpContratoCache (Neon prod).
 *
 * Uso:
 *   npx tsx scripts/marcar-tiers.ts                  # só ontem (Brasil)
 *   npx tsx scripts/marcar-tiers.ts 2026-09-30       # uma data
 *   npx tsx scripts/marcar-tiers.ts 2026-09-24 2026-09-30   # intervalo (inclusivo)
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { marcarProspeccaoTiers } from "@/lib/pncp-sync-contratos";
import { prisma } from "@/lib/db";

const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
const ini = process.argv[2] ?? ontem;
const fim = process.argv[3] ?? ini;

(async () => {
  for (let d = new Date(ini); d <= new Date(fim); d.setDate(d.getDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    const t = await marcarProspeccaoTiers(iso);
    console.log(iso, "→", JSON.stringify(t));
  }
  await prisma.$disconnect();
})();

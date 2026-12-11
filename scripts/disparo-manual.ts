/**
 * Disparo manual de prospecção — mesma função do cron, com args.
 * Uso: npx tsx scripts/disparo-manual.ts <data> <limite> [tipos...]
 * Ex.: npx tsx scripts/disparo-manual.ts 2026-09-29 50
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";

const [data, limiteStr, ...tipos] = process.argv.slice(2);
const limite = parseInt(limiteStr ?? "50", 10);

async function main() {
  const result = await runProspeccaoEnvio({
    data: data ?? undefined,
    limite,
    valorMinimo: 5000,
    campanha: `homologacao_manual_${tipos.length ? tipos.join("-") : "todos"}`,
    tipos: tipos.length ? tipos.join(",") : undefined,
    tiposPrioritarios: [
      "Ata de Registro de Preços",
      "Contrato (termo inicial)",
      "Carta Contrato",
      "Termo de Adesão",
    ],
  });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });

/**
 * Envio de teste — manda 1 email real de prospecção para o SEU email.
 *
 * O email é o do lead que estaria no topo da fila do recorte (tipo/tier/
 * data), com token e link /convite reais — mas vai para testeTo e o lead
 * NÃO é marcado como enviado nem entra na cadência.
 *
 * Uso:
 *   npx tsx pipeline/enviar-teste.ts <seu@email> [data] [tipos] [tiers]
 *   npx tsx pipeline/enviar-teste.ts hugo@gmail.com 2026-09-30 empenhos B
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { prisma } from "@/lib/db";
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";

const [to, data, tipos, tiers] = process.argv.slice(2);

(async () => {
  if (!to || !to.includes("@")) {
    console.error("Uso: npx tsx pipeline/enviar-teste.ts <seu@email> [data] [tipos] [tiers]");
    process.exit(1);
  }
  const r = await runProspeccaoEnvio({
    data: data || undefined,
    limite: 1,
    teste: true,
    testeTo: to,
    tipos: tipos || undefined,
    tiers: tiers || undefined,
    campanha: "teste_painel",
  });
  console.log(JSON.stringify(r, null, 2));
  await prisma.$disconnect();
})().catch((e) => { console.error(e); process.exit(1); });

import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { prisma } from "@/lib/db";
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
(async () => {
  const data = process.argv[2] ?? "2026-09-30";
  const limite = parseInt(process.argv[3] ?? "57", 10);
  const r = await runProspeccaoEnvio({
    data, limite,
    tipos: "empenhos,atas,contratos",
    campanha: `pipeline_local_${data.replace(/-/g, "").slice(4)}`,
  });
  const d: any = r.detalhes ?? {};
  console.log(`enviados: ${r.enviados} · falhas: ${r.falhas} · optout: ${r.skippedOptOut} · dup: ${r.skippedDuplicados} · inválidos: ${r.skippedInvalido}`);
  for (const f of (d.falhas ?? []).slice(0, 10)) console.log("FALHA:", f.to, "—", f.erro ?? "?");
  await prisma.$disconnect();
})().catch(e => { console.error(e); process.exit(1); });

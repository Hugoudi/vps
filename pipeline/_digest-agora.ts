/**
 * Digest manual — wrapper de runDigestScan (lib/pncp-digest-scan.ts).
 *
 * Uso: npx tsx pipeline/_digest-agora.ts [UF UF...]   — padrão: UFs das keywords
 *      npx tsx pipeline/_digest-agora.ts --todas-ufs  — varre as 27 UFs
 *      npx tsx pipeline/_digest-agora.ts --dry        — só conta, não persiste/envia
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { runDigestScan } from "@/lib/pncp-digest-scan";
import { prisma } from "@/lib/db";

const args = process.argv.slice(2);
const ufs = args.filter((a) => /^[A-Z]{2}$/i.test(a));
const TODAS_UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];

(async () => {
  const res = await runDigestScan({
    ufs: ufs.length ? ufs.map((u) => u.toUpperCase()) : args.includes("--todas-ufs") ? TODAS_UFS : undefined,
    dryRun: args.includes("--dry"),
    log: (m) => console.log(m),
  });
  console.log(`\n═══ UFs ${res.ufsBuscadas.length} (falhas: ${res.ufsFalhas.join(",") || "0"}) · ${res.contratacoes} contratações · ${res.matches} matches · ${res.futuras} futuras`);
  console.log(`novas: ${res.inseridas} · digests enviados: ${res.digestsEnviados}`);
  if (res.erros.length) console.log("erros:", res.erros.slice(0, 5));
  await prisma.$disconnect();
  process.exit(0);
})().catch((e) => { console.error("FATAL:", e); process.exit(1); });

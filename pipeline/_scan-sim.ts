import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { prisma } from "@/lib/db";
import { fetchPncpOpenProposals, buildNotifications } from "@/lib/pncp";

(async () => {
  // 1. Carrega keywords IGUAL ao route.ts (filtro TRIAL/ACTIVE)
  const allKeywords = await prisma.pncpKeyword.findMany({
    where: { isActive: true, organization: { status: { in: ["TRIAL", "ACTIVE"] } } },
    select: { organizationId: true, keyword: true, uf: true, cidade: true },
  });
  console.log(`keywords ativas carregadas: ${allKeywords.length}`);
  for (const k of allKeywords) {
    if (k.organizationId === "cmtkdirs30000jo04dcx3hc41")
      console.log(`  BRONELLE → keyword="${k.keyword}" uf=${k.uf} cidade=${k.cidade}`);
  }

  const orgKeywords = new Map<string, Array<{ keyword: string; uf: string | null; cidade: string | null }>>();
  for (const kw of allKeywords) {
    const l = orgKeywords.get(kw.organizationId) ?? [];
    l.push({ keyword: kw.keyword, uf: kw.uf, cidade: kw.cidade });
    orgKeywords.set(kw.organizationId, l);
  }
  console.log(`orgs com keyword: ${orgKeywords.size} · BRONELLE presente: ${orgKeywords.has("cmtkdirs30000jo04dcx3hc41")}`);

  // 2. Fetch RO igual ao route (abertas)
  const contratacoes = await fetchPncpOpenProposals(999, "RO");
  console.log(`contratações RO: ${contratacoes.length}`);

  // 3. Match pra TODAS as orgs
  const notifs = await buildNotifications(contratacoes, orgKeywords, { fetchFiles: false });
  const porOrg = new Map<string, number>();
  for (const n of notifs) porOrg.set(n.organizationId, (porOrg.get(n.organizationId) ?? 0) + 1);
  for (const [org, n] of porOrg) console.log(`  org ${org.slice(0, 12)}… → ${n} matches`);
  const br = notifs.filter((n) => n.organizationId === "cmtkdirs30000jo04dcx3hc41");
  console.log(`\nBRONELLE matches em RO: ${br.length}`);
  await prisma.$disconnect();
  process.exit(0);
})().catch((e) => { console.error("FATAL:", e); process.exit(1); });

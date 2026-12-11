import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { fetchPncpOpenProposals, fetchPncpDelta, buildNotifications } from "@/lib/pncp";

(async () => {
  console.log("buscando propostas abertas em RO...");
  const abertas = await fetchPncpOpenProposals(999, "RO").catch((e) => {
    console.log("ERRO fetchPncpOpenProposals:", e.message); return [];
  });
  console.log(`abertas RO: ${abertas.length}`);

  const jaru = abertas.filter((c) =>
    /jaru/i.test(c.unidadeOrgao?.municipioNome ?? "") ||
    /jaru/i.test(c.orgaoEntidade?.razaoSocial ?? "")
  );
  console.log(`Jaru nas abertas: ${jaru.length}`);
  for (const c of jaru.slice(0, 8)) {
    console.log(`  - ${c.unidadeOrgao?.municipioNome} | ${(c.objetoCompra ?? "").slice(0, 80)} | pub ${c.dataPublicacaoPncp}`);
  }

  // delta de ontem/hoje também (o cron soma os dois)
  const d = new Date(); d.setDate(d.getDate() - 1);
  const delta = await fetchPncpDelta(d, new Date(), 3, undefined, "RO").catch((e) => {
    console.log("ERRO delta:", e.message); return [];
  });
  const jaruDelta = delta.filter((c) =>
    /jaru/i.test(c.unidadeOrgao?.municipioNome ?? "") ||
    /jaru/i.test(c.orgaoEntidade?.razaoSocial ?? "")
  );
  console.log(`delta RO: ${delta.length} · Jaru: ${jaruDelta.length}`);

  // simula o match da org BRONELLE (keyword vazia, RO, Jaru)
  const all = [...abertas, ...delta];
  const orgKw = new Map([["cmtkdirs30000jo04dcx3hc41", [{ keyword: "", uf: "RO", cidade: "Jaru" }]]]);
  const notifs = await buildNotifications(all, orgKw, { fetchFiles: false });
  console.log(`\nMATCHES pra org BRONELLE: ${notifs.length}`);
  for (const n of notifs.slice(0, 10)) {
    console.log(`  ✓ ${n.cidade} | ${(n.contratacao.objetoCompra ?? "").slice(0, 80)}`);
  }
  process.exit(0);
})().catch((e) => { console.error("FATAL:", e.message); process.exit(1); });

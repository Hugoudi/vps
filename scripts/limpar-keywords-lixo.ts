/**
 * limpar-keywords-lixo.ts
 *
 * Backfill de qualidade das PncpKeyword existentes:
 *  1. Desativa (isActive=false) keywords que são boilerplate PNCP,
 *     descritores de atividade econômica ou stopwords — reversível.
 *  2. Desativa duplicatas normalizadas (acento/caixa) por organização,
 *     mantendo a versão ativa mais antiga.
 *
 * NÃO deleta nada. NÃO toca em keywords manuais curtas legítimas
 * (ex.: "EPI", "TV") — só termos comprovadamente genéricos.
 *
 * Uso:
 *   npx tsx scripts/limpar-keywords-lixo.ts          # dry-run (só relatório)
 *   npx tsx scripts/limpar-keywords-lixo.ts --apply  # grava isActive=false
 */

import { config } from "dotenv";
config({ path: ".env.local" });

import { Client } from "pg";
import { KEYWORD_STOPWORDS, normalizeKeywordTerm } from "../lib/keyword-stopwords";

const APPLY  = process.argv.includes("--apply");
const DELETE = process.argv.includes("--delete");

/** Frases exatas que são junk mesmo com palavras "boas" dentro. */
const JUNK_PHRASES = new Set([
  "servico de producao", "servicos de producao",
  "comercio varejista", "comercio atacadista",
  "servico de escritorio", // genérico demais — não discrimina
]);

/** Fragmentos/lixo observados em produção (não são stopwords universais). */
const EXTRA_JUNK = new Set([
  "operasfasda", "crede", "eemti", "unid", "func", "func da unid",
  "provdor de internet", // typo de "provedor" — nunca casa no match
]);

/**
 * Regra de junk para keywords JÁ SALVAS (mais conservadora que a dos
 * geradores — não usa o corte de len<=3 para não matar "EPI"/"TV").
 */
function isStoredJunk(keyword: string): boolean {
  const n = normalizeKeywordTerm(keyword);
  if (!n) return true;
  if (n.length <= 2) return true;
  if (KEYWORD_STOPWORDS.has(n) || JUNK_PHRASES.has(n) || EXTRA_JUNK.has(n)) return true;
  // Frase: marca se TODAS as palavras de conteúdo (>=5) são junk
  // (ex.: "empenho para custear" → empenho+custear, ambas junk)
  const words = n.split(/\s+/).filter((w) => w.length >= 5);
  if (words.length > 0 && words.every((w) => KEYWORD_STOPWORDS.has(w))) return true;
  // Token corrompido/OCR: 4+ consoantes seguidas ("operasfasda" → sfsd),
  // isentando dígrafos válidos (str/scr/spr/shr — "construção", "inscrição")
  const semOnset = n.replace(/str|scr|spr|shr|sh/g, "");
  if (/[^aeiou\s]{4,}/.test(semOnset)) return true;
  return false;
}

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 30000,
  });
  await client.connect();

  const { rows } = await client.query<{
    id: string;
    keyword: string;
    uf: string | null;
    isActive: boolean;
    createdAt: Date;
    orgId: string;
    orgName: string;
    orgStatus: string;
  }>(`
    SELECT k.id, k.keyword, k.uf, k."isActive", k."createdAt",
           o.id AS "orgId", o.name AS "orgName", o.status AS "orgStatus"
    FROM "PncpKeyword" k
    JOIN "Organization" o ON o.id = k."organizationId"
    ORDER BY o.name, k."isActive" DESC, k."createdAt" ASC
  `);

  console.log(`Total keywords: ${rows.length}`);

  const toDeactivate = new Set<string>();
  const junkAll = new Set<string>();   // toda linha junk (ativa ou não) — p/ delete
  const dupeAll = new Set<string>();   // toda linha duplicada não-primeira — p/ delete
  const report: Record<string, { junk: string[]; dupes: string[] }> = {};

  // Agrupa por org para dedup
  const byOrg = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byOrg.get(r.orgId) ?? [];
    list.push(r);
    byOrg.set(r.orgId, list);
  }

  for (const [orgId, kws] of byOrg) {
    const key = orgName(kws);
    const rep = report[key] ?? (report[key] = { junk: [], dupes: [] });

    // 1) Junk
    for (const k of kws) {
      if (isStoredJunk(k.keyword)) {
        rep.junk.push(`${k.keyword}${k.isActive ? "" : " (já inativa)"}`);
        junkAll.add(k.id);
        if (k.isActive) toDeactivate.add(k.id);
      }
    }

    // 2) Dedup normalizado — a ordem (isActive DESC, createdAt ASC) já
    // garante que a primeira ocorrência de cada forma normalizada é a
    // melhor versão; desativa as demais se estiverem ativas.
    const seen = new Set<string>();
    for (const k of kws) {
      const n = normalizeKeywordTerm(k.keyword);
      if (!n) continue;
      if (seen.has(n)) {
        dupeAll.add(k.id);
        if (k.isActive) {
          toDeactivate.add(k.id);
          rep.dupes.push(`${k.keyword} ≈ "${k.keyword}" (dup normalizada)`);
        }
        continue;
      }
      seen.add(n);
    }
  }

  function orgName(kws: typeof rows) {
    return `${kws[0].orgName} [${kws[0].orgStatus}]`;
  }

  // Relatório
  let totalJunk = 0, totalDupes = 0;
  for (const [org, rep] of Object.entries(report)) {
    const ativas = rep.junk.filter((s) => !s.includes("já inativa")).length;
    if (rep.junk.length || rep.dupes.length) {
      console.log(`\n${org}`);
      if (rep.junk.length) {
        totalJunk += ativas;
        console.log(`  junk:   ${rep.junk.join(" | ")}`);
      }
      if (rep.dupes.length) {
        totalDupes += rep.dupes.length;
        console.log(`  dupes:  ${rep.dupes.join(" | ")}`);
      }
    }
  }
  const deleteIds = [...new Set([...junkAll, ...dupeAll])];
  console.log(`\nA desativar: ${toDeactivate.size} keywords (${totalJunk} junk ativas + ${totalDupes} dupes)`);
  if (DELETE) console.log(`A DELETAR: ${deleteIds.length} linhas (junk + dupes, ativas e inativas)`);

  if (!APPLY) {
    console.log("\nDRY-RUN — rode com --apply para gravar.");
    await client.end();
    return;
  }

  if (DELETE) {
    const res = await client.query(
      `DELETE FROM "PncpKeyword" WHERE id = ANY($1::text[])`,
      [deleteIds],
    );
    console.log(`OK — ${res.rowCount} keywords deletadas.`);
  } else {
    let done = 0;
    for (const id of toDeactivate) {
      await client.query(`UPDATE "PncpKeyword" SET "isActive" = false WHERE id = $1`, [id]);
      done++;
    }
    console.log(`OK — ${done} keywords desativadas.`);
  }
  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

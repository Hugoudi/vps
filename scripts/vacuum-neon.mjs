/**
 * Vacuum inteligente do Neon — remove dados sem necessidade e devolve
 * espaço ao storage. Roda em qualquer rede (transporte WS/443).
 *
 *   node scripts/vacuum-neon.mjs            # dry-run: só mede
 *   node scripts/vacuum-neon.mjs --apply    # deleta (VACUUM ANALYZE no fim)
 *   node scripts/vacuum-neon.mjs --apply --full
 *                                           # + VACUUM FULL (reclama disco
 *                                           # de verdade; trava a tabela
 *                                           # por segundos — rodar off-peak)
 *
 * Regras (conservadoras — nunca toca supressão/dedup):
 *   R1 PncpNotification de disputa encerrada há +14d (invisível no radar)
 *   R2 PncpContratoCache enviado +90d cujo CNPJ já está na OutreachSequence
 *      (90d = trilha de auditoria do "o que foi enviado"; dedup continua
 *      garantido pela cadência — CNPJ sem cadência NÃO é apagado, pois a
 *      linha enviada é a única âncora de dedup)
 *   R3 PncpContratoCache sem nenhum email +45d (lead morto de enriquecimento)
 *   R4 PncpContractDetail +90d (cache de detalhe — re-hidratável do PNCP)
 *   R5 PcaMatch +90d
 *   R6 FunnelEvent de scanner +30d (lixo de bot, não afeta métrica humana)
 */
import "./_env-transport.mjs";
import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";

const APPLY = process.argv.includes("--apply");
const FULL  = process.argv.includes("--full");
const BATCH = 5000;

const prisma = new PrismaClient({
  adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }),
});

async function count(sql) {
  const [{ c }] = await prisma.$queryRawUnsafe(`SELECT count(*)::int c ${sql}`);
  return c;
}

async function del(sql, label) {
  let total = 0;
  for (;;) {
    const n = await prisma.$executeRawUnsafe(sql);
    total += n;
    if (n < BATCH) break;
  }
  console.log(`   ${APPLY ? "🗑 " : "→"} ${label}: ${total}${APPLY ? " removidas" : " removíveis"}`);
  return total;
}

async function vacuum(tabela, full) {
  const cmd = full ? `VACUUM FULL ANALYZE "${tabela}"` : `VACUUM ANALYZE "${tabela}"`;
  console.log(`   ⏳ ${cmd} ...`);
  await prisma.$executeRawUnsafe(cmd);
  console.log(`   ✓ ${tabela}`);
}

async function main() {
  const [{ sz }] = await prisma.$queryRawUnsafe(
    `SELECT pg_size_pretty(pg_database_size(current_database()))::text sz`
  );
  console.log(`═══ VACUUM NEON — ${APPLY ? "APLICANDO" : "DRY-RUN"} ${FULL ? "+ FULL" : ""} ═══`);
  console.log(`DB antes: ${sz}\n`);

  // ── R1: notificações de disputa encerrada ────────────────────────────────
  await del(
    `DELETE FROM "PncpNotification" WHERE ctid IN (
       SELECT ctid FROM "PncpNotification"
       WHERE "dataEncerramentoProposta" < now() - interval '14 days'
       LIMIT ${BATCH})`,
    `R1 notif. encerrada +14d (${await count(`FROM "PncpNotification" WHERE "dataEncerramentoProposta" < now()-interval '14 days'`)} elegíveis)`
  );

  // ── R2: cache enviado cujo CNPJ está na cadência (retenção 90d = auditoria)
  await del(
    `DELETE FROM "PncpContratoCache" WHERE ctid IN (
       SELECT cc.ctid FROM "PncpContratoCache" cc
       WHERE cc."emailProspeccaoEnviadoEm" IS NOT NULL
         AND cc."createdAt" < now() - interval '90 days'
         AND EXISTS (
           SELECT 1 FROM "OutreachSequence" os
           WHERE regexp_replace(os."cnpjFornecedor",'\\D','','g')
               = regexp_replace(cc."cnpjFornecedor",'\\D','','g'))
       LIMIT ${BATCH})`,
    `R2 cache enviado +90d, CNPJ na cadência (${await count(`FROM "PncpContratoCache" cc WHERE "emailProspeccaoEnviadoEm" IS NOT NULL AND "createdAt" < now()-interval '90 days' AND EXISTS (SELECT 1 FROM "OutreachSequence" os WHERE regexp_replace(os."cnpjFornecedor",'\\D','','g')=regexp_replace(cc."cnpjFornecedor",'\\D','','g'))`)} elegíveis)`
  );

  // ── R3: cache sem email velho (lead morto de enriquecimento) ─────────────
  await del(
    `DELETE FROM "PncpContratoCache" WHERE ctid IN (
       SELECT ctid FROM "PncpContratoCache"
       WHERE "emailFornecedor" IS NULL AND "pdfEmailExtraido" IS NULL
         AND "createdAt" < now() - interval '45 days'
       LIMIT ${BATCH})`,
    `R3 cache sem email +45d (${await count(`FROM "PncpContratoCache" WHERE "emailFornecedor" IS NULL AND "pdfEmailExtraido" IS NULL AND "createdAt" < now()-interval '45 days'`)} elegíveis)`
  );

  // ── R4: detalhe de contrato velho ────────────────────────────────────────
  await del(
    `DELETE FROM "PncpContractDetail" WHERE ctid IN (
       SELECT ctid FROM "PncpContractDetail"
       WHERE "createdAt" < now() - interval '90 days'
       LIMIT ${BATCH})`,
    `R4 ContractDetail +90d (${await count(`FROM "PncpContractDetail" WHERE "createdAt" < now()-interval '90 days'`)} elegíveis)`
  );

  // ── R5: PcaMatch velho ───────────────────────────────────────────────────
  await del(
    `DELETE FROM "PcaMatch" WHERE ctid IN (
       SELECT ctid FROM "PcaMatch"
       WHERE "createdAt" < now() - interval '90 days'
       LIMIT ${BATCH})`,
    `R5 PcaMatch +90d (${await count(`FROM "PcaMatch" WHERE "createdAt" < now()-interval '90 days'`)} elegíveis)`
  );

  // ── R6: eventos de scanner (lixo de bot) ─────────────────────────────────
  await del(
    `DELETE FROM "FunnelEvent" WHERE ctid IN (
       SELECT ctid FROM "FunnelEvent"
       WHERE data->>'visitorKind' = 'scanner'
         AND "createdAt" < now() - interval '30 days'
       LIMIT ${BATCH})`,
    `R6 FunnelEvent scanner +30d (${await count(`FROM "FunnelEvent" WHERE data->>'visitorKind'='scanner' AND "createdAt" < now()-interval '30 days'`)} elegíveis)`
  );

  if (APPLY) {
    console.log(`\n── VACUUM ${FULL ? "FULL " : ""}+ ANALYZE ──`);
    for (const t of ["PncpContratoCache","PncpNotification","PcaMatch","PncpContractDetail","FunnelEvent"]) {
      await vacuum(t, FULL);
    }
  }

  const [{ sz: depois }] = await prisma.$queryRawUnsafe(
    `SELECT pg_size_pretty(pg_database_size(current_database()))::text sz`
  );
  console.log(`\n═══ DB depois: ${depois} (antes: ${sz}) ═══`);
  if (!APPLY) console.log(`dry-run — rode com --apply para executar`);
  await prisma.$disconnect();
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });

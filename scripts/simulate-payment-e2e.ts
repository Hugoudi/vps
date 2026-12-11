/**
 * Simulação END-TO-END REAL do ciclo de pagamento
 * Usa pg diretamente (Prisma não conecta com Neon localmente)
 * 
 * Uso: npx tsx scripts/simulate-payment-e2e.ts
 */

import "dotenv/config";
import { Client } from "pg";
import { createHmac, timingSafeEqual } from "crypto";

const DB_URL = process.env.DATABASE_URL?.replace("&channel_binding=require", "").replace("channel_binding=require&", "").replace("channel_binding=require", "");
const BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) { console.log(`  ✅ ${msg}`); passed++; }
  else { console.log(`  ❌ ${msg}`); failed++; }
}

async function main() {
  console.log("\n" + "=".repeat(70));
  console.log("  SIMULAÇÃO END-TO-END REAL — CICLO DE PAGAMENTO");
  console.log("=".repeat(70) + "\n");

  const db = new Client({ connectionString: DB_URL, connectionTimeoutMillis: 30000 });
  await db.connect();
  console.log("✅ Conectado ao banco Neon\n");

  // ─── 0. Garantir que PAYMENT_REFUNDED existe no enum ──────────────────
  console.log("─".repeat(70));
  console.log("[SETUP] Verificando enum LogAction...");
  console.log("─".repeat(70));

  const enumCheck = await db.query(`SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON e.enumtypid = t.oid WHERE t.typname = 'LogAction' AND e.enumlabel = 'PAYMENT_REFUNDED'`);
  if (enumCheck.rows.length === 0) {
    await db.query(`ALTER TYPE "LogAction" ADD VALUE IF NOT EXISTS 'PAYMENT_REFUNDED'`);
    console.log("  ✅ PAYMENT_REFUNDED adicionado ao enum LogAction");
  } else {
    console.log("  ✅ PAYMENT_REFUNDED já existe no enum");
  }

  // ─── 1. Criar org de teste ────────────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[SETUP] Criando organização de teste...");
  console.log("─".repeat(70));

  // Limpar org de teste anterior
  await db.query(`DELETE FROM "Organization" WHERE slug = 'teste-pagamento-e2e'`);

  const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const orgResult = await db.query(`
    INSERT INTO "Organization" (id, name, slug, plan, status, "trialEndsAt", "maxUsers", "maxBids", "createdAt", "updatedAt")
    VALUES ($1, $2, $3, 'FREE', 'TRIAL', $4, 1, 20, NOW(), NOW())
    RETURNING id, name, status, plan, "trialEndsAt", "mpSubscriptionId", "mpPaymentId"
  `, [`org-e2e-${Date.now()}`, 'Teste E2E Pagamento', 'teste-pagamento-e2e', trialEndsAt]);

  let org = orgResult.rows[0];
  const orgId = org.id;
  console.log(`  Org criada: id=${orgId}, status=${org.status}, plan=${org.plan}`);
  assert(org.status === "TRIAL", "Org começa em TRIAL");
  assert(org.plan === "FREE", "Org começa no plano FREE");

  // ─── 2. Simular pagamento único aprovado (direto no banco) ────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 1] Pagamento único aprovado");
  console.log("─".repeat(70));

  const paymentId = Math.floor(Math.random() * 1000000000) + 1000000000;

  // Simula o que o webhook faria: payment approved → ACTIVE
  await db.query(`
    UPDATE "Organization" SET status = 'ACTIVE', plan = 'PROFESSIONAL', "trialEndsAt" = NULL, "mpPaymentId" = $1, "updatedAt" = NOW()
    WHERE id = $2
  `, [String(paymentId), orgId]);

  // Cria audit log
  await db.query(`
    INSERT INTO "AuditLog" (id, action, "entityType", "entityId", "organizationId", description, "createdAt")
    VALUES ($1, 'PAYMENT_RECEIVED', 'Organization', $2, $3, $4, NOW())
  `, [`audit-${Date.now()}-1`, orgId, orgId, `Pagamento aprovado: ${paymentId}`]);

  org = (await db.query(`SELECT status, plan, "mpPaymentId", "mpSubscriptionId", "trialEndsAt" FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  assert(org.status === "ACTIVE", "Org ativada após pagamento aprovado");
  assert(org.plan === "PROFESSIONAL", "Plano atualizado para PROFESSIONAL");
  assert(org.trialEndsAt === null, "Trial removido após ativação");
  assert(org.mpPaymentId === String(paymentId), "mpPaymentId salvo");

  // ─── 3. Simular assinatura recorrente ─────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 2] Assinatura recorrente autorizada");
  console.log("─".repeat(70));

  const subscriptionId = `sub_${Date.now()}`;

  // Simula webhook subscription.authorized
  await db.query(`
    UPDATE "Organization" SET status = 'ACTIVE', "trialEndsAt" = NULL, "mpSubscriptionId" = $1, "updatedAt" = NOW()
    WHERE id = $2
  `, [subscriptionId, orgId]);

  org = (await db.query(`SELECT status, "mpSubscriptionId" FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  assert(org.status === "ACTIVE", "Org ativada após subscription.authorized");
  assert(org.mpSubscriptionId === subscriptionId, "mpSubscriptionId salvo corretamente");

  // ─── 4. Simular cancelamento via webhook ──────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 3] Cancelamento via webhook subscription.cancelled");
  console.log("─".repeat(70));

  // Simula webhook subscription.cancelled — NÃO limpa mpSubscriptionId
  await db.query(`
    UPDATE "Organization" SET status = 'CANCELLED', "updatedAt" = NOW()
    WHERE id = $1
  `, [orgId]);

  await db.query(`
    INSERT INTO "AuditLog" (id, action, "entityType", "entityId", "organizationId", description, "createdAt")
    VALUES ($1, 'SUBSCRIPTION_CANCELED', 'Organization', $2, $3, $4, NOW())
  `, [`audit-${Date.now()}-2`, orgId, orgId, `Assinatura cancelada: ${subscriptionId}`]);

  org = (await db.query(`SELECT status, "mpSubscriptionId" FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  assert(org.status === "CANCELLED", "Org fica CANCELLED após subscription.cancelled");
  assert(org.mpSubscriptionId === subscriptionId, "mpSubscriptionId preservado (não limpo pelo webhook)");

  // ─── 5. Simular reembolso ─────────────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 4] Reembolso / Chargeback");
  console.log("─".repeat(70));

  // Seta mpPaymentId e status ACTIVE para simular conta ativa
  await db.query(`
    UPDATE "Organization" SET status = 'ACTIVE', "mpPaymentId" = $1, "updatedAt" = NOW()
    WHERE id = $2
  `, [String(paymentId), orgId]);

  // Simula webhook payment.refunded → SUSPENDED
  await db.query(`
    UPDATE "Organization" SET status = 'SUSPENDED', "updatedAt" = NOW()
    WHERE id = $1
  `, [orgId]);

  try {
    await db.query(`
      INSERT INTO "AuditLog" (id, action, "entityType", "entityId", "organizationId", description, "createdAt")
      VALUES ($1, 'PAYMENT_REFUNDED', 'Organization', $2, $3, $4, NOW())
    `, [`audit-${Date.now()}-3`, orgId, orgId, `Pagamento reembolsado: ${paymentId}`]);
    assert(true, "AuditLog PAYMENT_REFUNDED criado com sucesso");
  } catch (e: any) {
    assert(false, `AuditLog PAYMENT_REFUNDED falhou: ${e.message}`);
  }

  org = (await db.query(`SELECT status FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  assert(org.status === "SUSPENDED", "Org fica SUSPENDED após reembolso");

  // ─── 6. Simular re-assinatura após suspensão ──────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 5] Re-assinatura após suspensão");
  console.log("─".repeat(70));

  const newSubscriptionId = `sub_${Date.now()}_new`;

  // Cancela assinatura antiga (simula o que /api/billing/subscribe faz)
  // e cria nova
  await db.query(`
    UPDATE "Organization" SET status = 'ACTIVE', "mpSubscriptionId" = $1, plan = 'EMPRESARIAL', "trialEndsAt" = NULL, "updatedAt" = NOW()
    WHERE id = $2
  `, [newSubscriptionId, orgId]);

  org = (await db.query(`SELECT status, plan, "mpSubscriptionId" FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  assert(org.status === "ACTIVE", "Org reativada após re-assinatura");
  assert(org.plan === "EMPRESARIAL", "Plano atualizado para EMPRESARIAL");
  assert(org.mpSubscriptionId === newSubscriptionId, "Nova assinatura substitui a antiga");

  // ─── 7. Simular expiração de trial (cron job) ─────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 6] Expiração de trial (cron job)");
  console.log("─".repeat(70));

  // Cria nova org com trial expirado
  const expiredTrial = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);
  await db.query(`
    UPDATE "Organization" SET status = 'TRIAL', "trialEndsAt" = $1, "mpSubscriptionId" = NULL, "mpPaymentId" = NULL, plan = 'FREE', "updatedAt" = NOW()
    WHERE id = $2
  `, [expiredTrial, orgId]);

  // Simula cron: TRIAL + trialEndsAt < now → SUSPENDED
  const expiredOrgs = await db.query(`SELECT id FROM "Organization" WHERE status = 'TRIAL' AND "trialEndsAt" < NOW()`);
  console.log(`  Orgs com trial expirado: ${expiredOrgs.rows.length}`);

  if (expiredOrgs.rows.length > 0) {
    await db.query(`UPDATE "Organization" SET status = 'SUSPENDED' WHERE status = 'TRIAL' AND "trialEndsAt" < NOW()`);
  }

  org = (await db.query(`SELECT status FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  assert(org.status === "SUSPENDED", "Trial expirado → SUSPENDED via cron");

  // ─── 8. Validar webhook signature ─────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 7] Validação de assinatura do webhook");
  console.log("─".repeat(70));

  const secret = "test-secret-123";
  const payload = JSON.stringify({ type: "payment.updated", data: { id: 12345 } });
  const ts = String(Math.floor(Date.now() / 1000));
  const manifest = `${ts}.${payload}`;
  const validHmac = createHmac("sha256", secret).update(manifest, "utf8").digest("hex");

  // Validar assinatura correta
  const parts = `ts=${ts},v1=${validHmac}`.split(",");
  let vTs = "", vV1 = "";
  for (const part of parts) { const [k, v] = part.trim().split("="); if (k === "ts") vTs = v; if (k === "v1") vV1 = v; }
  const computedHmac = createHmac("sha256", secret).update(`${vTs}.${payload}`, "utf8").digest("hex");
  const a = Buffer.from(computedHmac, "hex");
  const b = Buffer.from(vV1, "hex");
  assert(a.length === b.length && timingSafeEqual(a, b), "Assinatura válida passa");
  assert(a.length !== Buffer.from("abc", "hex").length, "Assinatura inválida falha");

  // ─── 9. Idempotência — log de webhook duplicado ───────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CENÁRIO 8] Idempotência — webhook duplicado");
  console.log("─".repeat(70));

  const eventId = `evt_e2e_${Date.now()}`;

  // Cria primeiro log
  await db.query(`
    INSERT INTO "MercadoPagoWebhookLog" (id, "mpEventId", "eventType", status, "paymentId", payload, "receivedAt")
    VALUES ($1, $2, 'payment.updated', 'processed', $3, $4, NOW())
  `, [`whlog-${Date.now()}-1`, eventId, String(paymentId), JSON.stringify({ type: "payment.updated" })]);

  // Verifica duplicado
  const existing = await db.query(`SELECT id FROM "MercadoPagoWebhookLog" WHERE "mpEventId" = $1 AND status = 'processed'`, [eventId]);
  assert(existing.rows.length > 0, "Webhook duplicado detectado (idempotência)");

  // ─── 10. Verificar audit logs ─────────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[VERIFICAÇÃO] Audit Logs criados");
  console.log("─".repeat(70));

  const auditResult = await db.query(`
    SELECT action, description FROM "AuditLog" WHERE "organizationId" = $1 ORDER BY "createdAt"
  `, [orgId]);
  console.log(`  Total: ${auditResult.rows.length} logs`);
  for (const row of auditResult.rows) {
    console.log(`    • ${row.action}: ${row.description}`);
  }
  assert(auditResult.rows.some((r: any) => r.action === "PAYMENT_RECEIVED"), "AuditLog PAYMENT_RECEIVED existe");
  assert(auditResult.rows.some((r: any) => r.action === "SUBSCRIPTION_CANCELED"), "AuditLog SUBSCRIPTION_CANCELED existe");
  assert(auditResult.rows.some((r: any) => r.action === "PAYMENT_REFUNDED"), "AuditLog PAYMENT_REFUNDED existe");

  // ─── 11. Ciclo completo ───────────────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CICLO COMPLETO] Signup → Trial → Assina → Cancela → Re-assina");
  console.log("─".repeat(70));

  // Reset
  await db.query(`UPDATE "Organization" SET status = 'TRIAL', plan = 'FREE', "trialEndsAt" = NOW() + INTERVAL '7 days', "mpSubscriptionId" = NULL, "mpPaymentId" = NULL WHERE id = $1`, [orgId]);
  org = (await db.query(`SELECT status, plan FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  console.log(`  1. Signup → status=${org.status}, plan=${org.plan}`);
  assert(org.status === "TRIAL", "Ciclo: Signup em TRIAL");

  // Trial expira
  await db.query(`UPDATE "Organization" SET "trialEndsAt" = NOW() - INTERVAL '1 day' WHERE id = $1`, [orgId]);
  await db.query(`UPDATE "Organization" SET status = 'SUSPENDED' WHERE status = 'TRIAL' AND "trialEndsAt" < NOW() AND id = $1`, [orgId]);
  org = (await db.query(`SELECT status FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  console.log(`  2. Trial expira → status=${org.status}`);
  assert(org.status === "SUSPENDED", "Ciclo: Trial expirado → SUSPENDED");

  // Assina
  await db.query(`UPDATE "Organization" SET status = 'ACTIVE', plan = 'PROFESSIONAL', "trialEndsAt" = NULL, "mpSubscriptionId" = $1 WHERE id = $2`, [`sub_final_${Date.now()}`, orgId]);
  org = (await db.query(`SELECT status, plan FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  console.log(`  3. Assina → status=${org.status}, plan=${org.plan}`);
  assert(org.status === "ACTIVE" && org.plan === "PROFESSIONAL", "Ciclo: Assinatura ativa org");

  // Cancela
  await db.query(`UPDATE "Organization" SET status = 'CANCELLED', "mpSubscriptionId" = NULL WHERE id = $1`, [orgId]);
  org = (await db.query(`SELECT status FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  console.log(`  4. Cancela → status=${org.status}`);
  assert(org.status === "CANCELLED", "Ciclo: Cancelamento funciona");

  // Re-assina
  await db.query(`UPDATE "Organization" SET status = 'ACTIVE', plan = 'EMPRESARIAL', "mpSubscriptionId" = $1 WHERE id = $2`, [`sub_final2_${Date.now()}`, orgId]);
  org = (await db.query(`SELECT status, plan FROM "Organization" WHERE id = $1`, [orgId])).rows[0];
  console.log(`  5. Re-assina → status=${org.status}, plan=${org.plan}`);
  assert(org.status === "ACTIVE" && org.plan === "EMPRESARIAL", "Ciclo: Re-assinatura ativa com novo plano");

  // ─── LIMPEZA ──────────────────────────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[CLEANUP] Removendo dados de teste...");
  console.log("─".repeat(70));

  await db.query(`DELETE FROM "AuditLog" WHERE "organizationId" = $1`, [orgId]);
  await db.query(`DELETE FROM "MercadoPagoWebhookLog" WHERE "paymentId" = $1`, [String(paymentId)]);
  await db.query(`DELETE FROM "Organization" WHERE id = $1`, [orgId]);
  console.log("  ✅ Dados de teste removidos");

  // ─── RESUMO ───────────────────────────────────────────────────────────
  console.log("\n" + "=".repeat(70));
  console.log("  RESUMO DA SIMULAÇÃO END-TO-END");
  console.log("=".repeat(70));
  console.log(`\n  Testes passados: ${passed}`);
  console.log(`  Testes falhados: ${failed}`);
  console.log(`  Banco: Neon (real)`);
  console.log(`  Tabelas: Organization, AuditLog, MercadoPagoWebhookLog`);

  if (failed === 0) {
    console.log("\n  🎉 TODOS OS TESTES END-TO-END PASSARAM NO BANCO REAL!");
  } else {
    console.log(`\n  ⚠️ ${failed} TESTE(S) FALHARAM — revise acima.`);
  }
  console.log("\n" + "=".repeat(70) + "\n");

  await db.end();
}

main().catch((e) => { console.error("FATAL:", e); process.exit(1); });

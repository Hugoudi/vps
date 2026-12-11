import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";
import { logger } from "@/lib/logger";
import fs from "fs";
import path from "path";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/cron/daily-report — relatório operacional diário pro dono via
// Gabriel (outbox). O item sai com admin:true pra furar a BLOCKLIST do serviço.
export async function POST(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  try {
    const desde = new Date(Date.now() - 24 * 3600e3);
    const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

    // ── 1. Crons: agrupa por nome, última execução concluída ──
    const runs = await prisma.cronRun.findMany({
      where: { startedAt: { gte: desde } },
      select: { name: true, status: true, httpStatus: true, errorMessage: true, durationMs: true, startedAt: true },
      orderBy: { startedAt: "desc" },
    });
    const porNome = new Map<string, typeof runs>();
    for (const r of runs) {
      const arr = porNome.get(r.name) ?? [];
      arr.push(r);
      porNome.set(r.name, arr);
    }
    const falhas: string[] = [];
    let okJobs = 0;
    for (const [name, rs] of porNome) {
      const last = rs.find((r) => r.status !== "running");
      if (!last) continue;
      if (last.status === "ok" || last.status === "success") okJobs++;
      else falhas.push(`${name} (${last.status}${last.httpStatus ? "/" + last.httpStatus : ""})`);
    }

    const bodyOf = (name: string): any => {
      const r = runs.find((x) => x.name === name && x.errorMessage);
      if (!r?.errorMessage) return null;
      try { return JSON.parse(r.errorMessage); } catch { return null; }
    };
    const scan = bodyOf("pncp-scan")?.stats;
    const catalog = bodyOf("catalog-scan");
    const pca = bodyOf("pca-scan");
    const atas = bodyOf("ata-alerts");
    const atasSync = bodyOf("atas-sync");
    const backup = bodyOf("backup");
    const certRenew = bodyOf("certidao-renew");
    const prospec = bodyOf("prospeccao-diaria");
    const trialLife = bodyOf("trial-lifecycle")?.stats;
    const checkout = bodyOf("checkout-recovery")?.stats;
    const contracts = bodyOf("contract-alerts");
    const enrich = bodyOf("enrich-contratos");
    const portais = bodyOf("portais-scan")?.stats;
    const mpRec = bodyOf("mp-reconcile");
    const monitor = bodyOf("bid-monitor-poll");
    const abandono = bodyOf("checkout-abandono");

    // ── 2. Volume de dados do dia ──
    const [
      novasNotifs, novosBids, novosUsuarios, novosLeads,
      contractAlerts, ataAlerts, portalAlertas,
      emails, ai, funil, bidsAtivos, certStats,
    ] = await Promise.all([
      prisma.pncpNotification.count({ where: { createdAt: { gte: desde } } }),
      prisma.licitacoes.count({ where: { createdAt: { gte: desde } } }).catch(() => 0),
      prisma.user.count({ where: { createdAt: { gte: desde } } }).catch(() => 0),
      prisma.waSalesLead.count({ where: { createdAt: { gte: desde } } }).catch(() => 0),
      prisma.contractAlert.count({ where: { createdAt: { gte: desde } } }).catch(() => 0),
      prisma.ataAlert.count({ where: { createdAt: { gte: desde } } }).catch(() => 0),
      prisma.portalAlerta.count({ where: { createdAt: { gte: desde } } }).catch(() => 0),
      prisma.emailSendLog.groupBy({ by: ["status"], where: { sentAt: { gte: desde } }, _count: true }).catch(() => [] as any[]),
      prisma.aiUsageLog.aggregate({ where: { createdAt: { gte: desde } }, _count: true, _sum: { totalTokens: true } }).catch(() => ({ _count: 0, _sum: { totalTokens: 0 } })),
      prisma.funnelEvent.groupBy({ by: ["event"], where: { createdAt: { gte: desde } }, _count: true }).catch(() => [] as any[]),
      prisma.bidMonitor.count({ where: { isActive: true } }).catch(() => 0),
      prisma.certidao.groupBy({ by: ["status"], _count: true }).catch(() => [] as any[]),
    ]);

    const emailsOk = emails.reduce((a: number, e: any) => a + (e.status === "sent" || e.status === "delivered" ? e._count : 0), 0);
    const emailsErr = emails.reduce((a: number, e: any) => a + (e.status === "error" || e.status === "failed" || e.status === "bounced" ? e._count : 0), 0);
    const ev = (n: string) => funil.find((f: any) => f.event === n)?._count ?? 0;
    const signups = ev("signup:complete") + ev("signup:completed");
    const checkouts = ev("checkout:started");
    const pagos = ev("payment:approved") + ev("checkout:completed");
    const certValidas = certStats.find((c: any) => c.status === "VALIDA")?._count ?? 0;
    const certVencendo = certStats.find((c: any) => c.status === "VENCENDO")?._count ?? 0;
    const certVencidas = certStats.find((c: any) => c.status === "VENCIDA")?._count ?? 0;

    // ── 3. Monta o texto ──
    const L: string[] = [`📋 *LiciteAgora — relatório ${hoje}*`, ``];

    L.push(`⚙️ *Crons* — ${okJobs}/${porNome.size} ok${falhas.length ? ` · ⚠️ ${falhas.join(", ")}` : ""}`);

    L.push(``, `📡 *Radar & coleta*`);
    L.push(`  +${novasNotifs} notificações · +${novosBids} editais`);
    if (scan) L.push(`  scan: ${scan.inserted ?? "?"} inseridos / ${scan.contratacoes ?? "?"} lidos · ${scan.matches ?? 0} matches`);
    if (catalog?.criados != null) L.push(`  catálogo: +${catalog.criados} novos (${catalog.atualizados ?? 0} atualizados)`);
    if (pca?.matches != null) L.push(`  PCA: ${pca.matches} matches (${pca.orgs ?? "?"} órgãos)`);
    if (atasSync) L.push(`  atas sync: ${atasSync.synced ?? atasSync.total ?? "?"}`);
    if (portais) L.push(`  portais: ${portais.licitacoes ?? 0} licitações de ${portais.portais ?? 0} portais`);
    if (enrich) L.push(`  enrich contratos: ${enrich.enriched ?? "?"}/run · restam ${enrich.remaining ?? "?"}`);

    L.push(``, `🔔 *Alertas gerados*`);
    L.push(`  contratos: ${contractAlerts} · atas: ${ataAlerts} · portais: ${portalAlertas}`);
    if (atas?.created != null) L.push(`  ata-alerts enviados: ${atas.created}`);
    if (contracts?.totalAlerts != null) L.push(`  contract-alerts: ${contracts.totalAlerts} alertas, ${contracts.emailsSent ?? 0} emails`);

    L.push(``, `📧 *Emails* — ${emailsOk} enviados${emailsErr ? ` · ${emailsErr} erros` : ""}`);
    if (prospec?.disabled) L.push(`  prospecção fria desligada (flag)`);
    if (trialLife) L.push(`  trial lifecycle: D1:${trialLife.trialDay1 ?? 0} D3:${trialLife.trialDay3 ?? 0} D5:${trialLife.trialDay5 ?? 0}`);
    if (checkout) L.push(`  checkout recovery: ${checkout.enviados1 ?? 0}+${checkout.enviados2 ?? 0} enviados`);
    if (abandono) L.push(`  checkout abandono: ${abandono.alertados ?? abandono.sent ?? "?"} avisados`);

    L.push(``, `👥 *Funil*`);
    L.push(`  +${novosUsuarios} usuários · +${novosLeads} leads WA · ${signups} signups`);
    if (checkouts || pagos) L.push(`  ${checkouts} checkouts · ${pagos} pagamentos`);
    if (mpRec?.reconciled?.length || mpRec?.orphans?.length) L.push(`  MP reconcile: ${mpRec.reconciled.length} ok, ${mpRec.orphans.length} órfãos`);

    L.push(``, `🤖 *IA* — ${ai._count} chamadas · ${((ai._sum?.totalTokens ?? 0) / 1000).toFixed(0)}k tokens`);
    if (monitor) L.push(`👁 *Monitores* — ${bidsAtivos} ativos · ${monitor.polled ?? monitor.checked ?? "?"} polled`);

    if (backup) L.push(`💾 *Backup* — ${backup.ok ? "✓ " + (backup.backupSetName ?? "ok") : "✗ FALHOU"}`);

    L.push(`📄 *Certidões* — ${certValidas} válidas${certVencendo ? ` · ${certVencendo} vencendo` : ""}${certVencidas ? ` · ${certVencidas} vencidas` : ""}`);
    if (certRenew?.renovadas != null) L.push(`  renovadas auto: ${certRenew.renovadas}`);

    const texto = L.join("\n");

    // ── 4. Enfileira na outbox do Gabriel ──
    const numero = process.env.WA_REPORT_NUMBER || "5534991981085";
    const outboxPath = path.join(process.cwd(), "scripts", "wa-outbox.json");
    let fila: any[] = [];
    try { fila = JSON.parse(fs.readFileSync(outboxPath, "utf8")); } catch { /* vazio */ }
    if (!Array.isArray(fila)) fila = [];
    fila.push({ numero, texto, admin: true, origem: "daily-report" });
    fs.mkdirSync(path.dirname(outboxPath), { recursive: true });
    fs.writeFileSync(outboxPath, JSON.stringify(fila, null, 2));

    return NextResponse.json({ ok: true, enfileirado: true, crons: porNome.size, falhas });
  } catch (e) {
    logger.error({ err: e }, "[cron/daily-report] erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

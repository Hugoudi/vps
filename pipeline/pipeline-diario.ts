/**
 * Pipeline diário de prospecção — 100% local, sem Vercel.
 *
 *   1. Sync PNCP (contratos + empenhos do dia)   → PncpContratoCache
 *   2. Sync de Atas de Registro de Preços        → PncpContratoCache
 *   3. PDF parse + enrich (dentro do sync — sem time budget local)
 *   4. Validação SMTP dos emails candidatos      → EmailOptOut
 *   5. Envio via runProspeccaoEnvio              → Resend
 *
 * Ordem importa: PDF/enrich ANTES da validação → todo email enviado passou
 * pelo verificador (fecha o furo dos emails extraídos on-demand sem validar).
 *
 * Uso:
 *   npx tsx pipeline/pipeline-diario.ts [data] [limite] [flags]
 *   (ou pipeline\rodar-pipeline.bat — menu interativo)
 *
 *   data    — YYYY-MM-DD (padrão: último dia útil, Brasil —
 *             segunda-feira processa sexta, nunca sábado/domingo)
 *   limite  — máx emails a enviar (padrão: 100)
 *   --skip-sync    pula passos 1-3 (dados já no cache)
 *   --skip-validate pula passo 4
 *   --skip-send    pula passo 5 (só prepara dados)
 *   --skip-digest  pula passo 6 (digest de editais abertos p/ cadastrados)
 *   --tipos=atas,empenhos,contratos,outros   recorte de tipo (default: todos)
 *   --tiers=B ou --tiers=B,C                 recorte de tier (default: todos)
 *   --provider=resend|brevo                  força provedor (default: auto —
 *                                            Resend até o teto, depois Brevo)
 *   --enrich-min N orçamento do passo enrich em minutos (padrão: 30)
 *   --pdf-min N    orçamento do passo PDF em minutos (padrão: 20)
 *   --sync-parcial   volta ao modo antigo: para o sync quando o pool já
 *                    sustenta o lote e grava só elegíveis (economia de disco).
 *                    Default: espelha o dia útil inteiro do PNCP no cache.
 *
 * Agendamento: pipeline\agendar-pipeline.bat cria a tarefa no Task Scheduler.
 */
import { config } from "dotenv";
// Pipeline escreve direto na Neon de PRODUÇÃO — a fila pronta é o que a Vercel envia.
config({ path: ".env.vercel-prod" });
import { createRequire } from "module";
import { prisma } from "@/lib/db";
import { syncPncpContratos, marcarProspeccaoTiers } from "@/lib/pncp-sync-contratos";
import { enrichCnpj } from "@/lib/enrich-cnpj";
import { syncAtasPagina } from "@/lib/pncp-sync-atas";
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { runDigestScan } from "@/lib/pncp-digest-scan";
import { getLastBusinessDayBrasil } from "@/lib/utils";

const require = createRequire(import.meta.url);
const { verifyEmail } = require("../lib/email-verifier/verifyEmail");

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));

const dataStr = args[0] ?? getLastBusinessDayBrasil();
const limite  = Math.min(10000, Math.max(1, parseInt(args[1] ?? "100", 10)));

function flagNum(name: string, def: number): number {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? parseInt(a.split("=")[1], 10) : def;
}

const ENRICH_MIN = flagNum("enrich-min", 30);
const PDF_MIN    = flagNum("pdf-min", 20);
const TIPOS      = flagStr("tipos", "");
const TIERS      = flagStr("tiers", "");
const PROVIDER   = flagStr("provider", ""); // "resend" | "brevo" | vazio=auto
const VALOR_MIN  = flagNum("valor-min", -1); // -1 = default 5000; 0 = sem piso
const VALOR_MAX  = flagNum("valor-max", -1); // -1 = default 500000; 0 = sem teto
const REENVIO    = flagNum("reenvio-dias", 0); // >0 = reenvia p/ contatados há >N dias (fato novo)
const VALIDATE_CONCURRENCY = 4;

function flagStr(name: string, def: string): string {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.split("=")[1] : def;
}

/** Mesma classificação do validar-emails-local.cjs (+ unverifiable) */
function classificar(r: any): { source: string; reason: string } | null {
  const c = r.checks ?? {};
  if (c.disposable) return { source: "disposable", reason: r.reason ?? "dominio descartavel" };
  if (c.catch_all) return { source: "catchall", reason: "dominio catch-all" };
  if (r.valid === false) {
    const fatal = c.syntax === false || c.mx_found === false || r.reason === "mailbox_not_found";
    if (fatal) return { source: "bounce", reason: r.reason ?? "invalido" };
    return null;
  }
  if (c.mailbox_exists === "unknown") return { source: "unverifiable", reason: "smtp_unverifiable" };
  return null;
}

async function main() {
  const t0 = Date.now();
  console.log(`═══ Pipeline diário — ${dataStr} · limite ${limite} ═══\n`);

  // ── 1-3. Sync contratos/empenhos + PDF + enrich ──────────────────────────
  if (!flags.has("--skip-sync")) {
    console.log("[1] Sync PNCP contratos/empenhos...");
    const sync = await syncPncpContratos(dataStr, {
      timeBudgetMs: Number.POSITIVE_INFINITY, // local: sem limite Vercel
      maxPaginas:   400,
      maxPdfMs:     PDF_MIN * 60_000,
      maxEnrichMs:  ENRICH_MIN * 60_000,
      maxPdfRows:   500,                      // local pode parsear bem mais que 15
      // Espelha o dia útil inteiro do PNCP (requisito: todos os dados do
      // último dia útil entram no cache — a esteira de email/prospecção
      // decide depois o que aproveita). --sync-parcial volta ao modo
      // antigo que para quando o pool sustenta o lote (economia de disco).
      apenasElegiveis: flags.has("--sync-parcial") ? !flags.has("--sync-completo") : false,
      tiposParam:   TIPOS || undefined,
      alvoElegiveis: flags.has("--sync-parcial") && !flags.has("--sync-completo") ? limite * 8 : undefined,
      alvoEmails:    flags.has("--sync-parcial") && !flags.has("--sync-completo") ? limite * 3 : undefined,
      pularFetch:    flags.has("--retomar"),
      marcarTiers:  false, // marca depois do atas-sync pra cobrir atas também
      verbose:      true,
    });
    console.log(`    ${sync.inseridos} inseridos (${sync.ignorados} fora do recorte) · ${sync.pdfParsed} PDFs · ${sync.enrichidos} enriquecidos (${sync.enrichPendentes} pendentes)`);
    if (!sync.ok) console.warn(`    ⚠ ${sync.msg}`);

    console.log("[2] Sync PNCP atas...");
    let pagina = 1, atas = 0, atasForn = 0;
    for (;;) {
      const r = await syncAtasPagina(dataStr, pagina);
      if (r.erro) { console.warn(`    ⚠ atas pág ${pagina}: ${r.erro}`); break; }
      atas += r.saved; atasForn += r.fornecedoresExtraidos;
      console.log(`    atas pág ${pagina} — +${r.saved} (${r.paginasRestantes} restantes)`);
      if (r.paginasRestantes === 0) break;
      pagina++;
    }
    console.log(`    ${atas} atas · ${atasForn} fornecedores extraídos`);

    // Tier/score marcado uma vez, cobrindo contratos + atas do dia
    const tiers = await marcarProspeccaoTiers(dataStr);
    console.log(`    tiers do dia: A=${tiers.A} B=${tiers.B} C=${tiers.C} D=${tiers.D}`);

    // ── 2b. Herança de email: CNPJ sem email na linha do dia recebe o mais
    // recente do histórico (grátis — sem Receita). Pula emails suprimidos.
    console.log("[3a] Herança de email do histórico...");
    const herdados = await prisma.$executeRawUnsafe(`
      UPDATE "PncpContratoCache" c
      SET "emailFornecedor" = h.email
      FROM (
        SELECT DISTINCT ON ("cnpjFornecedor") "cnpjFornecedor",
          coalesce("pdfEmailExtraido","emailFornecedor") AS email
        FROM "PncpContratoCache"
        WHERE "cnpjFornecedor" IS NOT NULL
          AND coalesce("pdfEmailExtraido","emailFornecedor") IS NOT NULL
        ORDER BY "cnpjFornecedor", "dataPublicacao" DESC
      ) h
      WHERE c."dataPublicacao" >= $1::date AND c."dataPublicacao" < ($1::date + 1)
        AND c."cnpjFornecedor" = h."cnpjFornecedor"
        AND c."emailFornecedor" IS NULL AND c."pdfEmailExtraido" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "EmailOptOut" o WHERE lower(o.email) = lower(h.email)
        )
    `, dataStr);
    console.log(`    ${herdados} registros herdaram email do histórico`);

    // [3b] Backlog enrich: CNPJs dos últimos 7d sem email e sem tentativa
    // recente. Os do dia já passaram no sync — aqui cobre o resto, limitado
    // por --backlog-min (padrão 10min; ~3,5s/CNPJ ≈ 170 CNPJs).
    const BACKLOG_MIN = flagNum("backlog-min", 10);
    if (BACKLOG_MIN > 0) {
      console.log("[3b] Enrich backlog CNPJs sem email (últimos 7d)...");
      const umaHoraAtras = new Date(Date.now() - 60 * 60 * 1000);
      const semEmail = await prisma.pncpContratoCache.findMany({
        where: {
          cnpjFornecedor:  { not: null as null },
          emailFornecedor: null,
          dataPublicacao:  { gte: new Date(Date.now() - 7 * 86400_000) },
          OR: [{ enrichedAt: null }, { enrichedAt: { lt: umaHoraAtras } }],
        },
        select: { cnpjFornecedor: true, dataPublicacao: true },
        distinct: ["cnpjFornecedor"],
        orderBy: { dataPublicacao: "desc" },
      });
      const cnpjs = semEmail.map((r) => r.cnpjFornecedor!).filter(Boolean);
      console.log(`    ${cnpjs.length} CNPJs sem email no backlog — processando até ${BACKLOG_MIN}min`);
      const limbo = Date.now() + BACKLOG_MIN * 60_000;
      let okEmails = 0, tentados = 0;
      for (const cnpj of cnpjs) {
        if (Date.now() > limbo) break;
        tentados++;
        const dados = await enrichCnpj(cnpj);
        const enrichData: Record<string, unknown> = { enrichedAt: new Date() };
        if (dados?.email)         { enrichData.emailFornecedor = dados.email; okEmails++; }
        if (dados?.telefone)      enrichData.telefoneFornecedor = dados.telefone;
        if (dados?.porte)         enrichData.porteFornecedor = dados.porte;
        if (dados?.cnae)          enrichData.cnaeFornecedor = dados.cnae;
        if (dados?.cnaeDescricao) enrichData.cnaeDescricaoFornecedor = dados.cnaeDescricao;
        if (dados?.nomeFantasia)  enrichData.nomeFantasiaFornecedor = dados.nomeFantasia;
        await prisma.pncpContratoCache.updateMany({
          where: dados?.email
            ? { cnpjFornecedor: cnpj }
            : { cnpjFornecedor: cnpj, emailFornecedor: null },
          data: enrichData,
        }).catch(() => {});
        if (tentados % 10 === 0) console.log(`    ${tentados}/${cnpjs.length} · ${okEmails} com email`);
      }
      console.log(`    backlog: ${tentados} tentados · ${okEmails} ganharam email`);
    }
  } else {
    console.log("[1-3] skip-sync — dados já no cache");
  }

  // ── 4. Validação SMTP de todos os candidatos do dia ──────────────────────
  if (!flags.has("--skip-validate")) {
    console.log("[4] Validando emails candidatos (SMTP)...");
    const inicio = new Date(dataStr + "T00:00:00.000Z");
    const fim    = new Date(dataStr + "T23:59:59.999Z");
    const rows = await prisma.pncpContratoCache.findMany({
      where: {
        dataPublicacao: { gte: inicio, lte: fim },
        emailProspeccaoEnviadoEm: null,
        OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
      },
      select: { emailFornecedor: true, pdfEmailExtraido: true },
    });
    const emails = new Set<string>();
    for (const r of rows) {
      for (const e of [r.pdfEmailExtraido, r.emailFornecedor]) {
        if (e) emails.add(e.toLowerCase().trim());
      }
    }
    const optouts = new Set(
      (await prisma.emailOptOut.findMany({ select: { email: true } })).map((o) => o.email.toLowerCase())
    );
    const pendentes = [...emails].filter((e) => !optouts.has(e));
    console.log(`    ${pendentes.length} a validar (${emails.size} total, ${optouts.size} suprimidos)`);

    const stats: Record<string, number> = { ok: 0 };
    for (let i = 0; i < pendentes.length; i += VALIDATE_CONCURRENCY) {
      const lote = pendentes.slice(i, i + VALIDATE_CONCURRENCY);
      const results = await Promise.allSettled(lote.map((e: string) => verifyEmail(e)));
      for (let j = 0; j < lote.length; j++) {
        const res = results[j];
        if (res.status === "rejected") { stats.erro = (stats.erro ?? 0) + 1; continue; }
        const cls = classificar(res.value);
        if (!cls) { stats.ok++; continue; }
        stats[cls.source] = (stats[cls.source] ?? 0) + 1;
        await prisma.emailOptOut.upsert({
          where: { email: lote[j] },
          create: { email: lote[j], source: cls.source, reason: cls.reason },
          update: { source: cls.source, reason: cls.reason },
        }).catch(() => {});
      }
      if ((i / VALIDATE_CONCURRENCY) % 10 === 0) {
        console.log(`    ${Math.min(i + VALIDATE_CONCURRENCY, pendentes.length)}/${pendentes.length}...`);
      }
    }
    const supr = Object.entries(stats).filter(([k]) => k !== "ok").map(([k, v]) => `${k}:${v}`).join(" ");
    console.log(`    ✓ ${stats.ok} mailbox confirmada${supr ? ` · suprimidos → ${supr}` : ""}`);
  } else {
    console.log("[4] skip-validate");
  }

  // ── 5. Envio ─────────────────────────────────────────────────────────────
  if (!flags.has("--skip-send")) {
    console.log(`[5] Enviando até ${limite} emails (Ata→Empenho→Contrato, multi-doc primeiro, R$5k-500k)...`);
    const res = await runProspeccaoEnvio({
      data: dataStr,
      limite,
      tipos:  TIPOS || undefined,
      tiers:  TIERS || undefined,
      provider: PROVIDER ? (PROVIDER as "resend" | "brevo") : undefined,
      campanha: `pipeline_local${TIERS ? `_${TIERS.toLowerCase().replace(",", "")}` : ""}${TIPOS ? `_${TIPOS.replace(",", "-")}` : ""}`,
      // Re-probe na hora do envio: a etapa 4 deixa timeouts sem marcação —
      // sem isso eles saem sem verificação de mailbox e viram bounce.
      verificarSmtp: true,
      ...(VALOR_MIN >= 0 ? { valorMinimo: VALOR_MIN } : {}),
      ...(VALOR_MAX >= 0 ? { valorMaximo: VALOR_MAX } : {}),
      ...(REENVIO > 0 ? { reenvioDias: REENVIO } : {}),
    });
    console.log(`    enviados: ${res.enviados} · falhas: ${res.falhas} · optout: ${res.skippedOptOut} · inválidos: ${res.skippedInvalido} · dup: ${res.skippedDuplicados}`);
    if (res.msg) console.log(`    ${res.msg}`);
  } else {
    console.log("[5] skip-send");
  }

  // ── 6. Digest de editais abertos para usuários cadastrados ──────────────
  // Substitui o cron /api/cron/pncp-scan (Vercel + PNCP 429 = falha silenciosa).
  // Só disputa futura entra no digest; upsert torna idempotente.
  if (!flags.has("--skip-digest")) {
    console.log("[6] Digest de editais abertos (usuários cadastrados)...");
    const dig = await runDigestScan({
      log: (m) => console.log(`    ${m}`),
    });
    console.log(`    ${dig.ufsBuscadas.length} UFs (${dig.ufsFalhas.length} falhas) · ${dig.contratacoes} contratações · ${dig.matches} matches · ${dig.futuras} futuras`);
    console.log(`    novas: ${dig.inseridas} · digests enviados: ${dig.digestsEnviados}`);
    if (dig.erros.length) console.log(`    ⚠ erros: ${dig.erros.slice(0, 3).join(" | ")}`);
  } else {
    console.log("[6] skip-digest");
  }

  console.log(`\n═══ Concluído em ${((Date.now() - t0) / 60000).toFixed(1)}min ═══`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error("ERRO FATAL:", e); process.exit(1); });

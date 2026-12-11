/**
 * cron-runner.js — Runner standalone para crons do LiciteAgora
 * 
 * Uso: node scripts/cron-runner.js <cron-name> [--orgId=xxx]
 * 
 * Crons disponíveis:
 *   pncp-sync        - Sincroniza homologações, ATAs, empenhos do PNCP
 *   certidao-alerts  - Alertas de certidões vencendo
 *   ata-alerts       - Alertas de ATAs vencendo
 *   contract-alerts  - Alertas de contratos
 *   competitor-won   - Alerta concorrente ganhou
 *   enrich-contratos - Enriquece contratos
 *   pncp-backfill    - Backfill histórico PNCP
 *   pncp-classify    - Classificação PNCP
 *   pncp-enrich      - Enriquece backlog PNCP
 *   pncp-health      - Health check PNCP
 *   cleanup-audit    - Limpa audit logs
 *   cleanup-files    - Limpa arquivos antigos
 *   pca-scan         - Scan PCA
 *   populate-contracts - Popula cache contratos
 *   portais-scan     - Scan portais
 *   slo-portais      - SLA portais
 *   trial-expire     - Expira trials
 *   trial-lifecycle  - Lifecycle trials
 *   all              - Roda todos (exceto trials)
 */

require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

// Use LICITEAGORA_DATABASE_URL if available (collector env), fallback to DATABASE_URL
const dbUrl = process.env.LICITEAGORA_DATABASE_URL || process.env.DATABASE_URL;
if (!dbUrl) {
  console.error('❌ DATABASE_URL ou LICITEAGORA_DATABASE_URL não configurado no .env');
  process.exit(1);
}

// Prisma needs connection_limit for pgbouncer/pooled connections and sslmode for Neon
let prismaUrl = dbUrl.includes('connection_limit') ? dbUrl : `${dbUrl}${dbUrl.includes('?') ? '&' : '?'}connection_limit=1`;
if (!prismaUrl.includes('sslmode=')) {
  prismaUrl = `${prismaUrl}${prismaUrl.includes('?') ? '&' : '?'}sslmode=require`;
}

const prisma = new PrismaClient({
  datasources: { db: { url: prismaUrl } },
  log: process.env.DEBUG ? ['query', 'error', 'warn'] : ['error'],
});

// Config
const PNCP_CONSULTA = 'https://pncp.gov.br/api/consulta/v1';
const PNCP_INTERNO = 'https://pncp.gov.br/api/pncp/v1';
const CRON_SECRET = process.env.CRON_SECRET || 'dev-secret';

// Helpers
function toYYYYMMDD(d) {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}
function parseCompraKey(key) {
  const m = key.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: m[2], ano: m[3] };
}
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

async function pncpGet(url) {
  try {
    const r = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return null;
    return r.json().catch(() => null);
  } catch {
    return null;
  }
}

// Email stub (implementar com nodemailer se necessário)
async function sendEmail(to, subject, html) {
  console.log(`[EMAIL] To: ${to} | Subject: ${subject}`);
  // TODO: implementar nodemailer real
  return true;
}

// ============================================================
// PNCP SYNC — Homologações, ATAs, Empenhos
// ============================================================
async function syncHomologacoes(orgId, cnpj, userEmail, userName) {
  const hoje = new Date();
  const inicio = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const url = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&pagina=1&tamanhoPagina=50`;

  const data = await pncpGet(url);
  if (!data?.data) return { criados: 0 };

  const cnpjLimpo = cnpj.replace(/\D/g, '');
  const nossos = data.data.filter(c => c.niFornecedor?.replace(/\D/g, '') === cnpjLimpo);

  let criados = 0;
  for (const c of nossos) {
    const compraKey = c.numeroControlePncpCompra;
    if (!compraKey) continue;

    const existe = await prisma.bid.findFirst({
      where: { organizationId: orgId, pncpCompraKey: compraKey },
      select: { id: true },
    });
    if (existe) continue;

    const parsed = parseCompraKey(compraKey);
    if (!parsed) continue;

    const compra = await pncpGet(`${PNCP_CONSULTA}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}`);
    if (!compra) continue;

    const itensRaw = await pncpGet(`${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens`);
    const itens = Array.isArray(itensRaw) ? itensRaw : [];
    const itensComVencedor = await Promise.all(
      itens.map(async (it) => {
        const res = await pncpGet(`${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens/${it.numeroItem}/resultados`);
        const lista = Array.isArray(res) ? res : [];
        const vencedor = lista.find(r => r.niFornecedor?.replace(/\D/g, '') === cnpjLimpo) ?? lista[0] ?? null;
        return { ...it, vencedor };
      })
    );

    const valorHomologado = compra.valorTotalHomologado ?? compra.valorTotalEstimado ?? c.valorGlobal ?? 0;

    await prisma.$transaction(async (tx) => {
      const licitacao = await tx.licitacoes.create({
        data: {
          cabecalho: { fonte: 'PNCP_SYNC', compraKey, auto: true },
          numeroEdital: compra.numeroCompra ?? compra.processo ?? null,
          numeroProcesso: compra.processo ?? null,
          orgao: compra.orgaoEntidade?.razaoSocial ?? null,
          ano: parseInt(parsed.ano),
        },
      });

      const bid = await tx.bid.create({
        data: {
          organizationId: orgId,
          licitacaoId: licitacao.id,
          orgao: compra.orgaoEntidade?.razaoSocial ?? c.unidadeOrgao?.municipioNome ?? 'Órgão PNCP',
          numeroProcesso: compra.processo ?? null,
          numeroEdital: compra.numeroCompra ?? null,
          ano: parseInt(parsed.ano),
          title: compra.objetoCompra?.substring(0, 200) ?? 'Contrato PNCP',
          description: compra.objetoCompra ?? null,
          bidStatus: 'HOMOLOGADO',
          pncpCompraKey: compraKey,
          pncpControle: compra.numeroControlePNCP ?? null,
          cnpjVencedor: cnpjLimpo,
          valorHomologado,
          dataHomologacao: new Date(),
          srp: compra.srp ?? false,
          itensHomologJson: itensComVencedor,
          pncpSyncedAt: new Date(),
        },
      });

      await Promise.all(
        itensComVencedor.map((it) =>
          tx.bidItem.create({
            data: {
              bidId: bid.id,
              description: it.descricao ?? `Item ${it.numeroItem}`,
              quantity: it.vencedor?.quantidadeHomologada ?? it.quantidade ?? 1,
              unit: it.unidadeMedida ?? null,
              referencePrice: it.vencedor?.valorUnitarioHomologado ?? it.valorUnitarioEstimado ?? null,
            },
          })
        )
      );

      await tx.proposal.create({ data: { bidId: bid.id, status: 'HOMOLOGADA' } });
      criados++;

      await sendEmail(userEmail, 'Nova Homologação PNCP', `
        <p>Olá ${userName},</p>
        <p>Nova homologação detectada:</p>
        <ul>
          <li>Órgão: ${compra.orgaoEntidade?.razaoSocial ?? 'Órgão'}</li>
          <li>Objeto: ${compra.objetoCompra?.substring(0, 100) ?? ''}</li>
          <li>Processo: ${compra.processo ?? compra.numeroCompra ?? compraKey}</li>
          <li>Valor: R$ ${valorHomologado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</li>
        </ul>
      `).catch(() => null);
    });

    await delay(300);
  }
  return { criados };
}

async function syncAtas(orgId, cnpj, userEmail, userName) {
  const cnpjLimpo = cnpj.replace(/\D/g, '');

  const bids = await prisma.bid.findMany({
    where: { organizationId: orgId, bidStatus: 'HOMOLOGADO', pncpCompraKey: { not: null } },
    include: { proposal: { include: { ata: { select: { id: true } } } }, bidItem: true },
  });

  let criadas = 0;
  for (const bid of bids) {
    if (!bid.pncpCompraKey) continue;
    const proposal = bid.proposal[0];
    if (!proposal || proposal.ata.length > 0) continue;

    const parsed = parseCompraKey(bid.pncpCompraKey);
    if (!parsed) continue;

    const hoje = new Date();
    const inicio = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const url = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&pagina=1&tamanhoPagina=20&cnpjOrgao=${parsed.cnpj}`;

    const data = await pncpGet(url);
    const contratos = data?.data ?? [];

    const contrato = contratos.find(
      c => c.numeroControlePncpCompra === bid.pncpCompraKey &&
           c.niFornecedor?.replace(/\D/g, '') === cnpjLimpo &&
           c.tipoContrato?.id !== 7
    );
    if (!contrato) { await delay(200); continue; }

    const dataInicio = contrato.dataVigenciaInicio ? new Date(contrato.dataVigenciaInicio) : new Date();
    const dataFim = contrato.dataVigenciaFim
      ? new Date(contrato.dataVigenciaFim)
      : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      const novaAta = await tx.ata.create({
        data: {
          proposalId: proposal.id,
          status: 'ATIVA',
          numero: contrato.numeroContratoEmpenho ?? contrato.numeroControlePNCP,
          dataInicio,
          dataFim,
          secretaria: contrato.orgaoEntidade?.razaoSocial ?? null,
          observacao: contrato.objetoContrato ?? null,
          pncpCompraKey: bid.pncpCompraKey,
          pncpControle: contrato.numeroControlePNCP ?? null,
          pncpSyncedAt: new Date(),
        },
      });

      await Promise.all(
        bid.bidItem.map((item) => {
          const itemJson = (bid.itensHomologJson || []).find(i => i.descricao === item.description);
          return tx.ataItem.create({
            data: {
              ataId: novaAta.id,
              bidItemId: item.id,
              quantidadeContratada: item.quantity,
              valorUnitario: item.referencePrice ?? 0,
              marca: itemJson?.vencedor?.nome ?? null,
            },
          });
        })
      );

      await tx.bid.update({
        where: { id: bid.id },
        data: { bidStatus: 'ATA_PUBLICADA', pncpSyncedAt: new Date() },
      });

      criadas++;
    });

    await sendEmail(userEmail, 'ATA Publicada', `
      <p>Olá ${userName},</p>
      <p>ATA publicada para sua homologação:</p>
      <ul>
        <li>Órgão: ${contrato.orgaoEntidade?.razaoSocial ?? 'Órgão'}</li>
        <li>Número ATA: ${contrato.numeroContratoEmpenho ?? contrato.numeroControlePNCP}</li>
        <li>Vigência até: ${dataFim.toLocaleDateString('pt-BR')}</li>
        <li>Valor: R$ ${(bid.valorHomologado ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</li>
      </ul>
    `).catch(() => null);

    await delay(300);
  }
  return { criadas };
}

async function syncEmpenhos(orgId, cnpj, userEmail, userName) {
  const cnpjLimpo = cnpj.replace(/\D/g, '');

  const atas = await prisma.ata.findMany({
    where: {
      status: 'ATIVA',
      pncpCompraKey: { not: null },
      proposal: { bid: { organizationId: orgId } },
    },
    include: {
      commitment: { select: { numero: true } },
      proposal: { include: { bid: { select: { orgao: true } } } },
    },
  });

  let criados = 0;
  for (const ata of atas) {
    if (!ata.pncpCompraKey) continue;
    const parsed = parseCompraKey(ata.pncpCompraKey);
    if (!parsed) continue;

    const hoje = new Date();
    const inicio = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const url = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&pagina=1&tamanhoPagina=50&cnpjOrgao=${parsed.cnpj}`;

    const data = await pncpGet(url);
    const empenhos = (data?.data ?? []).filter(
      c => c.tipoContrato?.id === 7 &&
           c.numeroControlePncpCompra === ata.pncpCompraKey &&
           c.niFornecedor?.replace(/\D/g, '') === cnpjLimpo
    );

    const numerosExistentes = new Set(ata.commitment.map(c => c.numero));

    for (const emp of empenhos) {
      const numEmp = emp.numeroContratoEmpenho ?? emp.numeroControlePNCP;
      if (numerosExistentes.has(numEmp)) continue;

      await prisma.commitment.create({
        data: {
          ataId: ata.id,
          numero: numEmp,
          data: emp.dataVigenciaInicio ? new Date(emp.dataVigenciaInicio) : new Date(),
          obs: emp.objetoContrato ?? null,
          status: 'pendente',
        },
      });

      await sendEmail(userEmail, 'Novo Empenho Recebido', `
        <p>Olá ${userName},</p>
        <p>Novo empenho vinculado à sua ATA:</p>
        <ul>
          <li>Órgão: ${emp.unidadeOrgao?.municipioNome ?? ata.proposal.bid.orgao ?? 'Órgão'}</li>
          <li>Número Empenho: ${numEmp}</li>
          <li>Valor: R$ ${(emp.valorGlobal ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</li>
          <li>Objeto: ${emp.objetoContrato ?? ''}</li>
        </ul>
      `).catch(() => null);

      criados++;
      await delay(200);
    }
  }
  return { criados };
}

async function runPncpSync(orgIdFilter = null) {
  console.log('\n=== PNCP SYNC ===');
  const orgs = await prisma.organization.findMany({
    where: {
      status: { in: ['ACTIVE', 'TRIAL'] },
      ...(orgIdFilter ? { id: orgIdFilter } : {}),
      company: { some: { cnpj: { not: null }, isActive: true } },
    },
    select: {
      id: true, status: true,
      company: { where: { cnpj: { not: null }, isActive: true }, select: { cnpj: true, name: true } },
      user: { where: { emailVerifiedAt: { not: null } }, select: { email: true, name: true }, take: 1, orderBy: { createdAt: 'asc' } },
    },
  });

  const log = [];
  for (const org of orgs) {
    const user = org.user[0];
    if (!user) continue;

    for (const company of org.company) {
      if (!company.cnpj) continue;
      const cnpjLimpo = company.cnpj.replace(/\D/g, '');
      if (cnpjLimpo.length !== 14) continue;

      try {
        const [r1, r2, r3] = await Promise.all([
          syncHomologacoes(org.id, cnpjLimpo, user.email, user.name ?? 'Usuário'),
          syncAtas(org.id, cnpjLimpo, user.email, user.name ?? 'Usuário'),
          syncEmpenhos(org.id, cnpjLimpo, user.email, user.name ?? 'Usuário'),
        ]);

        log.push({
          orgId: org.id, empresa: company.name, cnpj: cnpjLimpo,
          homologacoesCriadas: r1.criados, atasCriadas: r2.criadas, empenhosCriados: r3.criados,
        });
        console.log(`  ${company.name} (${cnpjLimpo}): ${r1.criados} homologações, ${r2.criadas} ATAs, ${r3.criados} empenhos`);
      } catch (err) {
        log.push({ orgId: org.id, cnpj: cnpjLimpo, error: String(err) });
        console.error(`  ERRO ${company.name}:`, err.message);
      }
    }
  }
  return log;
}

// ============================================================
// CERTIDAO ALERTS
// ============================================================
const EMAIL_ELIGIBLE_STATUS = ['ACTIVE', 'TRIAL'];

async function runCertidaoAlerts(orgIdFilter = null) {
  console.log('\n=== CERTIDAO ALERTS ===');
  const certidoes = await prisma.certidao.findMany({
    where: {
      organization: { status: { in: EMAIL_ELIGIBLE_STATUS }, ...(orgIdFilter ? { id: orgIdFilter } : {}) },
    },
    include: {
      certidaoAlert: true,
      organization: { include: { user: { where: { isActive: true }, select: { id: true, email: true, name: true } } } },
    },
  });

  let alertsCreated = 0, emailsSent = 0, vencidasAtualizadas = 0;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const msPerDay = 1000 * 60 * 60 * 24;

  for (const certidao of certidoes) {
    const venc = new Date(certidao.dataVencimento); venc.setHours(0, 0, 0, 0);
    const daysRemaining = Math.round((venc.getTime() - today.getTime()) / msPerDay);

    let novoStatus = 'VALIDA';
    if (daysRemaining < 0) novoStatus = 'VENCIDA';
    else if (certidao.diasAviso.some(d => daysRemaining <= d)) novoStatus = 'VENCENDO';

    if (certidao.status !== novoStatus) {
      await prisma.certidao.update({ where: { id: certidao.id }, data: { status: novoStatus } });
      if (novoStatus === 'VENCIDA') vencidasAtualizadas++;
    }

    const limiares = certidao.diasAviso.filter(d => daysRemaining === d);
    const enviarVencida = daysRemaining < 0;
    const limiaresFiltrados = enviarVencida ? [daysRemaining] : limiares;

    for (const limiar of limiaresFiltrados) {
      const daysKey = daysRemaining < 0 ? null : limiar;
      const jaEnviado = certidao.certidaoAlert.some(a => a.daysRemaining === daysKey && a.sentAt !== null);
      if (jaEnviado) continue;

      try {
        if (daysKey !== null) {
          await prisma.certidaoAlert.upsert({
            where: { certidaoId_daysRemaining: { certidaoId: certidao.id, daysRemaining: daysKey } },
            create: { certidaoId: certidao.id, daysRemaining: daysKey, sentAt: new Date() },
            update: { sentAt: new Date() },
          });
        } else {
          const existing = await prisma.certidaoAlert.findFirst({
            where: { certidaoId: certidao.id, daysRemaining: null, sentAt: { not: null } },
          });
          if (existing) continue;
          await prisma.certidaoAlert.create({ data: { certidaoId: certidao.id, daysRemaining: null, sentAt: new Date() } });
        }
        alertsCreated++;
      } catch { continue; }

      for (const usr of certidao.organization.user) {
        if (!usr.email) continue;
        try {
          await sendEmail(usr.email, `Alerta Certidão: ${certidao.tipo}`, `
            <p>Olá ${usr.name ?? 'Usuário'},</p>
            <p>Certidão ${daysRemaining < 0 ? 'VENCIDA' : `vencendo em ${daysRemaining} dias`}:</p>
            <ul>
              <li>Tipo: ${certidao.tipo}</li>
              <li>Órgão Emissor: ${certidao.orgaoEmissor}</li>
              <li>Vencimento: ${certidao.dataVencimento.toLocaleDateString('pt-BR')}</li>
              <li>Dias restantes: ${daysRemaining}</li>
            </ul>
          `);
          emailsSent++;
        } catch (e) { console.error('Email error:', e.message); }
      }
    }
  }
  console.log(`  Alertas: ${alertsCreated} | Emails: ${emailsSent} | Vencidas: ${vencidasAtualizadas}`);
  return { alertsCreated, emailsSent, vencidasAtualizadas };
}

// ============================================================
// ATA ALERTS
// ============================================================
function generateAlerts({ dataFim, diasAviso, hoje }) {
  const alerts = [];
  const fim = new Date(dataFim); fim.setHours(0, 0, 0, 0);
  const h = new Date(hoje); h.setHours(0, 0, 0, 0);
  const msPerDay = 1000 * 60 * 60 * 24;
  const daysRemaining = Math.round((fim.getTime() - h.getTime()) / msPerDay);

  for (const d of diasAviso) {
    if (daysRemaining === d) alerts.push({ type: 'VENCIMENTO', daysRemaining: d });
  }
  if (daysRemaining < 0) alerts.push({ type: 'VENCIDA', daysRemaining });
  return alerts;
}

async function runAtaAlerts(orgIdFilter = null) {
  console.log('\n=== ATA ALERTS ===');
  const today = new Date();
  const oneYearAhead = new Date(today); oneYearAhead.setDate(oneYearAhead.getDate() + 365);

  const atas = await prisma.ata.findMany({
    where: {
      OR: [
        { status: 'ATIVA', dataFim: { lte: oneYearAhead } },
        { status: 'VENCIDA' },
      ],
      ...(orgIdFilter ? { proposal: { bid: { organizationId: orgIdFilter } } } : {}),
    },
    select: { id: true, dataFim: true, diasAviso: true, status: true, proposal: { select: { bid: { select: { organizationId: true } } } } },
    take: 5000,
  });

  let created = 0;
  for (const ata of atas) {
    const alerts = generateAlerts({ dataFim: ata.dataFim, diasAviso: ata.diasAviso, hoje: today });
    for (const alert of alerts) {
      try {
        await prisma.ataAlert.create({
          data: {
            ataId: ata.id,
            type: alert.type === 'VENCIMENTO' ? 'VENCIMENTO' : 'VENCIDA',
            daysRemaining: alert.daysRemaining,
          },
        });
        created++;
      } catch (err) { /* ignore duplicates */ }
    }
    if (alerts.some(a => a.type === 'VENCIDA') && ata.status !== 'VENCIDA') {
      await prisma.ata.update({ where: { id: ata.id }, data: { status: 'VENCIDA' } });
    }
  }
  console.log(`  Alertas criados: ${created}`);
  return { created };
}

// ============================================================
// MAIN
// ============================================================
const CRONS = {
  'pncp-sync': runPncpSync,
  'certidao-alerts': runCertidaoAlerts,
  'ata-alerts': runAtaAlerts,
  // TODO: adicionar outros crons
};

async function main() {
  const args = process.argv.slice(2);
  const cronName = args[0];
  const orgIdArg = args.find(a => a.startsWith('--orgId='));
  const orgId = orgIdArg ? orgIdArg.split('=')[1] : null;

  if (!cronName || !CRONS[cronName]) {
    console.log('Uso: node scripts/cron-runner.js <cron-name> [--orgId=xxx]');
    console.log('\nCrons disponíveis:');
    for (const name of Object.keys(CRONS)) console.log(`  ${name}`);
    process.exit(1);
  }

  console.log(`\n🚀 Executando cron: ${cronName}${orgId ? ` (orgId=${orgId})` : ''}`);
  const start = Date.now();

  try {
    await CRONS[cronName](orgId);
    console.log(`\n✅ Concluído em ${((Date.now() - start) / 1000).toFixed(1)}s`);
  } catch (err) {
    console.error('\n❌ ERRO:', err.message);
    console.error(err.stack);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();

/**
 * Scan de editais abertos + digest por email — versão local do cron
 * /api/cron/pncp-scan (que depende da Vercel e do PNCP aguentar 27 UFs
 * batendo de IP de datacenter — falhava silenciosamente).
 *
 * Roda dentro do pipeline diário local: busca propostas abertas nas UFs
 * das keywords ativas, cruza com buildNotifications, persiste
 * PncpNotification (upsert idempotente) e envia 1 digest por usuário.
 *
 * Só entra no digest o que tem dataEncerramentoProposta futura (ou sem
 * data — veio da listagem de "recebendo propostas", então está aberto).
 */
import { prisma } from "@/lib/db";
import {
  fetchPncpOpenProposals,
  fetchPncpDelta,
  buildNotifications,
  buildPncpId,
  type PncpContratacao,
} from "@/lib/pncp";
import { sendPncpDigestAlert, type PncpDigestItem } from "@/lib/email";
import { calcScore as calcModalityScore } from "@/lib/modalidades";

const TODAS_UFS = [
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA",
  "PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO",
];

export interface DigestScanResult {
  ufsBuscadas: string[];
  ufsFalhas: string[];
  contratacoes: number;
  matches: number;
  futuras: number;
  inseridas: number;
  digestsEnviados: number;
  erros: string[];
}

export async function runDigestScan(opts: {
  /** UFs explícitas — default: UFs das keywords (ou todas se houver keyword nacional) */
  ufs?: string[];
  /** Inclui delta das últimas 24h além das propostas abertas (default: true) */
  comDelta?: boolean;
  /** ms entre UFs (default 800) */
  pausaMs?: number;
  /** Só envia digest, não persiste (default false — persiste E envia) */
  dryRun?: boolean;
  log?: (msg: string) => void;
} = {}): Promise<DigestScanResult> {
  const log = opts.log ?? (() => {});
  const comDelta = opts.comDelta !== false;
  const pausaMs = opts.pausaMs ?? 800;
  const res: DigestScanResult = {
    ufsBuscadas: [], ufsFalhas: [], contratacoes: 0, matches: 0,
    futuras: 0, inseridas: 0, digestsEnviados: 0, erros: [],
  };

  // Mesma seleção do cron: keywords ativas de orgs TRIAL/ACTIVE
  const allKeywords = await prisma.pncpKeyword.findMany({
    where: { isActive: true, organization: { status: { in: ["TRIAL", "ACTIVE"] } } },
    select: { organizationId: true, keyword: true, uf: true, cidade: true },
  });
  if (allKeywords.length === 0) return res;

  const orgKeywords = new Map<string, Array<{ keyword: string; uf: string | null; cidade: string | null }>>();
  const ufsSet = new Set<string>();
  let temNacional = false;
  for (const kw of allKeywords) {
    const l = orgKeywords.get(kw.organizationId) ?? [];
    l.push({ keyword: kw.keyword, uf: kw.uf, cidade: kw.cidade });
    orgKeywords.set(kw.organizationId, l);
    if (kw.uf) ufsSet.add(kw.uf.toUpperCase()); else temNacional = true;
  }

  // Keyword nacional (uf=null) precisa de cobertura ampla — senão o
  // cliente TRIAL novo não recebe nada fora da UF das outras keywords.
  const ufs = opts.ufs?.length
    ? opts.ufs.map((u) => u.toUpperCase())
    : temNacional ? TODAS_UFS : [...ufsSet];

  const todas: PncpContratacao[] = [];
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  const hoje = new Date();

  for (const uf of ufs) {
    const jobs: Promise<PncpContratacao[]>[] = [fetchPncpOpenProposals(999, uf)];
    if (comDelta) jobs.push(fetchPncpDelta(ontem, hoje, 3, undefined, uf));
    const results = await Promise.allSettled(jobs);
    const lista = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (results.every((r) => r.status === "rejected")) res.ufsFalhas.push(uf);
    res.ufsBuscadas.push(uf);
    todas.push(...lista);
    log(`  ${uf}: ${lista.length} contratações${res.ufsFalhas.includes(uf) ? " ⚠ FALHOU" : ""}`);
    await new Promise((r) => setTimeout(r, pausaMs));
  }

  const seen = new Set<string>();
  const contratacoes = todas.filter((c) => {
    const id = buildPncpId(c.orgaoEntidade.cnpj, c.anoCompra, c.sequencialCompra);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  res.contratacoes = contratacoes.length;

  const notifs = await buildNotifications(contratacoes, orgKeywords, { fetchFiles: false });
  res.matches = notifs.length;

  // Só disputa futura (ou sem data — a listagem já é de "recebendo propostas")
  const agora = new Date();
  const futuras = notifs.filter(
    (n) => !n.dataEncerramentoProposta || n.dataEncerramentoProposta > agora
  );
  res.futuras = futuras.length;
  if (futuras.length === 0) return res;

  const orgIds = [...new Set(futuras.map((n) => n.organizationId))];
  const users = await prisma.user.findMany({
    where: { organizationId: { in: orgIds }, isActive: true },
    select: { id: true, email: true, name: true, organizationId: true },
  });

  const digestByOrg = new Map<string, PncpDigestItem[]>();

  for (const n of futuras) {
    const c = n.contratacao;
    const { score, tags, familia } = calcModalityScore({
      valorEstimado:            c.valorTotalEstimado ?? null,
      dataEncerramentoProposta: n.dataEncerramentoProposta,
      uf:                       n.uf,
      objeto:                   c.objetoCompra ?? "",
      modalidadeCodigo:         c.modalidadeId ?? null,
      modalidade:               c.modalidadeNome ?? null,
      modalidadeNome:           c.modalidadeNome ?? null,
    });

    if (!opts.dryRun) {
      try {
        const created = await prisma.pncpNotification.upsert({
          where: {
            organizationId_pncpId: { organizationId: n.organizationId, pncpId: n.pncpId },
          },
          create: {
            organizationId: n.organizationId, keyword: n.keyword, pncpId: n.pncpId,
            orgaoNome: c.orgaoEntidade.razaoSocial ?? "Órgão não informado",
            orgaoCnpj: c.orgaoEntidade.cnpj, objeto: c.objetoCompra ?? "",
            valorEstimado: c.valorTotalEstimado ?? null, uf: n.uf, cidade: n.cidade,
            dataPublicacao: new Date(c.dataPublicacaoPncp),
            dataEncerramentoProposta: n.dataEncerramentoProposta,
            urlEdital: n.urlArquivo, pncpUrl: n.pncpUrl,
            linkSistemaOrigem: c.linkSistemaOrigem ?? null,
            modalidade: c.modalidadeNome ?? null,
            modalidadeCodigo: c.modalidadeId ?? null,
            modalidadeNome: c.modalidadeNome ?? null,
            score, tags,
          },
          update: {},
        });
        if (Date.now() - created.createdAt.getTime() >= 5_000) continue; // já existia
        res.inseridas++;
      } catch (e) {
        res.erros.push(`notify ${n.pncpId}: ${(e as Error).message?.slice(0, 120)}`);
        continue;
      }
    } else {
      res.inseridas++;
    }

    const list = digestByOrg.get(n.organizationId) ?? [];
    list.push({
      keyword: n.keyword, objeto: c.objetoCompra ?? "",
      orgao: c.orgaoEntidade.razaoSocial ?? "", uf: n.uf,
      valor: c.valorTotalEstimado ?? null,
      dataPublicacao: new Date(c.dataPublicacaoPncp),
      pncpUrl: n.pncpUrl, score, tags, familia,
      modalidadeNome: c.modalidadeNome ?? null,
      linkSistemaOrigem: c.linkSistemaOrigem ?? null,
    });
    digestByOrg.set(n.organizationId, list);
  }

  if (opts.dryRun) return res;

  // Supressão global: opt-out/bounce/complaint não recebe digest — o digest
  // é o email mais frequente do produto, mandar pra quem descadastrou é o
  // caminho mais curto pra spam complaint no domínio principal.
  const { loadSuppressedEmails } = await import("@/lib/email-suppression");
  const suppressed = await loadSuppressedEmails();

  // Status de trial por org — a faixa "seu teste termina em X dias"
  // precisa saber quanto falta.
  const trialOrgs = await prisma.organization.findMany({
    where: { id: { in: [...digestByOrg.keys()] }, status: "TRIAL", trialEndsAt: { not: null } },
    select: { id: true, trialEndsAt: true },
  });
  const trialDays = new Map(
    trialOrgs.map((o) => [
      o.id,
      Math.max(0, Math.ceil(((o.trialEndsAt as Date).getTime() - Date.now()) / 86_400_000)),
    ])
  );

  for (const [orgId, items] of digestByOrg) {
    for (const u of users.filter((x) => x.organizationId === orgId)) {
      if (suppressed.has(u.email.toLowerCase())) continue;
      try {
        const daysLeft = trialDays.get(orgId);
        await sendPncpDigestAlert(u.email, u.name ?? "usuário", items,
          daysLeft != null ? { trialDaysLeft: daysLeft } : undefined);
        res.digestsEnviados++;
        log(`  digest → ${u.email} (${items.length} itens)`);
      } catch (e) {
        res.erros.push(`digest ${u.email}: ${(e as Error).message?.slice(0, 120)}`);
      }
    }
  }

  return res;
}

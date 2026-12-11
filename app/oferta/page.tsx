import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import Link from "next/link";
import { parseOfertaToken } from "@/lib/oferta-token";
import { matchesKeywordWord } from "@/lib/pncp";
import { createMagicSession } from "@/lib/magic-link";
import { trackFunnelEvent } from "@/lib/funnel-db";
import { WA_NUMBER_KEY } from "@/lib/whatsapp-settings";
import { OfertaCountdown } from "./countdown";

export const dynamic = "force-dynamic";

const BG = "#033872";
const PANEL = "#02264b";
const PANEL2 = "#011d3a";
const LINE = "rgba(255,255,255,0.08)";
const INK = "#e8ecf4";
const MUTED = "#8a93a8";
const ACTION = "#f07a0a";
const VERD = "#38d9a9";

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); // combining diacritics

const fmtBRL = (v?: number | null) =>
  v == null
    ? ""
    : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

const fmtDate = (d?: Date | null) =>
  d ? new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "";

async function waNumber(): Promise<string> {
  const s = await prisma.appSettings
    .findFirst({ where: { key: WA_NUMBER_KEY, organizationId: null }, select: { value: true } })
    .catch(() => null);
  return (s?.value || process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "").replace(/\D/g, "");
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen" style={{ background: BG, color: INK }}>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div className="flex items-center gap-2 mb-8">
          <span className="text-[15px] font-bold tracking-tight">Licite<span style={{ color: ACTION }}>Agora</span></span>
        </div>
        {children}
        <p className="text-[11px] mt-10" style={{ color: MUTED }}>
          LiciteAgora · dados públicos do PNCP · <Link href="/privacidade" className="underline">Privacidade</Link>
        </p>
      </div>
    </div>
  );
}

function Card({ children, highlight }: { children: React.ReactNode; highlight?: boolean }) {
  return (
    <div
      className="rounded-xl p-5 mb-4"
      style={{ background: highlight ? PANEL2 : PANEL, border: `1px solid ${LINE}` }}
    >
      {children}
    </div>
  );
}

export default async function OfertaPage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}) {
  const { t } = await searchParams;
  const email = parseOfertaToken(t);

  if (!email) {
    return (
      <Shell>
        <Card>
          <h1 className="text-lg font-bold mb-2">Link inválido</h1>
          <p style={{ color: MUTED }}>
            Este link não é válido ou foi gerado para outro email. Acesse{" "}
            <Link href="/" className="underline" style={{ color: INK }}>liciteagora.com.br</Link>.
          </p>
        </Card>
      </Shell>
    );
  }

  // @@unique([email, organizationId]) — o mesmo email pode ter conta em mais
  // de uma org; a mais recente é a que recebeu o lifecycle.
  const user = await prisma.user.findFirst({
    where: { email, isActive: true, organizationId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, email: true, organizationId: true },
  });
  const org = user?.organizationId
    ? await prisma.organization.findUnique({
        where: { id: user.organizationId },
        select: {
          id: true, name: true, status: true, plan: true,
          trialEndsAt: true, onboardingOrgao: true, onboardingUf: true,
        },
      })
    : null;

  if (!user || !org) {
    return (
      <Shell>
        <Card>
          <h1 className="text-lg font-bold mb-2">Conta não encontrada</h1>
          <p style={{ color: MUTED }}>
            Não encontramos uma conta ativa para este link. Se você já é cliente,
            acesse <Link href="/login" className="underline" style={{ color: INK }}>/login</Link>.
          </p>
        </Card>
      </Shell>
    );
  }

  const now = new Date();
  const trialActive =
    org.status === "TRIAL" && (!org.trialEndsAt || org.trialEndsAt.getTime() > now.getTime());

  // ── Assinante ativo: a página vira atalho pro produto ──
  if (org.status === "ACTIVE") {
    trackFunnelEvent({
      stage: "retention", event: "oferta:view", organizationId: org.id,
      email, data: { state: "active" },
    }).catch(() => {});
    redirect("/alerts");
  }

  // ── Trial vencido: os dados morreram — o clique vira conversa no WhatsApp ──
  if (!trialActive) {
    trackFunnelEvent({
      stage: "retention", event: "oferta:expired_click", organizationId: org.id,
      email, data: { org: org.name },
    }).catch(() => {});

    const num = await waNumber();
    if (num) {
      const msg =
        `Olá! Vi os dados do meu nicho no email do LiciteAgora, mas meu teste ` +
        `de 7 dias acabou e eles sumiram. Quero voltar a acompanhar. (${org.name})`;
      redirect(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`);
    }

    // Sem número de WhatsApp configurado: fallback honesto com CTA de plano.
    const magic = await createMagicSession(user.email).catch(() => null);
    const planUrl = magic ? magic("/config/plan") : "/config/plan";
    return (
      <Shell>
        <Card highlight>
          <h1 className="text-xl font-bold mb-2">Seu período de teste encerrou</h1>
          <p className="mb-3" style={{ color: MUTED }}>
            Os dados do seu nicho que você viu no email não ficam mais disponíveis
            sem um plano ativo. Reative para continuar recebendo alertas e
            inteligência de mercado.
          </p>
          <a
            href={planUrl}
            className="inline-block rounded-lg px-5 py-3 text-sm font-bold"
            style={{ background: ACTION, color: "#fff" }}
          >
            Reativar meu acesso — R$ 197/mês →
          </a>
        </Card>
      </Shell>
    );
  }

  // ── Trial ativo: dados reais do nicho + countdown vivo ──
  trackFunnelEvent({
    stage: "retention", event: "oferta:view", organizationId: org.id,
    email, data: { state: "trial" },
  }).catch(() => {});

  const keywords = await prisma.pncpKeyword.findMany({
    where: { organizationId: org.id, isActive: true },
    select: { keyword: true, uf: true },
    take: 20,
  });
  const kwNorms = keywords.map((k) => norm(k.keyword)).filter(Boolean);

  // UF única em todas as keywords → restringe a busca (mesma lógica do radar).
  const ufs = [...new Set(keywords.map((k) => k.uf).filter((u): u is string => !!u))];
  const ufFilter = ufs.length === 1 ? ufs[0] : null;

  // Contratos/empenhos recentes do acervo PNCP que casam as keywords da org.
  let contracts: Array<{
    nomeFornecedor: string | null; nomeOrgao: string | null; ufOrgao: string | null;
    municipioOrgao: string | null; objeto: string | null; valorGlobal: number | null;
    dataPublicacao: Date; numeroContratoEmpenho: string | null; urlContrato: string | null;
  }> = [];
  if (kwNorms.length > 0) {
    const since = new Date(now.getTime() - 60 * 86400000);
    const rows = await prisma.pncpContratoCache.findMany({
      where: {
        dataPublicacao: { gte: since },
        valorGlobal: { gt: 0 },
        nomeFornecedor: { not: null },
        ...(ufFilter ? { ufOrgao: ufFilter } : {}),
      },
      orderBy: { dataPublicacao: "desc" },
      take: 500,
      select: {
        nomeFornecedor: true, nomeOrgao: true, ufOrgao: true, municipioOrgao: true,
        objeto: true, valorGlobal: true, dataPublicacao: true,
        numeroContratoEmpenho: true, urlContrato: true,
      },
    });
    contracts = rows
      .filter((c) => {
        const texto = norm(`${c.objeto ?? ""} ${c.nomeFornecedor ?? ""}`);
        return kwNorms.some((kw) => matchesKeywordWord(texto, kw));
      })
      .slice(0, 8);
  }

  // Editais abertos monitorados pela org (os que fecham mais cedo primeiro).
  const opps = await prisma.pncpNotification.findMany({
    where: {
      organizationId: org.id,
      OR: [
        { dataEncerramentoProposta: { gte: now } },
        { dataEncerramentoProposta: null },
      ],
    },
    orderBy: { dataEncerramentoProposta: "asc" },
    take: 5,
    select: {
      orgaoNome: true, objeto: true, valorEstimado: true, uf: true,
      dataEncerramentoProposta: true,
    },
  });

  const magic = await createMagicSession(user.email).catch(() => null);
  const alertsUrl = magic ? magic("/alerts") : "/alerts";
  const planUrl = magic ? magic("/config/plan") : "/config/plan";
  const orgaoLabel = org.onboardingOrgao || org.name;

  return (
    <Shell>
      <h1 className="text-2xl font-bold mb-1">
        Quem está ganhando no seu nicho
      </h1>
      <p className="mb-5" style={{ color: MUTED }}>
        Dados reais do PNCP para {orgaoLabel}
        {org.onboardingUf ? ` · ${org.onboardingUf}` : ""} — atualizados agora.
      </p>

      {org.trialEndsAt && (
        <Card highlight>
          <p className="text-[12px] mb-1" style={{ color: MUTED }}>
            Seu acesso completo a estes dados e aos alertas termina em:
          </p>
          <OfertaCountdown trialEndsAt={org.trialEndsAt.toISOString()} />
          <p className="text-[12px] mt-2" style={{ color: MUTED }}>
            Passou disso, os dados somem — mas seu histórico de oportunidades
            continua salvo se você assinar.
          </p>
        </Card>
      )}

      {contracts.length > 0 && (
        <Card>
          <h2 className="text-[13px] font-bold uppercase tracking-wide mb-3" style={{ color: VERD }}>
            Contratos e empenhos recentes ({contracts.length})
          </h2>
          <div className="space-y-3">
            {contracts.map((c, i) => (
              <div key={i} style={{ borderTop: i === 0 ? "none" : `1px solid ${LINE}`, paddingTop: i === 0 ? 0 : "10px" }}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13px] font-semibold">{c.nomeFornecedor}</span>
                  <span className="text-[14px] font-bold whitespace-nowrap" style={{ color: VERD }}>
                    {fmtBRL(c.valorGlobal)}
                  </span>
                </div>
                <div className="text-[12px] mt-0.5" style={{ color: MUTED }}>
                  ganhou com {c.nomeOrgao}
                  {c.ufOrgao ? ` · ${c.ufOrgao}` : ""}
                  {c.municipioOrgao ? `/${c.municipioOrgao}` : ""}
                  {" · "}{fmtDate(c.dataPublicacao)}
                  {c.numeroContratoEmpenho ? ` · emp. ${c.numeroContratoEmpenho}` : ""}
                </div>
                <div className="text-[12px] mt-1" style={{ color: INK }}>
                  {(c.objeto ?? "").slice(0, 140)}{(c.objeto ?? "").length > 140 ? "…" : ""}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {opps.length > 0 && (
        <Card>
          <h2 className="text-[13px] font-bold uppercase tracking-wide mb-3" style={{ color: ACTION }}>
            Editais abertos no seu radar ({opps.length})
          </h2>
          <div className="space-y-3">
            {opps.map((o, i) => (
              <div key={i} style={{ borderTop: i === 0 ? "none" : `1px solid ${LINE}`, paddingTop: i === 0 ? 0 : "10px" }}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13px] font-semibold">{o.orgaoNome}{o.uf ? ` · ${o.uf}` : ""}</span>
                  <span className="text-[13px] font-bold whitespace-nowrap" style={{ color: ACTION }}>
                    {fmtBRL(o.valorEstimado)}
                  </span>
                </div>
                <div className="text-[12px] mt-0.5" style={{ color: MUTED }}>
                  {o.objeto.slice(0, 120)}{o.objeto.length > 120 ? "…" : ""}
                </div>
                <div className="text-[11px] mt-1" style={{ color: MUTED }}>
                  {o.dataEncerramentoProposta
                    ? `propostas até ${fmtDate(o.dataEncerramentoProposta)}`
                    : "prazo não informado"}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {contracts.length === 0 && opps.length === 0 && (
        <Card>
          <p style={{ color: MUTED }}>
            Ainda estamos reunindo dados do seu nicho. Complete suas palavras-chave
            em <Link href={alertsUrl} className="underline" style={{ color: INK }}>Configurar alertas</Link>{" "}
            para personalizar este painel.
          </p>
        </Card>
      )}

      <Card highlight>
        <h2 className="text-[15px] font-bold mb-2">Continue acompanhando depois do teste</h2>
        <p className="text-[13px] mb-4" style={{ color: MUTED }}>
          Com o plano Profissional (R$ 197/mês) você mantém acesso a estes dados,
          recebe os editais em tempo real e roda análises de IA ilimitadas no seu
          fluxo de propostas.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href={planUrl}
            className="inline-block rounded-lg px-5 py-3 text-sm font-bold"
            style={{ background: ACTION, color: "#fff" }}
          >
            Assinar — R$ 197/mês →
          </a>
          <a
            href={alertsUrl}
            className="inline-block rounded-lg px-5 py-3 text-sm font-semibold"
            style={{ border: `1px solid ${LINE}`, color: INK }}
          >
            Ver meu radar →
          </a>
        </div>
      </Card>
    </Shell>
  );
}

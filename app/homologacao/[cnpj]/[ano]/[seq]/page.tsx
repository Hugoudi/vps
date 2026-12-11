import { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { prisma } from "@/lib/db";
import {
  Building2, MapPin, Calendar, FileText, Package,
  Download, CheckCircle2,
  Mail, Phone, Briefcase, Tag, ClipboardList, Hash,
  TrendingUp, Scale, Clock, Landmark, MapPinned,
  User, Award,
} from "lucide-react";
import { ImportarBtn } from "./ImportarBtn";
import { FunnelTracker } from "./FunnelTracker";
import { SignupLink } from "./SignupLink";

type Params = { cnpj: string; ano: string; seq: string };

// ── helpers ────────────────────────────────────────────────────────────────────

function fmtCnpj(s?: string | null) {
  if (!s) return "—";
  return s.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}

function fmtCurrency(v?: number | null) {
  if (v == null || Number.isNaN(v)) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(v);
}

function fmtDate(s?: string | Date | null) {
  if (!s) return "—";
  const d = typeof s === "string" ? new Date(s) : s;
  return d.toLocaleDateString("pt-BR");
}

function fmtNumber(n?: number | null) {
  if (n == null) return "—";
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

// ── data fetching ──────────────────────────────────────────────────────────────

// React.cache: generateMetadata + page chamam fetchData — sem isso todas as
// queries (PNCP + Prisma) rodariam duas vezes por request.
const fetchData = cache(async function fetchData(cnpj: string, ano: string, seq: string) {
  const seqNum = parseInt(seq, 10);

  // 1. Tenta primeiro no cache local (dados enriquecidos)
  let cache: any = null;
  try {
    const ctrl = `${cnpj}-2-${String(seqNum).padStart(6, "0")}/${ano}`;
    cache = await prisma.pncpContratoCache.findUnique({
      where: { numeroControlePNCP: ctrl },
    });
  } catch {
    // Silencia erro de banco de dados na Vercel
    cache = null;
  }

  // 2. Busca na API do PNCP para complementar (com timeout: se o PNCP estiver
  // lento/fora, cai no catch e usa o cache local como fallback)
  let contratoRes: Response | null = null;
  let arquivosRes: Response | null = null;
  try {
    [contratoRes, arquivosRes] = await Promise.all([
      fetch(`https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/contratos/${ano}/${seqNum}`, {
        headers: { Accept: "application/json" },
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(10_000),
      }),
      fetch(`https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/contratos/${ano}/${seqNum}/arquivos`, {
        headers: { Accept: "application/json" },
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(10_000),
      }),
    ]);
  } catch {
    contratoRes = null;
    arquivosRes = null;
  }

  let contrato: any = null;
  let arquivos: any[] = [];

  if (contratoRes?.ok) {
    contrato = await contratoRes.json();
  }
  if (arquivosRes?.ok && arquivosRes.status !== 204) {
    try {
      arquivos = await arquivosRes.json();
    } catch {
      arquivos = [];
    }
  }

  // Se API falhou mas temos cache, usa cache como fallback
  if (!contrato && cache) {
    contrato = {
      nomeRazaoSocialFornecedor: cache.nomeFornecedor,
      niFornecedor: cache.cnpjFornecedor,
      orgaoEntidade: { razaoSocial: cache.nomeOrgao, cnpj: cache.cnpjOrgao, ufSigla: cache.ufOrgao },
      unidadeOrgao: { nomeUnidade: null, municipioNome: cache.municipioOrgao, ufSigla: cache.ufOrgao },
      objetoContrato: cache.objeto,
      valorGlobal: cache.valorGlobal,
      numeroContratoEmpenho: cache.numeroContratoEmpenho,
      processo: cache.processo,
      tipoContrato: { nome: cache.tipoContratoNome },
      dataAssinatura: null,
      dataVigenciaInicio: cache.dataVigenciaInicio,
      dataVigenciaFim: cache.dataVigenciaFim,
      dataPublicacaoPncp: cache.dataPublicacao,
      numeroControlePncpCompra: cache.numeroControlePncpCompra,
    };
  }

  if (!contrato) return null;

  // 3. Busca itens da compra via API (se houver compra associada)
  let itensApi: any[] | null = null;
  const compraKey = contrato.numeroControlePncpCompra ?? cache?.numeroControlePncpCompra;
  if (compraKey) {
    const m = compraKey.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
    if (m) {
      try {
        const res = await fetch(
          `https://pncp.gov.br/api/pncp/v1/orgaos/${m[1]}/compras/${m[3]}/${parseInt(m[2], 10)}/itens`,
          { headers: { Accept: "application/json" }, next: { revalidate: 3600 }, signal: AbortSignal.timeout(10_000) },
        );
        if (res.ok) {
          const d = await res.json();
          itensApi = Array.isArray(d) ? d : (d?.data ?? []);
        }
      } catch {
        // silencia
      }
    }
  }

  // 4a/4b/4c/4d — independentes entre si: rodam em paralelo (antes era
  // sequencial, cada falha lenta somava no tempo total da página).
  const fornCnpj = contrato.niFornecedor ?? cache?.cnpjFornecedor;
  const orgCnpjQuery = contrato.orgaoEntidade?.cnpj ?? cache?.cnpjOrgao ?? cnpj;
  const _objeto = contrato.objetoContrato ?? cache?.objeto ?? null;
  const _valorGlobal = contrato.valorGlobal ?? cache?.valorGlobal ?? 0;

  const [historicoFornecedor, recorrentesOrgao, benchmark, fornecedorExtra] = await Promise.all([
    // 4a. Histórico de contratos do mesmo fornecedor
    (async () => {
      if (!fornCnpj) return [];
      try {
        return await prisma.pncpContratoCache.findMany({
          where: {
            cnpjFornecedor: fornCnpj,
            numeroControlePNCP: { not: cache?.numeroControlePNCP ?? undefined },
          },
          orderBy: { dataPublicacao: "desc" },
          take: 10,
          select: {
            numeroControlePNCP: true,
            dataPublicacao: true,
            nomeOrgao: true,
            ufOrgao: true,
            valorGlobal: true,
            objeto: true,
            numeroContratoEmpenho: true,
          },
        });
      } catch {
        return [];
      }
    })(),

    // 4b. Vencedores recorrentes do mesmo órgão
    (async () => {
      if (!orgCnpjQuery) return [];
      try {
        const rows = await prisma.pncpContratoCache.groupBy({
          by: ["cnpjFornecedor", "nomeFornecedor"],
          where: {
            cnpjOrgao: orgCnpjQuery,
            cnpjFornecedor: { not: null },
          },
          _count: { cnpjFornecedor: true },
          _sum: { valorGlobal: true },
          orderBy: { _count: { cnpjFornecedor: "desc" } },
          take: 6,
        });
        const out: any[] = [];
        for (const r of rows) {
          if (!r.cnpjFornecedor) continue;
          const ultimo = await prisma.pncpContratoCache.findFirst({
            where: { cnpjOrgao: orgCnpjQuery, cnpjFornecedor: r.cnpjFornecedor },
            orderBy: { dataPublicacao: "desc" },
            select: { dataPublicacao: true, emailFornecedor: true, cnaeDescricaoFornecedor: true },
          });
          out.push({
            cnpj: r.cnpjFornecedor,
            nome: r.nomeFornecedor ?? "Empresa",
            totalContratos: r._count.cnpjFornecedor,
            valorTotal: r._sum.valorGlobal ?? 0,
            ultimoContrato: ultimo?.dataPublicacao ?? null,
            email: ultimo?.emailFornecedor ?? null,
            cnaeDescricao: ultimo?.cnaeDescricaoFornecedor ?? null,
          });
        }
        return out;
      } catch {
        return [];
      }
    })(),

    // 4c. Benchmark de preço — limitado aos últimos 180 dias para usar o
    // índice de dataPublicacao em vez de varrer a tabela inteira.
    (async () => {
      if (!_objeto || _valorGlobal <= 0) return [];
      try {
        const palavras = _objeto.split(/\s+/).filter((w: string) => w.length > 4).slice(0, 3);
        if (palavras.length === 0) return [];
        const desde = new Date(Date.now() - 180 * 86400000);
        return await prisma.pncpContratoCache.findMany({
          where: {
            numeroControlePNCP: { not: cache?.numeroControlePNCP ?? undefined },
            valorGlobal: { gt: 0 },
            dataPublicacao: { gte: desde },
            AND: palavras.map((p: string) => ({ objeto: { contains: p, mode: "insensitive" } })),
          },
          orderBy: { dataPublicacao: "desc" },
          take: 8,
          select: {
            numeroControlePNCP: true,
            dataPublicacao: true,
            nomeOrgao: true,
            ufOrgao: true,
            valorGlobal: true,
            objeto: true,
            nomeFornecedor: true,
          },
        });
      } catch {
        return [];
      }
    })(),

    // 4d. Dados do fornecedor (cnpj.ws)
    //     revalidate: 3600 — cache de 1h para não armazenar respostas ruins por 24h
    (async () => {
      if (!fornCnpj) return null;
      try {
        const res = await fetch(`https://publica.cnpj.ws/cnpj/${fornCnpj.replace(/\D/g, "")}`, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
          next: { revalidate: 3600 },
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.estabelecimento) return json;
        }
      } catch {
        // silencia
      }
      return null;
    })(),
  ]) as [any[], any[], any[], any];

  // Salva de volta no cache os dados que vieram do cnpj.ws e estavam faltando
  if (cache && fornecedorExtra?.estabelecimento) {
    const est = fornecedorExtra.estabelecimento;
    const updateData: Record<string, unknown> = {};
    if (!cache.emailFornecedor        && est.email)                          updateData.emailFornecedor         = est.email;
    if (!cache.cnaeFornecedor         && est.atividade_principal?.id)        updateData.cnaeFornecedor          = est.atividade_principal.id;
    if (!cache.cnaeDescricaoFornecedor && est.atividade_principal?.descricao) updateData.cnaeDescricaoFornecedor = est.atividade_principal.descricao;
    if (!cache.nomeFantasiaFornecedor  && est.nome_fantasia)                  updateData.nomeFantasiaFornecedor  = est.nome_fantasia;
    if (!cache.porteFornecedor         && fornecedorExtra.porte?.descricao)   updateData.porteFornecedor         = fornecedorExtra.porte.descricao;
    if (Object.keys(updateData).length > 0) {
      updateData.enrichedAt = new Date();
      prisma.pncpContratoCache.update({ where: { id: cache.id }, data: updateData }).catch(() => {});
    }
  }

  return { contrato, arquivos, cache, itensApi, fornecedorExtra, historicoFornecedor, recorrentesOrgao, benchmark };
});

// ── metadata ──────────────────────────────────────────────────────────────────

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { cnpj, ano, seq } = await params as any;
  const data = await fetchData(cnpj, ano, seq);
  if (!data) return { title: "Contrato | LiciteAgora" };
  const nome = data.contrato.nomeRazaoSocialFornecedor ?? "Empresa";
  const num = data.contrato.numeroContratoEmpenho ?? `${seq}/${ano}`;
  return {
    title: `${nome} | Contrato ${num} | LiciteAgora`,
    description: `${nome} foi homologada no contrato ${num}. Valor: ${fmtCurrency(data.contrato.valorGlobal)}. Veja todos os detalhes no LiciteAgora.`,
    openGraph: {
      title: `${nome} venceu um contrato público!`,
      description: data.contrato.objetoContrato ?? "Contrato público homologado",
    },
  };
}

// ── tokens navy (mesmo padrão de /convite e /welcome) ─────────────────────────

const BG    = "#033872";  // fundo oficial da logo — página usa a mesma cor
const PANEL = "#02264b";  // superfície de cards
const INK   = "#e8ecf4";  // texto principal
const MUTED = "#8a93a8";  // texto secundário

// ── componentes auxiliares ────────────────────────────────────────────────────

function InfoCard({ label, value, mono = false, icon }: { label: string; value: React.ReactNode; mono?: boolean; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide" style={{ color: MUTED }}>
        {icon}
        {label}
      </span>
      <span className={`text-sm ${mono ? "font-mono" : "font-medium"}`} style={{ color: INK }}>{value || "—"}</span>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 p-6" style={{ background: PANEL }}>
      <div className="flex items-center gap-2 mb-4 pb-3 border-b border-white/5">
        {icon}
        <h2 className="text-base font-semibold" style={{ color: INK }}>{title}</h2>
      </div>
      {children}
    </div>
  );
}

function Badge({ children, color = "blue" }: { children: React.ReactNode; color?: "blue" | "green" | "purple" | "orange" | "indigo" | "red" }) {
  const map: Record<string, string> = {
    blue:   "bg-blue-500/10 text-blue-300 border-blue-400/30",
    green:  "bg-[#38d9a9]/10 text-[#38d9a9] border-[#38d9a9]/30",
    purple: "bg-purple-500/10 text-purple-300 border-purple-400/30",
    orange: "bg-[#f07a0a]/10 text-[#f07a0a] border-[#f07a0a]/30",
    indigo: "bg-indigo-500/10 text-indigo-300 border-indigo-400/30",
    red:    "bg-red-500/10 text-red-300 border-red-400/30",
  };
  return (
    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${map[color]}`}>
      {children}
    </span>
  );
}

// ── page ──────────────────────────────────────────────────────────────────────

export default async function HomologacaoPage({ params }: { params: Params }) {
  const { cnpj, ano, seq } = await params as any;
  const data = await fetchData(cnpj, ano, seq);
  if (!data) notFound();

  const { contrato, arquivos, cache, itensApi, fornecedorExtra, historicoFornecedor, recorrentesOrgao, benchmark } = data;

  // ── cálculos de vigência ──
  const dataVigFim    = contrato.dataVigenciaFim ?? cache?.pdfVigenciaFim ?? null;
  const hoje = new Date();
  const vigenciaFim = dataVigFim
    ? (typeof dataVigFim === "string" && dataVigFim.includes("/")
      ? new Date(dataVigFim.split("/").reverse().join("-"))
      : new Date(dataVigFim))
    : null;
  const diasRestantes = vigenciaFim
    ? Math.ceil((vigenciaFim.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24))
    : null;

  // ── dados normalizados ────────────────────────────────────────────────────────

  const fornNome      = contrato.nomeRazaoSocialFornecedor ?? cache?.nomeFornecedor ?? "Empresa";
  const fornCnpj      = contrato.niFornecedor ?? cache?.cnpjFornecedor ?? null;
  const fornFantasia  = fornecedorExtra?.estabelecimento?.nome_fantasia ?? cache?.nomeFantasiaFornecedor ?? null;
  const fornEmail     = cache?.emailFornecedor ?? fornecedorExtra?.estabelecimento?.email ?? null;
  const fornEmailPdf  = cache?.pdfEmailExtraido ?? null;
  const fornTel       = cache?.telefoneFornecedor ?? null;
  const fornPorte     = cache?.porteFornecedor ?? fornecedorExtra?.porte?.descricao ?? null;
  const fornCnae      = cache?.cnaeFornecedor ?? fornecedorExtra?.estabelecimento?.atividade_principal?.id ?? null;
  const fornCnaeDesc  = cache?.cnaeDescricaoFornecedor ?? fornecedorExtra?.estabelecimento?.atividade_principal?.descricao ?? null;
  const fornEndereco  = fornecedorExtra?.estabelecimento
    ? `${fornecedorExtra.estabelecimento.tipo_logradouro ?? ""} ${fornecedorExtra.estabelecimento.logradouro ?? ""}, ${fornecedorExtra.estabelecimento.numero ?? ""} — ${fornecedorExtra.estabelecimento.bairro ?? ""}, ${fornecedorExtra.estabelecimento.cidade?.nome ?? ""} — ${fornecedorExtra.estabelecimento.estado?.sigla ?? ""}`
    : null;

  const orgNome       = contrato.orgaoEntidade?.razaoSocial ?? contrato.unidadeOrgao?.nomeUnidade ?? cache?.nomeOrgao ?? "Órgão público";
  const orgCnpj       = contrato.orgaoEntidade?.cnpj ?? cache?.cnpjOrgao ?? cnpj;
  const orgUf         = contrato.orgaoEntidade?.ufSigla ?? contrato.unidadeOrgao?.ufSigla ?? cache?.ufOrgao ?? null;
  const orgMun        = contrato.unidadeOrgao?.municipioNome ?? cache?.municipioOrgao ?? null;
  const orgUnidade    = contrato.unidadeOrgao?.nomeUnidade ?? null;

  const valorGlobal   = contrato.valorGlobal ?? cache?.valorGlobal ?? 0;
  const objeto        = contrato.objetoContrato ?? cache?.objeto ?? null;
  const numContrato   = contrato.numeroContratoEmpenho ?? cache?.pdfNumeroDocumento ?? null;
  const processo      = contrato.processo ?? null;
  const tipoNome      = contrato.tipoContrato?.nome ?? cache?.tipoContratoNome ?? null;
  const pdfTipo       = cache?.pdfTipoDocumento ?? null;
  const dataAssin     = contrato.dataAssinatura ?? null;
  const dataVigIni    = contrato.dataVigenciaInicio ?? cache?.pdfVigenciaInicio ?? null;
  const dataPub       = contrato.dataPublicacaoPncp ?? cache?.dataPublicacao ?? null;
  const compraKey     = contrato.numeroControlePncpCompra ?? cache?.numeroControlePncpCompra ?? null;

  const itens         = cache?.itensCompra ?? itensApi ?? [];
  const totalItens    = cache?.totalItensCompra ?? (Array.isArray(itens) ? itens.length : 0);

  const liciteagoraUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";

  return (
    <div className="min-h-screen" style={{ background: BG, color: INK }}>

      {/* ── Header ── */}
      <header className="border-b border-white/10 sticky top-0 z-50" style={{ background: BG }}>
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-center">
          <Link href={liciteagoraUrl} className="flex items-center gap-2">
            <Image
              src="/logo_oficial.png"
              alt="LiciteAgora"
              width={200}
              height={48}
              className="h-12 w-auto object-contain"
              priority
            />
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        {/* ── Tracking de Funil (invisível) ── */}
        <FunnelTracker
          orgao={orgNome}
          uf={orgUf}
          cnpjOrgao={cache?.cnpjOrgao}
          cnpjFornecedor={fornCnpj}
          valor={cache?.valorGlobal || contrato.valorGlobal}
          pncp={cache?.numeroControlePNCP}
          compraKey={compraKey}
          diasRestantes={diasRestantes}
        />

        {/* ── Hero: Documento Público ── */}
        <div className="rounded-2xl border border-white/10 p-6 md:p-8" style={{ background: PANEL }}>
          <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
            <div className="rounded-xl p-3 shrink-0 bg-white/5">
              <Landmark className="w-8 h-8" style={{ color: "#38d9a9" }} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap gap-2 mb-2">
                {tipoNome && <Badge color="blue">{tipoNome}</Badge>}
                {pdfTipo && <Badge color="indigo">{pdfTipo}</Badge>}
                {orgUf && (
                  <Badge color="green">
                    <MapPin className="w-3 h-3 inline mr-0.5" />
                    {orgMun ? `${orgMun} / ${orgUf}` : orgUf}
                  </Badge>
                )}
              </div>
              <h1 className="text-2xl md:text-3xl font-bold leading-tight mb-1 break-words" style={{ color: INK }}>
                {fornNome}
              </h1>
              {fornCnpj && (
                <p className="font-mono text-sm" style={{ color: MUTED }}>{fmtCnpj(fornCnpj)}</p>
              )}
            </div>
            <div className="text-left md:text-right shrink-0 mt-4 md:mt-0 flex flex-col items-start md:items-end gap-3">
              <div>
                <p className="text-xs mb-1 uppercase tracking-wide" style={{ color: MUTED }}>Valor contratado</p>
                <p className="text-3xl font-bold" style={{ color: "#38d9a9" }}>{fmtCurrency(valorGlobal)}</p>
                {totalItens > 0 && (
                  <p className="text-xs mt-1" style={{ color: MUTED }}>{totalItens} itens contratados</p>
                )}
              </div>
              {/* ── CTA PRINCIPAL (topo) ── */}
              <SignupLink
                baseUrl={liciteagoraUrl}
                orgao={orgNome}
                uf={orgUf}
                cnpjOrgao={cache?.cnpjOrgao}
                cnpjFornecedor={fornCnpj}
                valor={cache?.valorGlobal || contrato.valorGlobal}
                pncp={cache?.numeroControlePNCP}
                compraKey={compraKey}
                vigenciaFim={cache?.pdfVigenciaFim || contrato?.dataVigenciaFim || null}
                objeto={cache?.objeto || contrato?.objetoContrato || null}
                nomeForn={fornNome}
                emailForn={fornEmail || fornEmailPdf || null}
                telForn={fornTel || null}
                cnaeForn={fornCnaeDesc || null}
                utmSource="homologacao"
                utmCampaign="alerta_orgao_top"
              >
                <span className="hidden sm:inline">Receber alertas de {orgNome}</span>
                <span className="sm:hidden">Receber alertas</span>
              </SignupLink>
            </div>
          </div>
          <div className="mt-4 pt-4 border-t border-white/5 flex flex-wrap gap-3 text-xs" style={{ color: MUTED }}>
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3 h-3" /> Contrato público homologado no PNCP
            </span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Publicado em {fmtDate(dataPub)}
            </span>
            <span className="inline-flex items-center gap-1" style={{ color: "#6b7394" }}>
              <FileText className="w-3 h-3" /> Dados públicos do PNCP — Lei 14.133/2021
            </span>
          </div>
        </div>

        {/* ── Grid: Fornecedor + Contrato ── */}
        <div className="grid md:grid-cols-2 gap-6">

          {/* Fornecedor */}
          <Section title="Empresa Vencedora" icon={<Briefcase className="w-5 h-5 text-[#38d9a9]" />}>
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <InfoCard label="Razão social" value={fornNome} icon={<User className="w-3 h-3" />} />
              </div>
              {fornFantasia && (
                <div className="col-span-2">
                  <InfoCard label="Nome fantasia" value={fornFantasia} icon={<Tag className="w-3 h-3" />} />
                </div>
              )}
              {fornCnpj && <InfoCard label="CNPJ" value={fmtCnpj(fornCnpj)} mono icon={<Hash className="w-3 h-3" />} />}
              {fornPorte && <InfoCard label="Porte" value={fornPorte} icon={<Scale className="w-3 h-3" />} />}
              {fornCnaeDesc && (
                <div className="col-span-2">
                  <InfoCard label="Atividade principal (CNAE)" value={`${fornCnae} — ${fornCnaeDesc}`} icon={<ClipboardList className="w-3 h-3" />} />
                </div>
              )}
              {fornEndereco && (
                <div className="col-span-2">
                  <InfoCard label="Endereço" value={fornEndereco} icon={<MapPinned className="w-3 h-3" />} />
                </div>
              )}
            </div>

            {/* Contatos */}
            <div className="mt-4 pt-4 border-t border-white/5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: MUTED }}>Contatos</p>
              {fornEmail && (
                <a href={`mailto:${fornEmail}`} className="flex items-center gap-2 text-sm text-[#60a5fa] hover:underline">
                  <Mail className="w-4 h-4 shrink-0" />
                  {fornEmail}
                  <Badge color="blue">Receita</Badge>
                </a>
              )}
              {fornEmailPdf && fornEmailPdf !== fornEmail && (
                <a href={`mailto:${fornEmailPdf}`} className="flex items-center gap-2 text-sm text-[#818cf8] hover:underline">
                  <Mail className="w-4 h-4 shrink-0" />
                  {fornEmailPdf}
                  <Badge color="indigo">Contrato</Badge>
                </a>
              )}
              {fornTel && (
                <a href={`tel:${fornTel}`} className="flex items-center gap-2 text-sm hover:opacity-80 transition-opacity" style={{ color: MUTED }}>
                  <Phone className="w-4 h-4 shrink-0" />
                  {fornTel}
                </a>
              )}
              {(!fornEmail && !fornEmailPdf && !fornTel) && (
                <p className="text-sm italic" style={{ color: "#6b7394" }}>Nenhum contato disponível</p>
              )}
            </div>
          </Section>

          {/* Contrato */}
          <Section title="Detalhes do Contrato" icon={<FileText className="w-5 h-5 text-[#60a5fa]" />}>
            {objeto && (
              <div className="mb-4">
                <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: "#6b7394" }}>Objeto</span>
                <p className="text-sm mt-1 leading-relaxed" style={{ color: "#cdd4e3" }}>{objeto}</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              {numContrato && <InfoCard label="Nº documento" value={numContrato} mono icon={<Hash className="w-3 h-3" />} />}
              {processo && <InfoCard label="Processo" value={processo} icon={<ClipboardList className="w-3 h-3" />} />}
              <InfoCard label="Assinatura" value={fmtDate(dataAssin)} icon={<Calendar className="w-3 h-3" />} />
              <InfoCard label="Publicação PNCP" value={fmtDate(dataPub)} icon={<Calendar className="w-3 h-3" />} />
              <InfoCard label="Vigência início" value={dataVigIni ? (typeof dataVigIni === "string" && dataVigIni.includes("/") ? dataVigIni : fmtDate(dataVigIni)) : null} icon={<Clock className="w-3 h-3" />} />
              <InfoCard label="Vigência fim" value={dataVigFim ? (typeof dataVigFim === "string" && dataVigFim.includes("/") ? dataVigFim : fmtDate(dataVigFim)) : null} icon={<Clock className="w-3 h-3" />} />
            </div>

            {compraKey && (
              <div className="mt-4 pt-4 border-t border-white/5">
                <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: "#6b7394" }}>Licitação de origem</p>
                <span className="text-xs font-mono break-all mt-1 inline-block" style={{ color: MUTED }}>
                  {compraKey}
                </span>
              </div>
            )}
          </Section>
        </div>

        {/* ── Itens da Compra ── */}
        {Array.isArray(itens) && itens.length > 0 && (
          <Section title={`Itens do Contrato (${itens.length})`} icon={<Package className="w-5 h-5 text-[#f07a0a]" />}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="text-left py-2 px-3 text-xs font-semibold" style={{ color: MUTED }}>Item</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold" style={{ color: MUTED }}>Descrição</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold" style={{ color: MUTED }}>Tipo</th>
                    <th className="text-right py-2 px-3 text-xs font-semibold" style={{ color: MUTED }}>Qtd</th>
                    <th className="text-right py-2 px-3 text-xs font-semibold" style={{ color: MUTED }}>Unid</th>
                    <th className="text-right py-2 px-3 text-xs font-semibold" style={{ color: MUTED }}>V. Unit</th>
                    <th className="text-right py-2 px-3 text-xs font-semibold" style={{ color: MUTED }}>V. Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {itens.map((item: any, i: number) => (
                    <tr key={i} className="hover:bg-white/5">
                      <td className="py-2 px-3 font-mono text-xs" style={{ color: MUTED }}>{item.numeroItem ?? item.num ?? i + 1}</td>
                      <td className="py-2 px-3 max-w-[300px] truncate" style={{ color: "#cdd4e3" }} title={item.descricao ?? ""}>{item.descricao ?? "—"}</td>
                      <td className="py-2 px-3">
                        <Badge color={item.materialOuServico === "M" ? "blue" : "purple"}>
                          {item.materialOuServico === "M" ? "Material" : item.materialOuServico === "S" ? "Serviço" : item.materialOuServico ?? "—"}
                        </Badge>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs" style={{ color: INK }}>{fmtNumber(item.quantidade)}</td>
                      <td className="py-2 px-3 text-right text-xs" style={{ color: MUTED }}>{item.unidadeMedida ?? "—"}</td>
                      <td className="py-2 px-3 text-right font-mono text-xs" style={{ color: INK }}>{fmtCurrency(item.valorUnitarioEstimado)}</td>
                      <td className="py-2 px-3 text-right font-mono text-xs font-medium" style={{ color: "#38d9a9" }}>{fmtCurrency(item.valorTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        )}

        {/* ── Grid: Órgão + Documentos ── */}
        <div className="grid md:grid-cols-2 gap-6">

          {/* Órgão */}
          <Section title="Órgão Contratante" icon={<Landmark className="w-5 h-5 text-[#a78bfa]" />}>
            <div className="space-y-3">
              <InfoCard label="Razão social" value={orgNome} icon={<Building2 className="w-3 h-3" />} />
              <InfoCard label="CNPJ" value={fmtCnpj(orgCnpj)} mono icon={<Hash className="w-3 h-3" />} />
              {orgUnidade && <InfoCard label="Unidade" value={orgUnidade} icon={<Building2 className="w-3 h-3" />} />}
              <InfoCard label="Localização" value={[orgMun, orgUf].filter(Boolean).join(" / ")} icon={<MapPin className="w-3 h-3" />} />
            </div>
          </Section>

          {/* Documentos */}
          {arquivos && arquivos.length > 0 && (
            <Section title="Documentos do Contrato" icon={<FileText className="w-5 h-5 text-[#f07a0a]" />}>
              <div className="space-y-2">
                {arquivos.map((arq: any, i: number) => {
                  const titulo = decodeURIComponent(arq.titulo ?? `Documento ${i + 1}`).replace(/%2F/gi, "/");
                  const downloadUrl = arq.url ?? arq.uri;
                  return (
                    <a
                      key={i}
                      href={downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-3 p-3 rounded-lg border border-white/5 hover:bg-white/5 hover:border-white/20 transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#f07a0a]/15">
                          <Download className="w-4 h-4" style={{ color: "#f07a0a" }} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium group-hover:text-[#60a5fa] truncate" style={{ color: "#cdd4e3" }}>{titulo}</p>
                          <p className="text-xs" style={{ color: "#6b7394" }}>{arq.tipoDocumentoNome ?? "Documento"}</p>
                        </div>
                      </div>
                      <Download className="w-4 h-4 group-hover:text-[#60a5fa] shrink-0" style={{ color: "#6b7394" }} />
                    </a>
                  );
                })}
              </div>
            </Section>
          )}
        </div>

        {/* ── Alerta de Vigência ── */}
        {diasRestantes !== null && (
          <div
            className={`rounded-2xl p-5 border ${diasRestantes <= 30 ? "border-[#fbbf24]/40" : "border-white/10"}`}
            style={{ background: diasRestantes <= 30 ? "rgba(251,191,36,0.08)" : PANEL }}
          >
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center ${diasRestantes <= 30 ? "bg-[#fbbf24]/15" : "bg-white/5"}`}>
                <Clock className="w-5 h-5" style={{ color: diasRestantes <= 30 ? "#fbbf24" : MUTED }} />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold" style={{ color: diasRestantes <= 30 ? "#fbbf24" : INK }}>
                  {diasRestantes <= 0
                    ? `Vigência encerrada há ${Math.abs(diasRestantes)} dias`
                    : `Prazo de vigência: ${diasRestantes} dias restantes`}
                </h3>
                <p className="text-sm mt-0.5 leading-relaxed" style={{ color: MUTED }}>
                  {diasRestantes <= 90
                    ? `Com o prazo se aproximando do fim, ${orgNome} deverá publicar novo edital em breve para renovar ou substituir este contrato.`
                    : `Este contrato está em vigor. Acompanhe o prazo para se preparar quando houver necessidade de nova licitação.`}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ── Histórico do Fornecedor ── */}
        {historicoFornecedor.length > 0 && (
          <Section title={`Outros contratos de ${fornNome}`} icon={<TrendingUp className="w-5 h-5 text-[#60a5fa]" />}>
            <p className="text-sm text-[#8a93a8] mb-4">
              {fornNome} já venceu <strong>{historicoFornecedor.length} contrato(s)</strong> além deste. Veja o histórico:
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-white/10">
                  <tr>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Órgão</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Objeto</th>
                    <th className="text-right py-2 px-3 text-xs font-semibold text-[#8a93a8]">Valor</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {historicoFornecedor.map((h: any, i: number) => (
                    <tr key={i} className="hover:bg-white/5">
                      <td className="py-2 px-3 text-[#cdd4e3] max-w-[200px] truncate">
                        {h.nomeOrgao ?? "—"}
                        <span className="text-[10px] text-[#6b7394] ml-1">{h.ufOrgao}</span>
                      </td>
                      <td className="py-2 px-3 text-[#8a93a8] max-w-[250px] truncate text-xs">{h.objeto ?? "—"}</td>
                      <td className="py-2 px-3 text-right font-mono text-xs font-medium" style={{ color: INK }}>{fmtCurrency(h.valorGlobal)}</td>
                      <td className="py-2 px-3 text-xs text-[#8a93a8] whitespace-nowrap">{fmtDate(h.dataPublicacao)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        )}

        {/* ── Benchmark: contratos similares ── */}
        {benchmark.length > 0 && (
          <Section title="Quanto a concorrência cobra — contratos similares" icon={<Scale className="w-5 h-5 text-[#a78bfa]" />}>
            <p className="text-sm text-[#8a93a8] mb-4">
              Encontramos <strong>{benchmark.length} contrato(s)</strong> com objeto similar para você comparar preços antes de dar lance:
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-white/10">
                  <tr>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Vencedor</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Órgão</th>
                    <th className="text-right py-2 px-3 text-xs font-semibold text-[#8a93a8]">Valor</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {benchmark.map((b: any, i: number) => {
                    const diff = b.valorGlobal && valorGlobal ? Math.round(((b.valorGlobal - valorGlobal) / valorGlobal) * 100) : null;
                    return (
                      <tr key={i} className="hover:bg-white/5">
                        <td className="py-2 px-3 text-[#cdd4e3] max-w-[180px] truncate">{b.nomeFornecedor ?? "—"}</td>
                        <td className="py-2 px-3 text-[#8a93a8] max-w-[180px] truncate text-xs">{b.nomeOrgao ?? "—"} <span className="text-[#6b7394]">{b.ufOrgao}</span></td>
                        <td className="py-2 px-3 text-right font-mono text-xs font-medium" style={{ color: INK }}>
                          {fmtCurrency(b.valorGlobal)}
                          {diff !== null && (
                            <span className={`ml-1 text-[10px] ${diff > 0 ? "text-[#f87171]" : diff < 0 ? "text-[#38d9a9]" : "text-[#6b7394]"}`}>
                              {diff > 0 ? `+${diff}%` : `${diff}%`}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-xs text-[#8a93a8] whitespace-nowrap">{fmtDate(b.dataPublicacao)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
        )}

        {/* ── Vencedores Recorrentes do Órgão ── */}
        {recorrentesOrgao.length > 0 && (
          <Section title={`Quem mais ganha contratos em ${orgNome}`} icon={<Award className="w-5 h-5 text-[#fbbf24]" />}>
            <p className="text-sm text-[#8a93a8] mb-4">
              Empresas que mais foram contratadas por este órgão — em qualquer categoria. Veja o CNAE de cada uma para identificar as do mesmo segmento:
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-white/10">
                  <tr>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Empresa</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">CNAE</th>
                    <th className="text-center py-2 px-3 text-xs font-semibold text-[#8a93a8]">Contratos</th>
                    <th className="text-right py-2 px-3 text-xs font-semibold text-[#8a93a8]">Valor Total</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Último</th>
                    <th className="text-left py-2 px-3 text-xs font-semibold text-[#8a93a8]">Contato</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {recorrentesOrgao.map((r: any, i: number) => (
                    <tr key={i} className={`hover:bg-white/5 ${r.cnpj === fornCnpj ? "bg-[#f07a0a]/10" : ""}`}>
                      <td className="py-2 px-3">
                        <p className="font-medium text-[#e8ecf4] text-sm">{r.nome}</p>
                        <p className="text-[10px] text-[#6b7394] font-mono">{fmtCnpj(r.cnpj)}</p>
                      </td>
                      <td className="py-2 px-3 text-xs text-[#818cf8] max-w-[150px] truncate">{r.cnaeDescricao ?? "—"}</td>
                      <td className="py-2 px-3 text-center">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#fbbf24]/15 text-[#fbbf24] text-xs font-bold">
                          {r.totalContratos}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs font-medium text-[#38d9a9]">{fmtCurrency(r.valorTotal)}</td>
                      <td className="py-2 px-3 text-xs text-[#8a93a8] whitespace-nowrap">{fmtDate(r.ultimoContrato)}</td>
                      <td className="py-2 px-3">
                        {r.email ? (
                          <a href={`mailto:${r.email}`} className="flex items-center gap-1 text-xs text-[#60a5fa] hover:underline truncate max-w-[140px]">
                            <Mail className="w-3 h-3 shrink-0" />{r.email}
                          </a>
                        ) : (
                          <span className="text-xs text-[#6b7394] italic">sem email</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            
          </Section>
        )}

        {/* ── Inteligência Competitiva ── */}
        <div className="rounded-2xl p-6 md:p-8 text-white border border-white/10" style={{ background: "#011d3a" }}>
          <div className="grid md:grid-cols-2 gap-6 items-center">
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 bg-blue-500/20 rounded-lg flex items-center justify-center">
                  <TrendingUp className="w-5 h-5 text-blue-400" />
                </div>
                <span className="text-blue-400 text-xs font-bold uppercase tracking-wide">Transparência e dados públicos</span>
              </div>
              <h2 className="text-xl md:text-2xl font-bold leading-tight">
                Informação que faz a diferença nas licitações
              </h2>
              <p className="text-[#cdd4e3] text-sm leading-relaxed">
                O <strong className="text-white">LiciteAgora</strong> organiza dados públicos do PNCP para que você tome
                decisões mais embasadas antes de concorrer a um edital.
              </p>
              <ul className="space-y-2 text-sm text-[#cdd4e3]">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                  <span>Compare preços praticados em contratos similares</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                  <span>Identifique empresas que já foram contratadas pelo mesmo órgão</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                  <span>Acompanhe a vigência de contratos e se prepare para novas oportunidades</span>
                </li>
              </ul>
            </div>

            <div className="bg-white/5 rounded-xl p-6 space-y-4 text-center md:text-left">
              <p className="text-[#cdd4e3] text-sm leading-relaxed">
                Com dados claros e acesso à transparência pública, você se prepara melhor para
                cada licitação e aumenta suas chances de sucesso.
              </p>
              <div className="flex flex-col gap-3">
                {compraKey && (
                  <ImportarBtn compraKey={compraKey} orgaoNome={orgNome} />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── Alerta de Novos Editais ── */}
        <div className="border border-white/10 rounded-2xl p-6" style={{ background: PANEL }}>
          <div className="max-w-xl mx-auto space-y-3 text-center">
            <h3 className="text-lg font-semibold text-[#e8ecf4]">
              Acompanhe novos editais de {orgNome}
            </h3>
            <p className="text-sm text-[#8a93a8] leading-relaxed">
              Quando um contrato está perto de vencer, o órgão precisa licitar novamente.
              Receba notificação e se prepare com antecedência.
            </p>
            <SignupLink
              baseUrl={liciteagoraUrl}
              orgao={orgNome}
              uf={orgUf}
              cnpjOrgao={cache?.cnpjOrgao}
              cnpjFornecedor={fornCnpj}
              valor={cache?.valorGlobal || contrato.valorGlobal}
              pncp={cache?.numeroControlePNCP}
              compraKey={compraKey}
              vigenciaFim={cache?.pdfVigenciaFim || contrato?.dataVigenciaFim || null}
              objeto={cache?.objeto || contrato?.objetoContrato || null}
              nomeForn={fornNome}
              emailForn={fornEmail || fornEmailPdf || null}
              telForn={fornTel || null}
              cnaeForn={fornCnaeDesc || null}
              utmSource="homologacao"
              utmCampaign="alerta_orgao"
            >
              Receber alertas de {orgNome}
            </SignupLink>
          </div>
        </div>

      </main>

      {/* ── Footer ── */}
      <footer className="border-t border-white/10 mt-10" style={{ background: "#011d3a" }}>
        {/* Selos de confiança */}
        <div className="border-b border-white/5 py-4">
          <div className="max-w-6xl mx-auto px-4 flex flex-wrap items-center justify-center gap-4">
            <div className="flex items-center gap-1.5 text-xs text-[#8a93a8]">
              <svg className="w-4 h-4 text-[#38d9a9]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
              <span className="font-semibold">SSL 256-bit</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#8a93a8]">
              <svg className="w-4 h-4 text-[#a78bfa]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
              <span className="font-semibold">LGPD Conforme</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#8a93a8]">
              <svg className="w-4 h-4 text-[#60a5fa]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" /></svg>
              <span className="font-semibold">Dados públicos PNCP</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#8a93a8]">
              <svg className="w-4 h-4 text-[#f07a0a]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
              <span className="font-semibold">Pagamento via Mercado Pago</span>
            </div>
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 py-4 flex flex-col md:flex-row items-center justify-between gap-3 text-xs text-[#6b7394]">
          <p>© {new Date().getFullYear()} LiciteAgora · Dados públicos do PNCP</p>
          <div className="flex gap-4">
            <Link href={`${liciteagoraUrl}/privacidade`} className="hover:text-[#8a93a8]">Privacidade</Link>
            <Link href={`${liciteagoraUrl}/termos`} className="hover:text-[#8a93a8]">Termos</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

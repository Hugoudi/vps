"use client";

/**
 * /boas-vindas  — Tela pós-signup exclusiva para o fluxo de email de prospecção.
 *
 * O usuário JÁ criou a conta em /signup. Esta página:
 *  1. Lê os dados montados automaticamente (empresa, keywords, contrato importado)
 *  2. Exibe um resumo personalizado do perfil criado
 *  3. Leva ao /checkout para assinar o plano
 *
 * Acesso direto sem vir do fluxo de email → redireciona para /dashboard.
 */

import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Image from "next/image";
import {
  Building2, CheckCircle2, Lock, MapPin,
  Award, TrendingUp, ArrowRight, Loader2, Tag, Bell,
} from "lucide-react";

function fmtCnpj(v: string) {
  const c = v.replace(/\D/g, "").slice(0, 14);
  if (c.length < 14) return v;
  return `${c.slice(0,2)}.${c.slice(2,5)}.${c.slice(5,8)}/${c.slice(8,12)}-${c.slice(12)}`;
}

interface WelcomeData {
  org:      { name: string; razaoSocial?: string; cnpj?: string; onboardingOrgao?: string; onboardingUf?: string; plan: string } | null;
  keywords: { keyword: string; uf?: string }[];
  bids:     { id: string; title: string; orgao: string; valorHomologado?: number | null }[];
  company:  { name: string; cnpj?: string; uf?: string; email?: string } | null;
}

function BoasVindasContent() {
  const searchParams = useSearchParams();
  const router       = useRouter();

  // plan pode vir do signup redirect: /boas-vindas?plan=professional
  const planParam = searchParams.get("plan") ?? "professional";

  const [data, setData]     = useState<WelcomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]   = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/welcome-data")
      .then((r) => {
        // Não autenticado → redireciona para login
        if (r.status === 401) { router.replace("/login"); return null; }
        return r.json();
      })
      .then((d) => {
        if (!d) return;
        // Se não tem org, não é o fluxo correto
        if (!d.org) { router.replace("/"); return; }
        setData(d as WelcomeData);
      })
      .catch(() => setError("Erro ao carregar seus dados."))
      .finally(() => setLoading(false));
  }, [router]);

  const empresa   = data?.org?.razaoSocial || data?.org?.name || data?.company?.name;
  const cnpj      = data?.org?.cnpj || data?.company?.cnpj;
  const orgao     = data?.org?.onboardingOrgao;
  const uf        = data?.org?.onboardingUf || data?.company?.uf;
  const keywords  = data?.keywords ?? [];
  const bids      = data?.bids ?? [];

  const setupItems = [
    { ok: true,              label: `Empresa criada: ${empresa ?? "—"}` },
    { ok: keywords.length > 0, label: keywords.length > 0
        ? `${keywords.length} alerta${keywords.length > 1 ? "s" : ""} configurado${keywords.length > 1 ? "s" : ""}: ${keywords.map(k => k.keyword).join(", ")}`
        : "Alertas de licitações (configure após o cadastro)" },
    { ok: bids.length > 0,   label: bids.length > 0
        ? `${bids.length} contrato${bids.length > 1 ? "s" : ""} importado${bids.length > 1 ? "s" : ""} do PNCP`
        : "Histórico de contratos do PNCP" },
    { ok: Boolean(orgao),    label: orgao
        ? `Monitorando editais de: ${orgao}`
        : "Monitor de órgãos públicos" },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50">
      {/* Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
          <Image src="/logo_light.png" alt="LiciteAgora" width={120} height={40} className="h-7 w-auto object-contain" />
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Lock className="w-3.5 h-3.5 text-green-500" />
            Site seguro · SSL 256-bit
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-10">

        {loading && (
          <div className="flex flex-col items-center py-24 gap-3">
            <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
            <p className="text-sm text-slate-500">Preparando seu perfil…</p>
          </div>
        )}

        {error && !loading && (
          <div className="max-w-md mx-auto text-center py-24">
            <p className="text-slate-500 mb-4">{error}</p>
            <button onClick={() => router.replace("/")} className="text-sm text-blue-600 underline">
              Ir para o painel
            </button>
          </div>
        )}

        {data && !loading && (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-8">

            {/* Coluna esquerda: resumo do perfil montado */}
            <div className="md:col-span-3 space-y-4">

              {/* Cabeçalho de boas-vindas */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-xl bg-green-100 flex items-center justify-center flex-shrink-0">
                    <CheckCircle2 className="w-6 h-6 text-green-600" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-green-600 mb-1">
                      Conta criada com sucesso!
                    </p>
                    <h1 className="text-xl font-black text-slate-900 leading-tight">
                      Bem-vindo, {empresa ?? "seja bem-vindo"}!
                    </h1>
                    {cnpj && (
                      <p className="text-sm text-slate-500 mt-0.5">CNPJ {fmtCnpj(cnpj)}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* O que configuramos automaticamente */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <h2 className="text-sm font-bold text-slate-700 mb-4 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-blue-600" />
                  Configuramos automaticamente para você
                </h2>
                <ul className="space-y-3">
                  {setupItems.map((item) => (
                    <li key={item.label} className="flex items-start gap-3">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${item.ok ? "bg-green-100" : "bg-slate-100"}`}>
                        <CheckCircle2 className={`w-3 h-3 ${item.ok ? "text-green-600" : "text-slate-400"}`} />
                      </div>
                      <span className={`text-sm ${item.ok ? "text-slate-800" : "text-slate-400"}`}>
                        {item.label}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Keywords criadas */}
              {keywords.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                  <h2 className="text-sm font-bold text-slate-700 mb-3 flex items-center gap-2">
                    <Bell className="w-4 h-4 text-blue-600" />
                    Alertas criados com base no seu segmento
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {keywords.map((k) => (
                      <span key={k.keyword} className="inline-flex items-center gap-1.5 bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold px-3 py-1.5 rounded-full">
                        <Tag className="w-3 h-3" />
                        {k.keyword}{k.uf ? ` · ${k.uf}` : ""}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-slate-400 mt-3">
                    Você será notificado quando novos editais destes segmentos forem publicados.
                  </p>
                </div>
              )}

              {/* Contrato importado */}
              {bids.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <Award className="w-4 h-4 text-amber-600" />
                    <p className="text-xs font-bold text-amber-700 uppercase tracking-wide">
                      Contrato importado do PNCP
                    </p>
                  </div>
                  {bids.slice(0, 2).map((b) => (
                    <div key={b.id} className="bg-white rounded-xl p-3 mb-2 last:mb-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{b.title}</p>
                      <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3" />{b.orgao}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* O que o plano Profissional já libera */}
              <div className="bg-green-600 rounded-2xl p-5 text-white">
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="w-4 h-4 text-green-200" />
                  <p className="text-xs font-bold uppercase tracking-wide text-green-100">
                    Plano Profissional R$ 197/mês já libera
                  </p>
                </div>
                <ul className="space-y-2">
                  {[
                    orgao ? `Monitorar todos os novos editais de ${orgao}` : "Monitorar editais de qualquer órgão público",
                    "Alertas em tempo real por email",
                    "Análise de edital com IA — entende os requisitos em segundos",
                    "Montagem de propostas em PDF com logomarca",
                    "Parecer jurídico com IA e impugnações automáticas",
                    "Histórico completo de contratos por CNPJ concorrente",
                    "Suporte prioritário",
                  ].map((b) => (
                    <li key={b} className="flex items-start gap-2 text-sm text-green-50">
                      <CheckCircle2 className="w-4 h-4 text-white shrink-0 mt-0.5" />
                      {b}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-green-100 mt-3 pt-3 border-t border-green-500">
                  Empresarial (R$ 397) adiciona: ATAs, empenhos, contratos, financeiro, relatórios.
                </p>
              </div>
            </div>

            {/* Coluna direita: CTA para assinar — escada ancorada no BLL */}
            <div className="md:col-span-2">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sticky top-6">

                {/* Âncora de valor: BLL */}
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-5 text-center">
                  <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wide">
                    Você paga R$ 600 ao BLL cada contrato ganho
                  </p>
                  <p className="text-xs text-amber-600 mt-0.5">
                    O LiciteAgora custa menos que UMA taxa de sucesso do BLL
                  </p>
                </div>

                {/* Plano Profissional — destaque principal */}
                <div className="text-center mb-5">
                  <span className="inline-block text-[11px] font-bold bg-green-500 text-white px-3 py-1 rounded-full mb-3">
                    COMEÇAR SEM PENSAR
                  </span>
                  <h2 className="text-xl font-black text-slate-900">Plano Profissional</h2>
                  <div className="mt-2">
                    <span className="text-4xl font-black text-green-600">R$ 197</span>
                    <span className="text-slate-500 text-sm">/mês</span>
                  </div>
                  <p className="text-xs text-green-600 mt-1 font-semibold">
                    Menos que 1 taxa BLL · Cancele quando quiser
                  </p>
                </div>

                <button
                  onClick={() => router.push(`/checkout/professional?period=monthly&from=boas_vindas`)}
                  className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white font-bold py-4 rounded-xl transition text-sm mb-2"
                >
                  Assinar Profissional R$ 197/mês <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={() => router.push(`/checkout/empresarial?period=monthly&from=boas_vindas`)}
                  className="w-full flex items-center justify-center gap-2 bg-blue-700 hover:bg-blue-800 text-white font-bold py-3 rounded-xl transition text-xs mb-3"
                >
                  Ou Empresarial R$ 397/mês (ATAs, empenhos, financeiro)
                </button>

                <button
                  onClick={() => router.push("/")}
                  className="w-full text-center text-xs text-slate-400 hover:text-slate-600 py-2 transition"
                >
                  Explorar o sistema primeiro →
                </button>

                <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
                  {[
                    "Experimente por 7 dias, sem cartão agora",
                    "Cancele quando quiser, sem multa",
                    "Pix, Cartão ou Boleto",
                  ].map((t) => (
                    <div key={t} className="flex items-center gap-2 text-xs text-slate-500">
                      <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                      {t}
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap justify-center gap-3">
                  {["🔒 SSL", "🛡️ LGPD", "✅ PCI DSS"].map((s) => (
                    <span key={s} className="text-[11px] text-slate-400">{s}</span>
                  ))}
                </div>
              </div>
            </div>

          </div>
        )}
      </main>
    </div>
  );
}

export default function BoasVindasPage() {
  return (
    <Suspense>
      <BoasVindasContent />
    </Suspense>
  );
}

"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { CheckCircle2 } from "lucide-react";

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface FeatureFlags {
  trialBlockEnabled:  boolean;
  whatsappEnabled:    boolean;
  maisPortaisEnabled: boolean;
  ocrAvancadoEnabled: boolean;
  pwaEnabled:         boolean;
  whiteLabelEnabled:  boolean;
  publicApiEnabled:   boolean;
  ecnpjEnabled:       boolean;
  updatedAt: string;
}

type FlagKey = keyof Omit<FeatureFlags, "updatedAt">;

// ─── Definição das features ───────────────────────────────────────────────────

interface FeatureDef {
  key: FlagKey;
  emoji: string;
  title: string;
  desc: string;
  priority: string;
  priorityClass: string;
  routes: string[];
  docs: string;
  envVars?: string[];
}

const FEATURES: FeatureDef[] = [
  {
    key: "trialBlockEnabled",
    emoji: "🔒",
    title: "Bloqueio de Trial Expirado",
    desc: "Redireciona organizações com trial expirado ou status SUSPENDED para a página /blocked, impedindo acesso a qualquer rota protegida.",
    priority: "🔴 Crítico",
    priorityClass: "bg-red-100 text-red-700 border-red-200",
    routes: ["/blocked", "middleware.ts (check org.status)"],
    docs: "A página /blocked já existe. Para ativar o redirect, adicione a verificação de status no middleware.ts após autenticar a sessão.",
  },
  {
    key: "whatsappEnabled",
    emoji: "💬",
    title: "Notificações WhatsApp",
    desc: "Canal adicional de alertas via WhatsApp para Monitor de Pregão, Scanner PNCP e vencimentos de ATA e certidão.",
    priority: "🟡 Importante",
    priorityClass: "bg-amber-100 text-amber-700 border-amber-200",
    routes: ["/config/whatsapp", "/api/config/whatsapp"],
    docs: "O cliente stub está em lib/whatsapp.ts e a página de config em /config/whatsapp. Configure a API de envio (Z-API, Evolution API ou Twilio).",
    envVars: ["WHATSAPP_API_URL", "WHATSAPP_API_TOKEN", "WHATSAPP_INSTANCE_ID"],
  },
  {
    key: "maisPortaisEnabled",
    emoji: "🌐",
    title: "+10 Portais de Pregão",
    desc: "Expande o Monitor de Pregão com portais adicionais: Portal de Compras Nacional, Licitações-e BB, BNC, ComprasRS, Compras MG e outros.",
    priority: "🟡 Importante",
    priorityClass: "bg-amber-100 text-amber-700 border-amber-200",
    routes: ["/monitor (seletor expandido)"],
    docs: "Scrapers adicionais para portais extras (Portal de Compras Nacional, Licitações-e BB, BNC, ComprasRS, Compras MG e outros). Ao habilitar, integre a lista no componente de criação de monitor para expandir o seletor de plataforma.",
  },
  {
    key: "ocrAvancadoEnabled",
    emoji: "🔍",
    title: "OCR Avançado",
    desc: "Processamento de PDFs escaneados via OCR (Google Vision API ou Tesseract.js). Resolve editais digitalizados que o extrator padrão não consegue ler.",
    priority: "🟡 Importante",
    priorityClass: "bg-amber-100 text-amber-700 border-amber-200",
    routes: ["/imports (modo avançado)", "/api/imports (fallback automático)"],
    docs: "A lógica de fallback está em lib/text-extraction.ts. Quando habilitado, se o texto extraído for curto (<200 chars), o sistema aciona o OCR automaticamente.",
    envVars: ["GOOGLE_VISION_API_KEY"],
  },
  {
    key: "pwaEnabled",
    emoji: "📱",
    title: "App Mobile (PWA)",
    desc: "Transforma o LiciteAgora em Progressive Web App instalável no celular. Ícone na tela inicial, offline fallback e push notifications nativas.",
    priority: "🟡 Importante",
    priorityClass: "bg-amber-100 text-amber-700 border-amber-200",
    routes: ["/manifest.json", "/sw.js"],
    docs: "O manifest.json está em /public/manifest.json. Quando habilitado, o app/layout.tsx injeta <link rel=manifest> no <head> e registra o service worker automaticamente.",
  },
  {
    key: "whiteLabelEnabled",
    emoji: "🎨",
    title: "White-Label",
    desc: "Permite escritórios de assessoria personalizarem logo, cores primárias, domínio customizado e nome da plataforma para seus clientes finais.",
    priority: "🟢 Futura",
    priorityClass: "bg-green-100 text-green-700 border-green-200",
    routes: ["/admin/whitelabel"],
    docs: "A página de configuração existe em /admin/whitelabel. Requer DNS customizado por cliente e suporte a multi-domínio no middleware.",
  },
  {
    key: "publicApiEnabled",
    emoji: "🔌",
    title: "API Pública REST",
    desc: "Expõe endpoints autenticados via API key para integrações externas: ERPs, sistemas municipais, dashboards BI, planilhas Google Sheets.",
    priority: "🟢 Futura",
    priorityClass: "bg-green-100 text-green-700 border-green-200",
    routes: ["/api/v1/bids", "/api/v1/atas", "/api/v1/proposals"],
    docs: "O gateway está em app/api/v1/route.ts. Adicione campos apiKey e apiKeyCreatedAt na tabela Organization para gerar chaves por organização.",
  },
  {
    key: "ecnpjEnabled",
    emoji: "🖊️",
    title: "Assinatura Digital e-CNPJ",
    desc: "Assina propostas e documentos digitalmente com certificado e-CNPJ A1/A3. Elimina a necessidade de assinatura física em documentos licitatórios.",
    priority: "🟢 Futura",
    priorityClass: "bg-green-100 text-green-700 border-green-200",
    routes: ["/config/ecnpj"],
    docs: "A página de upload/config está em /config/ecnpj. Requer integração com provedor PKI (SafeSign, DocuSign Gov ou BirdSign).",
  },
];

// ─── Toggle Switch ────────────────────────────────────────────────────────────

function Toggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? "bg-emerald-500" : "bg-slate-300"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

// ─── Card: número do WhatsApp comercial ───────────────────────────────────────
// Canal humano de dúvidas — aparece nos botões "Chamar no WhatsApp" do
// /convite, /blocked e /config/plan via GET /api/whatsapp (cache 5min).

function WhatsAppNumberCard() {
  const queryClient = useQueryClient();
  const [input, setInput] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const { data, isLoading } = useQuery<{ number: string | null }>({
    queryKey: ["wa-number"],
    queryFn: () =>
      fetch("/api/admin/whatsapp-number").then((r) => {
        if (!r.ok) throw new Error("Erro ao carregar");
        return r.json();
      }),
  });

  const saveMutation = useMutation({
    mutationFn: async (number: string) => {
      const r = await fetch("/api/admin/whatsapp-number", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Erro ao salvar");
      return d;
    },
    onSuccess: (d) => {
      queryClient.setQueryData(["wa-number"], { number: d.number });
      setInput("");
      setFeedback({ ok: true, msg: d.number ? `Salvo: ${d.number}` : "Número removido" });
      setTimeout(() => setFeedback(null), 3000);
    },
    onError: (e: Error) => setFeedback({ ok: false, msg: e.message }),
  });

  const current = data?.number ?? "";

  return (
    <Card className="border-green-200 bg-gradient-to-r from-green-50/50 to-transparent">
      <CardContent className="p-5">
        <div className="flex items-start gap-4">
          <span className="text-2xl shrink-0 mt-0.5 select-none">📞</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <h3 className="font-semibold text-sm text-slate-800">WhatsApp Comercial (suporte humano)</h3>
              {current ? (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                  ✓ Configurado
                </span>
              ) : (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                  Não configurado — botões ocultos
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed mb-3">
              Número que recebe as mensagens dos botões &quot;Chamar no WhatsApp&quot; no convite,
              trial expirado e página de planos. Formato: DDI+DDD+número, só dígitos
              (ex: <code className="bg-slate-100 px-1 rounded font-mono">5569912345678</code>).
              Enquanto vazio, os botões ficam ocultos.
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="tel"
                inputMode="numeric"
                placeholder={current || "5569912345678"}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className="w-56 px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-400"
              />
              <button
                type="button"
                disabled={saveMutation.isPending || !input.trim()}
                onClick={() => saveMutation.mutate(input.trim())}
                className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saveMutation.isPending ? "Salvando..." : "Salvar número"}
              </button>
              {current && (
                <button
                  type="button"
                  disabled={saveMutation.isPending}
                  onClick={() => saveMutation.mutate("")}
                  className="px-3 py-2 text-xs font-medium text-slate-500 hover:text-red-600 transition-colors"
                >
                  Remover
                </button>
              )}
            </div>
            {isLoading && <p className="text-[10px] text-slate-400 mt-2 animate-pulse">Carregando...</p>}
            {feedback && (
              <p className={`text-xs mt-2 flex items-center gap-1 ${feedback.ok ? "text-emerald-600" : "text-red-600"}`}>
                {feedback.ok && <CheckCircle2 className="w-3 h-3" />}
                {feedback.msg}
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────

export default function FeatureFlagsPage() {
  const queryClient = useQueryClient();
  const [savedKey, setSavedKey] = useState<string | null>(null);

  const { data: flags, isLoading } = useQuery<FeatureFlags>({
    queryKey: ["feature-flags"],
    queryFn: () =>
      fetch("/api/admin/feature-flags").then((r) => {
        if (!r.ok) throw new Error("Erro ao carregar flags");
        return r.json();
      }),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: boolean }) => {
      const r = await fetch("/api/admin/feature-flags", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: value }),
      });
      if (!r.ok) throw new Error("Erro ao salvar");
      return r.json();
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(["feature-flags"], data);
      setSavedKey(variables.key);
      setTimeout(() => setSavedKey(null), 2500);
    },
  });

  const enabledCount = flags
    ? FEATURES.filter((f) => flags[f.key]).length
    : 0;

  const progressPct = Math.round((enabledCount / FEATURES.length) * 100);

  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="Feature Flags — Roadmap"
        subtitle={`${enabledCount} de ${FEATURES.length} funcionalidades habilitadas`}
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "Feature Flags" },
        ]}
      />

      {/* ── Barra de resumo ─────────────────────────────────────────────── */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-center gap-6 flex-wrap">
            <div className="text-center min-w-[48px]">
              <p className="text-2xl font-bold text-emerald-600">{enabledCount}</p>
              <p className="text-xs text-slate-500 mt-0.5">Ativas</p>
            </div>
            <div className="text-center min-w-[48px]">
              <p className="text-2xl font-bold text-slate-400">{FEATURES.length - enabledCount}</p>
              <p className="text-xs text-slate-500 mt-0.5">Pendentes</p>
            </div>
            <div className="flex-1 min-w-[160px]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-600">Roadmap</span>
                <span className="text-xs font-bold text-slate-700">{progressPct}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-2.5 bg-emerald-500 rounded-full transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
            {flags?.updatedAt && (
              <p className="text-xs text-slate-400 ml-auto">
                Atualizado: {new Date(flags.updatedAt).toLocaleString("pt-BR")}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ── WhatsApp comercial ──────────────────────────────────────────── */}
      <WhatsAppNumberCard />

      {/* ── Cards de features ────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-400">Carregando feature flags...</div>
      ) : (
        <div className="grid gap-3">
          {FEATURES.map((feature) => {
            const isOn      = flags?.[feature.key] ?? false;
            const isSaving  = toggleMutation.isPending && toggleMutation.variables?.key === feature.key;
            const justSaved = savedKey === feature.key;

            return (
              <Card
                key={feature.key}
                className={`transition-all duration-200 ${
                  isOn
                    ? "border-emerald-200 bg-gradient-to-r from-emerald-50/40 to-transparent"
                    : "hover:border-slate-300"
                }`}
              >
                <CardContent className="p-4">
                  <div className="flex items-start gap-4">
                    {/* Emoji */}
                    <span className="text-2xl shrink-0 mt-0.5 select-none">{feature.emoji}</span>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      {/* Título + badges */}
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <h3 className="font-semibold text-sm text-slate-800">{feature.title}</h3>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${feature.priorityClass}`}
                        >
                          {feature.priority}
                        </span>
                        {isOn && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                            ✓ Habilitado
                          </span>
                        )}
                      </div>

                      {/* Descrição */}
                      <p className="text-xs text-slate-600 leading-relaxed mb-2">{feature.desc}</p>

                      {/* Rotas */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {feature.routes.map((route) => (
                          <code
                            key={route}
                            className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono border border-slate-200"
                          >
                            {route}
                          </code>
                        ))}
                      </div>

                      {/* Docs + env vars — só quando habilitado */}
                      {isOn && (
                        <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                          <p className="text-xs text-slate-600 leading-relaxed">
                            📋 {feature.docs}
                          </p>
                          {feature.envVars && feature.envVars.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] text-slate-500 font-medium">Env vars:</span>
                              {feature.envVars.map((v) => (
                                <code
                                  key={v}
                                  className="text-[10px] bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded font-mono border border-amber-200"
                                >
                                  {v}
                                </code>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Toggle */}
                    <div className="shrink-0 flex flex-col items-end gap-1.5 pt-0.5">
                      <Toggle
                        checked={isOn}
                        disabled={isSaving}
                        onChange={() => {
                          if (!isSaving) {
                            toggleMutation.mutate({ key: feature.key, value: !isOn });
                          }
                        }}
                      />
                      {isSaving && (
                        <span className="text-[10px] text-slate-400 animate-pulse">
                          Salvando...
                        </span>
                      )}
                      {justSaved && (
                        <span className="text-[10px] text-emerald-600 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Salvo
                        </span>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* ── Nota de rodapé ───────────────────────────────────────────────── */}
      <Card className="border-dashed border-slate-300 bg-slate-50/50">
        <CardContent className="p-4 text-center">
          <p className="text-xs text-slate-500 leading-relaxed">
            Todas as features são criadas como stubs com código esqueleto pronto.
            Habilitar o toggle <strong>não requer redeploy</strong> — a mudança é instantânea via banco.
            As rotas já existem e respondem com 503 enquanto desabilitadas.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

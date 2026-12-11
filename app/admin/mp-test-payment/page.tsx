"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import {
  CreditCard,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  ExternalLink,
  Bell,
  AlertTriangle,
  Copy,
} from "lucide-react";

type Step = "idle" | "creating" | "waiting" | "approved" | "pending" | "failed";

interface PreferenceResult {
  preferenceId: string;
  initPoint: string;
  sandboxInitPoint: string;
  amount: number;
  description: string;
  externalReference: string;
}

interface PaymentStatus {
  preferenceId: string | null;
  paymentId: string | null;
  preference?: any;
  payment?: any;
  webhookLogs?: any[];
  webhookReceived?: boolean;
  webhookProcessed?: boolean;
  organization?: any;
}

export default function MpTestPaymentPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-400">Carregando...</div>}>
      <MpTestPaymentContent />
    </Suspense>
  );
}

function MpTestPaymentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [forbidden, setForbidden] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);

  // Form
  const [plan, setPlan] = useState("PROFESSIONAL");
  const [period, setPeriod] = useState("monthly");
  const [amount, setAmount] = useState(1);

  // Resultado
  const [pref, setPref] = useState<PreferenceResult | null>(null);
  const [status, setStatus] = useState<PaymentStatus | null>(null);
  const [pollCount, setPollCount] = useState(0);

  // URL params (quando volta do MP)
  const urlStatus = searchParams.get("status");

  // Criar preferência
  const createPreference = useCallback(async () => {
    setStep("creating");
    setError(null);
    setPref(null);
    setStatus(null);
    setPollCount(0);

    try {
      const res = await fetch("/api/admin/mp-test-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, period, amount }),
      });

      if (res.status === 403 || res.status === 401) {
        setForbidden(true);
        return;
      }

      if (!res.ok) {
        const data = await res.json();
        setError(data.details?.message ?? data.error ?? `Erro ${res.status}`);
        setStep("idle");
        return;
      }

      const data: PreferenceResult = await res.json();
      setPref(data);
      setStep("waiting");
    } catch (e: any) {
      setError(e.message);
      setStep("idle");
    }
  }, [plan, period, amount]);

  // Polling: verificar status do pagamento
  useEffect(() => {
    if (step !== "waiting" || !pref) return;

    const poll = async () => {
      try {
        const params = new URLSearchParams({ preferenceId: pref.preferenceId });
        const res = await fetch(`/api/admin/mp-test-payment?${params}`);
        if (!res.ok) return;
        const data: PaymentStatus = await res.json();
        setStatus(data);
        setPollCount((c) => c + 1);

        if (data.payment?.status === "approved") {
          setStep("approved");
        } else if (data.payment?.status === "rejected" || data.payment?.status === "cancelled") {
          setStep("failed");
        }
      } catch {
        // ignore
      }
    };

    poll();
    const interval = setInterval(poll, 5000);
    return () => clearInterval(interval);
  }, [step, pref]);

  // Se voltou da URL do MP com status
  useEffect(() => {
    if (urlStatus === "approved" && step === "waiting") {
      setStep("approved");
    } else if (urlStatus === "pending" && step === "waiting") {
      setStep("pending");
    } else if (urlStatus === "failure" && step === "waiting") {
      setStep("failed");
    }
  }, [urlStatus, step]);

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-2xl font-bold text-slate-700">Acesso negado</p>
        <p className="text-slate-500">Você precisa ser superadmin.</p>
        <Button variant="outline" onClick={() => router.push("/")}>Voltar</Button>
      </div>
    );
  }

  const sandboxUrl = pref?.sandboxInitPoint ?? pref?.initPoint;

  return (
    <div className="max-w-4xl mx-auto py-6 px-4 space-y-6">
      <PageHeader
        title="Teste de Pagamento — Mercado Pago"
        subtitle="Crie um pagamento real no sandbox e teste o fluxo completo"
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "Teste de Pagamento" },
        ]}
        actions={
          <Button variant="outline" size="sm" onClick={() => router.push("/admin/mp-health")}>
            🩺 Monitor MP
          </Button>
        }
      />

      {/* Cartões de teste */}
      <Card className="border-blue-200 bg-blue-50">
        <CardContent className="p-4">
          <p className="text-sm font-semibold text-blue-800 mb-2">💳 Cartões de Teste (Sandbox)</p>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-white rounded-lg p-3">
              <p className="font-semibold text-slate-700">Visa</p>
              <p className="font-mono text-slate-600">4509 9535 6623 3704</p>
              <p className="text-slate-500">CVV: 123 · Validade: 11/30</p>
            </div>
            <div className="bg-white rounded-lg p-3">
              <p className="font-semibold text-slate-700">Mastercard</p>
              <p className="font-mono text-slate-600">5031 4332 1540 6351</p>
              <p className="text-slate-500">CVV: 123 · Validade: 11/30</p>
            </div>
          </div>
          <p className="text-xs text-blue-600 mt-2">
            Use estes cartões na página de pagamento do MP sandbox. Não use cartões reais.
          </p>
        </CardContent>
      </Card>

      {/* Step 1: Configuração e criação */}
      {step === "idle" && (
        <Card>
          <CardContent className="p-6 space-y-4">
            <h2 className="font-semibold text-sm">Configurar pagamento de teste</h2>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label>Plano</Label>
                <select
                  className="w-full mt-1 text-sm border rounded-md px-2 py-1.5 bg-white"
                  value={plan}
                  onChange={(e) => setPlan(e.target.value)}
                >
                  <option value="PROFESSIONAL">Profissional</option>
                  <option value="EMPRESARIAL">Empresarial</option>
                </select>
              </div>
              <div>
                <Label>Período</Label>
                <select
                  className="w-full mt-1 text-sm border rounded-md px-2 py-1.5 bg-white"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                >
                  <option value="monthly">Mensal</option>
                  <option value="annual">Anual</option>
                </select>
              </div>
              <div>
                <Label>Valor (R$)</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="mt-1"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                />
                <p className="text-xs text-slate-400 mt-1">Use R$ 1,00 para teste</p>
              </div>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <Button onClick={createPreference} disabled={step !== "idle"}>
              <CreditCard className="w-4 h-4 mr-2" />
              Criar pagamento de teste
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Criando */}
      {step === "creating" && (
        <Card>
          <CardContent className="py-16 text-center">
            <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-3 text-slate-400" />
            <p className="text-sm text-slate-500">Criando preferência no Mercado Pago...</p>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Aguardando pagamento */}
      {step === "waiting" && pref && (
        <div className="space-y-4">
          {/* Link de pagamento */}
          <Card className="border-emerald-200 bg-emerald-50">
            <CardContent className="p-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold text-emerald-800">Preferência criada!</p>
                  <p className="text-sm text-emerald-700 mt-1">
                    Abra o link abaixo e pague com o cartão de teste.
                  </p>

                  <div className="mt-3 bg-white rounded-lg p-3 border">
                    <p className="text-xs text-slate-500 mb-1">Preference ID</p>
                    <p className="font-mono text-xs text-slate-700 break-all">{pref.preferenceId}</p>
                  </div>

                  <div className="mt-3 flex gap-2 flex-wrap">
                    <a href={sandboxUrl} target="_blank" rel="noopener noreferrer">
                      <Button size="sm">
                        <ExternalLink className="w-3.5 h-3.5 mr-1" />
                        Abrir checkout (sandbox)
                      </Button>
                    </a>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigator.clipboard.writeText(sandboxUrl ?? "")}
                    >
                      <Copy className="w-3.5 h-3.5 mr-1" />
                      Copiar link
                    </Button>
                  </div>

                  <p className="text-xs text-slate-500 mt-3">
                    Valor: <strong>R$ {pref.amount.toFixed(2)}</strong> · {pref.description}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Monitoramento */}
          <Card>
            <CardContent className="p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-sm flex items-center gap-2">
                  <RefreshCw className={cn("w-4 h-4", pollCount > 0 && "animate-spin")} />
                  Monitorando pagamento...
                </h2>
                <span className="text-xs text-slate-400">
                  Verificando a cada 5s · {pollCount} verificações
                </span>
              </div>

              {/* Timeline de status */}
              <div className="space-y-3">
                <TimelineItem
                  done={!!pref}
                  label="Preferência criada no MP"
                  detail={pref?.preferenceId}
                />
                <TimelineItem
                  done={!!status?.payment}
                  pending={!status?.payment}
                  label="Pagamento processado no MP"
                  detail={status?.payment ? `ID: ${status.payment.id} · Status: ${status.payment.status}` : undefined}
                />
                <TimelineItem
                  done={!!status?.webhookReceived}
                  pending={!!status?.payment && !status?.webhookReceived}
                  label="Webhook recebido no backend"
                  detail={status?.webhookReceived ? `${status.webhookLogs?.length ?? 0} evento(s)` : undefined}
                />
                <TimelineItem
                  done={!!status?.webhookProcessed}
                  pending={!!status?.webhookReceived && !status?.webhookProcessed}
                  label="Webhook processado (org atualizada)"
                  detail={status?.webhookProcessed ? "Processado com sucesso" : undefined}
                />
              </div>

              {/* Webhook logs */}
              {status?.webhookLogs && status.webhookLogs.length > 0 && (
                <div className="mt-4">
                  <p className="text-xs font-semibold text-slate-600 mb-2">Webhook Logs:</p>
                  <div className="space-y-1">
                    {status.webhookLogs.map((log) => (
                      <div key={log.id} className="flex items-center gap-2 text-xs bg-slate-50 rounded px-2 py-1.5">
                        <span className={cn(
                          "px-1.5 py-0.5 rounded font-mono text-[10px]",
                          log.status === "processed" && "bg-emerald-100 text-emerald-700",
                          log.status === "error" && "bg-red-100 text-red-700",
                          log.status === "ignored" && "bg-slate-100 text-slate-500",
                          log.status === "processing" && "bg-blue-100 text-blue-700",
                        )}>
                          {log.status}
                        </span>
                        <span className="font-mono text-slate-600">{log.eventType}</span>
                        {log.paymentId && <span className="text-slate-400">payment: {log.paymentId}</span>}
                        <span className="text-slate-400 ml-auto">
                          {new Date(log.receivedAt).toLocaleString("pt-BR")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Detalhes do pagamento */}
              {status?.payment && (
                <div className="mt-4 bg-slate-50 rounded-lg p-3">
                  <p className="text-xs font-semibold text-slate-600 mb-2">Detalhes do Pagamento:</p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div><span className="text-slate-400">ID:</span> <span className="font-mono">{status.payment.id}</span></div>
                    <div><span className="text-slate-400">Status:</span> <strong>{status.payment.status}</strong></div>
                    <div><span className="text-slate-400">Método:</span> {status.payment.method}</div>
                    <div><span className="text-slate-400">Valor:</span> R$ {status.payment.amount}</div>
                    <div><span className="text-slate-400">Email:</span> {status.payment.payerEmail}</div>
                    <div><span className="text-slate-400">Aprovado:</span> {status.payment.dateApproved ?? "—"}</div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Step 4: Aprovado */}
      {step === "approved" && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="p-8 text-center">
            <CheckCircle2 className="w-16 h-16 text-emerald-600 mx-auto mb-4" />
            <p className="text-xl font-bold text-emerald-800">Pagamento aprovado!</p>
            <p className="text-sm text-emerald-700 mt-2">
              {status?.webhookProcessed
                ? "Webhook recebido e processado com sucesso. O fluxo completo está funcionando."
                : "Pagamento aprovado no MP. Aguardando processamento do webhook..."}
            </p>

            {status?.payment && (
              <div className="mt-4 bg-white rounded-lg p-4 text-left max-w-md mx-auto">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-slate-400">Payment ID:</span> <span className="font-mono">{status.payment.id}</span></div>
                  <div><span className="text-slate-400">Status:</span> <strong>{status.payment.status}</strong></div>
                  <div><span className="text-slate-400">Método:</span> {status.payment.method}</div>
                  <div><span className="text-slate-400">Valor:</span> R$ {status.payment.amount}</div>
                </div>
              </div>
            )}

            <div className="mt-6 flex gap-2 justify-center">
              <Button onClick={() => { setStep("idle"); setPref(null); setStatus(null); }}>
                Novo teste
              </Button>
              <Button variant="outline" onClick={() => router.push("/admin/webhook-logs")}>
                <Bell className="w-3.5 h-3.5 mr-1" />
                Ver webhook logs
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 5: Falhou */}
      {step === "failed" && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-8 text-center">
            <XCircle className="w-16 h-16 text-red-600 mx-auto mb-4" />
            <p className="text-xl font-bold text-red-800">Pagamento falhou</p>
            <p className="text-sm text-red-700 mt-2">
              O pagamento foi rejeitado ou cancelado. Verifique os detalhes abaixo.
            </p>
            {status?.payment && (
              <div className="mt-4 bg-white rounded-lg p-4 text-left max-w-md mx-auto">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-slate-400">Status:</span> <strong>{status.payment.status}</strong></div>
                  <div><span className="text-slate-400">Detail:</span> {status.payment.statusDetail}</div>
                </div>
              </div>
            )}
            <Button className="mt-6" onClick={() => { setStep("idle"); setPref(null); setStatus(null); }}>
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Step 6: Pendente */}
      {step === "pending" && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="p-8 text-center">
            <Clock className="w-16 h-16 text-amber-600 mx-auto mb-4" />
            <p className="text-xl font-bold text-amber-800">Pagamento pendente</p>
            <p className="text-sm text-amber-700 mt-2">
              O pagamento está sendo processado (ex: boleto ou PIX).
            </p>
            <Button className="mt-6" variant="outline" onClick={() => setStep("waiting")}>
              Continuar monitorando
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function TimelineItem({
  done,
  pending,
  label,
  detail,
}: {
  done: boolean;
  pending?: boolean;
  label: string;
  detail?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className={cn(
        "w-7 h-7 rounded-full flex items-center justify-center shrink-0",
        done ? "bg-emerald-100" : pending ? "bg-amber-100" : "bg-slate-100"
      )}>
        {done ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
        ) : pending ? (
          <Clock className="w-4 h-4 text-amber-600" />
        ) : (
          <div className="w-2 h-2 rounded-full bg-slate-300" />
        )}
      </div>
      <div>
        <p className={cn("text-sm", done ? "text-slate-800" : pending ? "text-amber-700" : "text-slate-400")}>
          {label}
        </p>
        {detail && <p className="text-xs text-slate-500 font-mono">{detail}</p>}
      </div>
    </div>
  );
}

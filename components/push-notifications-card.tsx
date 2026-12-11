"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2, Send } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  isPushSupported,
  getCurrentSubscription,
  enablePush,
  disablePush,
  registerServiceWorker,
} from "@/lib/push-client";

type PushState = "checking" | "unsupported" | "off" | "on";

/**
 * Card de ativação de Web Push — usado na tela /monitor.
 * Registra o service worker, pede permissão e inscreve o dispositivo.
 */
export function PushNotificationsCard() {
  const [state, setState] = useState<PushState>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [testMsg, setTestMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isPushSupported()) {
        setState("unsupported");
        return;
      }
      // Registra o SW logo de cara — necessário mesmo antes do subscribe
      await registerServiceWorker().catch(() => {});
      const sub = await getCurrentSubscription().catch(() => null);
      if (!cancelled) setState(sub ? "on" : "off");
    })();
    return () => { cancelled = true; };
  }, []);

  const handleEnable = async () => {
    setBusy(true);
    setError("");
    try {
      await enablePush();
      setState("on");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao ativar notificações");
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    setError("");
    try {
      await disablePush();
      setState("off");
    } catch {
      setError("Falha ao desativar");
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setTestMsg("");
    setError("");
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.devices > 0) {
        setTestMsg(`Push enviado para ${data.devices} dispositivo(s)`);
      } else if (res.ok) {
        setError("Nenhum dispositivo inscrito — ative as notificações primeiro");
      } else {
        setError(data.error ?? "Falha ao enviar teste");
      }
    } catch {
      setError("Erro de conexão ao enviar teste");
    } finally {
      setBusy(false);
    }
  };

  if (state === "unsupported") {
    return (
      <Card className="border-gray-200 bg-gray-50">
        <CardContent className="p-4 flex items-center gap-3 text-sm text-muted-foreground">
          <BellOff className="w-5 h-5 shrink-0" />
          <span>Este navegador não suporta notificações push. No iPhone, instale o app pela opção &ldquo;Adicionar à Tela de Início&rdquo; do Safari.</span>
        </CardContent>
      </Card>
    );
  }

  const enabled = state === "on";

  return (
    <Card className={enabled ? "border-green-200 bg-gradient-to-r from-green-50 to-emerald-50" : "border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50"}>
      <CardContent className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-3 flex-1">
            <div className={`w-10 h-10 rounded-xl border shadow-sm flex items-center justify-center shrink-0 ${enabled ? "bg-white border-green-200" : "bg-white border-amber-200"}`}>
              {enabled ? <BellRing className="w-5 h-5 text-green-600" /> : <Bell className="w-5 h-5 text-amber-600" />}
            </div>
            <div>
              <p className="font-semibold text-sm text-slate-800">
                {enabled ? "Notificações ativas neste dispositivo" : "Receba alertas no celular"}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {enabled
                  ? "Você receberá um push a cada mensagem nova no chat dos pregões monitorados."
                  : "Ative para receber um push a cada mensagem do pregoeiro — mesmo com o app fechado."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {enabled && (
              <Button variant="outline" size="sm" onClick={handleTest} disabled={busy}>
                <Send className="w-3.5 h-3.5 mr-1.5" />
                Testar
              </Button>
            )}
            <Button
              size="sm"
              variant={enabled ? "outline" : "default"}
              onClick={enabled ? handleDisable : handleEnable}
              disabled={busy || state === "checking"}
              className={enabled ? "" : "bg-amber-600 hover:bg-amber-700"}
            >
              {busy && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              {enabled ? "Desativar" : "Ativar notificações"}
            </Button>
          </div>
        </div>
        {(error || testMsg) && (
          <p className={`text-xs mt-2 ${error ? "text-red-600" : "text-green-700"}`}>
            {error || testMsg}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

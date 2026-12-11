"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Copy, RefreshCw, Trash2, CheckCircle2, MessageCircle } from "lucide-react";

// ─── Seção: Chave OpenAI ─────────────────────────────────────────────────────

function OpenAISection() {
  const [openaiKey, setOpenaiKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [canManageOpenAIKey, setCanManageOpenAIKey] = useState(false);

  const fetchKey = useCallback(() => {
    fetch("/api/settings")
      .then((res) => res.json())
      .then((data) => {
        setOpenaiKey(data.openaiApiKey || "");
        setHasKey(data.hasKey || false);
        setCanManageOpenAIKey(data.canManageOpenAIKey || false);
      });
  }, []);

  useEffect(() => { fetchKey(); }, [fetchKey]);

  const handleSave = async () => {
    setLoading(true);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ openaiApiKey: openaiKey }),
    });
    setLoading(false);
    setIsEditing(false);
    fetchKey();
    alert("Chave salva!");
  };

  const handleDelete = async () => {
    if (!confirm("Tem certeza que deseja excluir a chave?")) return;
    setLoading(true);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ openaiApiKey: "" }),
    });
    setLoading(false);
    setOpenaiKey("");
    setHasKey(false);
    setIsEditing(false);
    alert("Chave excluída!");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Chave OpenAI</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!canManageOpenAIKey ? (
          <div className="rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            A chave OpenAI e global para todo o sistema. Apenas o superadmin pode visualizar, cadastrar, editar ou excluir.
          </div>
        ) : !isEditing && hasKey ? (
          <div>
            <p className="mb-3 text-sm text-slate-600">
              Esta chave e global e sera usada por todos os usuarios nas importacoes e analises.
            </p>
            <div className="p-3 bg-gray-50 rounded border border-gray-200 font-mono text-sm break-all">
              {openaiKey}
            </div>
            <div className="flex gap-2 mt-4">
              <Button onClick={() => setIsEditing(true)}>Editar</Button>
              <Button variant="destructive" onClick={handleDelete} disabled={loading}>
                Excluir
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <p className="mb-3 text-sm text-slate-600">
              Esta chave e global e sera usada por todos os usuarios nas importacoes e analises.
            </p>
            <Input
              type="text"
              placeholder="sk-..."
              value={openaiKey}
              onChange={(e) => setOpenaiKey(e.target.value)}
              className="font-mono"
            />
            <div className="flex gap-2 mt-4">
              <Button onClick={handleSave} disabled={loading || !openaiKey.trim()}>
                Salvar
              </Button>
              {hasKey && (
                <Button variant="outline" onClick={() => { setIsEditing(false); fetchKey(); }}>
                  Cancelar
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Seção: Notificações (Token, WhatsApp) ────────────────────────

function NotificationsSection() {
  // Token da extensão
  const [token, setToken] = useState<string | null>(null);
  const [tokenLoading, setTokenLoading] = useState(false);
  const [tokenCopied, setTokenCopied] = useState(false);

  // WhatsApp
  const [whatsapp, setWhatsapp] = useState("");
  const [whatsappSaved, setWhatsappSaved] = useState("");
  const [whatsappLoading, setWhatsappLoading] = useState(false);

  // Carrega token e whatsapp
  const fetchToken = useCallback(async () => {
    const res = await fetch("/api/extension-token").then((r) => r.json());
    setToken(res.token ?? null);
  }, []);

  const fetchWhatsapp = useCallback(async () => {
    const res = await fetch("/api/settings/notifications").then((r) => r.json());
    setWhatsapp(res.whatsappNumber ?? "");
    setWhatsappSaved(res.whatsappNumber ?? "");
  }, []);

  useEffect(() => {
    fetchToken();
    fetchWhatsapp();
  }, [fetchToken, fetchWhatsapp]);

  // Gera novo token
  const handleGenerateToken = async () => {
    if (token && !confirm("Gerar um novo token irá invalidar o atual. Continuar?")) return;
    setTokenLoading(true);
    const res = await fetch("/api/extension-token", { method: "POST" }).then((r) => r.json());
    setToken(res.token ?? null);
    setTokenLoading(false);
  };

  // Revoga token
  const handleRevokeToken = async () => {
    if (!confirm("Revogar o token irá desconectar a extensão. Continuar?")) return;
    setTokenLoading(true);
    await fetch("/api/extension-token", { method: "DELETE" });
    setToken(null);
    setTokenLoading(false);
  };

  // Copia token
  const handleCopyToken = () => {
    if (!token) return;
    navigator.clipboard.writeText(token);
    setTokenCopied(true);
    setTimeout(() => setTokenCopied(false), 2000);
  };

  // Salva WhatsApp
  const handleSaveWhatsapp = async () => {
    setWhatsappLoading(true);
    await fetch("/api/settings/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ whatsappNumber: whatsapp.trim() || null }),
    });
    setWhatsappSaved(whatsapp.trim());
    setWhatsappLoading(false);
  };

  // Desvincula Telegram
  const maskedToken = token
    ? `${token.slice(0, 8)}${"•".repeat(20)}${token.slice(-4)}`
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tokens de Notificação</CardTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Configure como o LiciteAgora vai te notificar sobre licitações monitoradas.
        </p>
      </CardHeader>
      <CardContent className="divide-y divide-slate-100">

        {/* ── Token da Extensão Chrome ── */}
        <div className="py-5 first:pt-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-medium text-sm">Token da Extensão Chrome</span>
            {token ? (
              <Badge variant="outline" className="text-green-700 border-green-300 bg-green-50">Ativo</Badge>
            ) : (
              <Badge variant="outline" className="text-slate-500">Não gerado</Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 mb-3">
            Cole este token no popup da extensão para que ela possa enviar alertas para sua conta.
          </p>
          {token ? (
            <div className="flex items-center gap-2 mb-3">
              <div
                className="flex-1 rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-700 select-none cursor-pointer"
                onClick={handleCopyToken}
                title="Clique para copiar o token completo"
              >
                {maskedToken}
              </div>
              <Button size="sm" variant="outline" onClick={handleCopyToken} className="shrink-0">
                {tokenCopied ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-slate-400 italic mb-3">Nenhum token gerado ainda.</p>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleGenerateToken} disabled={tokenLoading}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              {token ? "Regenerar" : "Gerar token"}
            </Button>
            {token && (
              <Button size="sm" variant="ghost" onClick={handleRevokeToken} disabled={tokenLoading}
                className="text-red-600 hover:text-red-700 hover:bg-red-50">
                <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                Revogar
              </Button>
            )}
          </div>
        </div>

        {/* ── WhatsApp ── */}
        <div className="py-5">
          <div className="flex items-center gap-2 mb-1">
            <MessageCircle className="h-4 w-4 text-green-600" />
            <span className="font-medium text-sm">WhatsApp</span>
            {whatsappSaved ? (
              <Badge variant="outline" className="text-green-700 border-green-300 bg-green-50">Configurado</Badge>
            ) : (
              <Badge variant="outline" className="text-slate-500">Não configurado</Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 mb-3">
            Informe seu número com DDD e código do país (ex: <span className="font-mono">+5548999990000</span>).
            Você receberá alertas via WhatsApp quando a extensão detectar palavras-chave.
          </p>
          <div className="flex gap-2">
            <Input
              placeholder="+5548999990000"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              className="font-mono max-w-xs"
            />
            <Button size="sm" onClick={handleSaveWhatsapp} disabled={whatsappLoading || whatsapp === whatsappSaved}>
              Salvar
            </Button>
            {whatsappSaved && whatsapp !== whatsappSaved && (
              <Button size="sm" variant="ghost" onClick={() => setWhatsapp(whatsappSaved)}>
                Cancelar
              </Button>
            )}
          </div>
          {whatsappSaved && whatsapp === whatsappSaved && (
            <p className="mt-2 text-xs text-green-700">✓ Número salvo: <span className="font-mono">{whatsappSaved}</span></p>
          )}
        </div>

      </CardContent>
    </Card>
  );
}

// ─── Página principal ────────────────────────────────────────────────────────

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <NotificationsSection />
      <OpenAISection />
    </div>
  );
}

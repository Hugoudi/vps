"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function ConfigBackupPage() {
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savingToDisk, setSavingToDisk] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [backupDirectory, setBackupDirectory] = useState("app\\backup");
  const [backupTime, setBackupTime] = useState("02:00");
  const [backupEnabled, setBackupEnabled] = useState(false);

  // OTP flow
  const [otpStep, setOtpStep] = useState<"idle" | "requested" | "verifying">("idle");
  const [otpCode, setOtpCode] = useState("");
  const [otpSending, setOtpSending] = useState(false);

  useEffect(() => {
    const loadSchedule = async () => {
      try {
        const res = await fetch("/api/backup/schedule", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.schedule?.time) setBackupTime(data.schedule.time);
        setBackupEnabled(!!data?.schedule?.enabled);
        if (data?.backupDirectory) setBackupDirectory(String(data.backupDirectory));
      } catch {
        // ignora falha de leitura inicial
      }
    };

    loadSchedule();
  }, []);

  const handleRequestOtp = async () => {
    setOtpSending(true);
    try {
      const res = await fetch("/api/backup/request-otp", { method: "POST" });
      if (!res.ok) {
        alert("Erro ao enviar código. Tente novamente.");
        return;
      }
      setOtpStep("requested");
      setOtpCode("");
    } finally {
      setOtpSending(false);
    }
  };

  const handleExport = async () => {
    if (otpStep !== "requested" || !otpCode.trim()) return;
    setExporting(true);
    try {
      const res = await fetch(`/api/backup?otp=${encodeURIComponent(otpCode.trim())}`, { method: "GET" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error ?? "Código inválido ou expirado.");
        if (data?.requireOtp) {
          setOtpStep("idle");
          setOtpCode("");
        }
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `backup-config-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setOtpStep("idle");
      setOtpCode("");
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async () => {
    if (!selectedFile) {
      alert("Selecione um arquivo de backup (.json).");
      return;
    }

    if (!confirm("Deseja restaurar este backup? Isso pode sobrescrever dados de configuração existentes.")) {
      return;
    }

    setImporting(true);
    try {
      const text = await selectedFile.text();
      const json = JSON.parse(text);

      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(json),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao restaurar backup.");
        return;
      }

      alert("Backup restaurado com sucesso.");
      setSelectedFile(null);
    } catch (error) {
      console.error(error);
      alert("Arquivo inválido ou erro ao restaurar backup.");
    } finally {
      setImporting(false);
    }
  };

  const handleSaveToDiskNow = async () => {
    setSavingToDisk(true);
    try {
      const res = await fetch("/api/backup/save", { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao fazer backup no disco.");
        return;
      }

      const data = await res.json();
      if (data?.backupDirectory) {
        setBackupDirectory(String(data.backupDirectory));
      }
      const warning = data?.warning ? `\n\nAviso: ${String(data.warning)}` : "";
      alert(
        `Backup FULL concluído com sucesso!\n\nPasta: ${data?.backupSetPath || "app\\backup"}\nBanco (${data?.databaseMode || "sql"}): ${data?.databaseFilePath || "database.sql"}\nAplicação: ${data?.applicationArchivePath || "application.zip"}${warning}`
      );
    } finally {
      setSavingToDisk(false);
    }
  };

  const handleSaveSchedule = async () => {
    if (!/^\d{2}:\d{2}$/.test(backupTime)) {
      alert("Informe um horário válido no formato HH:mm.");
      return;
    }

    setSavingSchedule(true);
    try {
      const res = await fetch("/api/backup/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: backupEnabled,
          time: backupTime,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao salvar agendamento.");
        return;
      }

      alert(backupEnabled ? "Backup automático ativado." : "Backup automático desativado.");
    } finally {
      setSavingSchedule(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Backup de Configurações</h1>
        <p className="text-sm text-slate-600">
          Exporte/restaure configurações e execute backup full (banco + aplicação) no servidor.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Exportar Backup</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-slate-600">
            Gera um arquivo JSON com as configurações atuais do sistema.
            Por segurança, um código de confirmação será enviado para o seu e-mail.
          </p>

          {otpStep === "idle" && (
            <Button onClick={handleRequestOtp} disabled={otpSending} variant="outline">
              {otpSending ? "Enviando código..." : "🔐 Solicitar código de confirmação"}
            </Button>
          )}

          {otpStep === "requested" && (
            <div className="space-y-3">
              <p className="text-sm font-medium text-slate-700">
                📧 Código enviado para seu e-mail. Insira abaixo para confirmar a exportação:
              </p>
              <div className="flex items-center gap-3">
                <Input
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="000000"
                  maxLength={6}
                  className="w-36 text-center text-lg font-mono tracking-widest"
                />
                <Button onClick={handleExport} disabled={exporting || otpCode.length < 6}>
                  {exporting ? "Gerando..." : "✅ Confirmar e Baixar"}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => { setOtpStep("idle"); setOtpCode(""); }}
                >
                  Cancelar
                </Button>
              </div>
              <p className="text-xs text-slate-400">O código expira em 15 minutos e é de uso único.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Fazer Backup no Servidor</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-slate-600">
            Gera backup full do sistema (dump do banco PostgreSQL + pacote da aplicação) e salva em disco.
          </p>
          <p className="text-xs text-slate-600">Pasta de destino: {backupDirectory}</p>
          <Button onClick={handleSaveToDiskNow} disabled={savingToDisk}>
            {savingToDisk ? "Executando..." : "Fazer Backup"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Backup Automático por Horário</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-slate-600">
            Defina um horário fixo para o sistema gerar backup automático diariamente.
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            <Input type="time" value={backupTime} onChange={(e) => setBackupTime(e.target.value)} />
            <label className="flex items-center gap-2 rounded-lg border border-[var(--app-border)] px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={backupEnabled}
                onChange={(e) => setBackupEnabled(e.target.checked)}
              />
              Ativar backup automático
            </label>
          </div>
          <Button onClick={handleSaveSchedule} disabled={savingSchedule}>
            {savingSchedule ? "Salvando..." : "Salvar Agendamento"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Restaurar Backup</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-slate-600">
            Selecione um arquivo de backup (.json) para restaurar configurações no sistema.
          </p>
          <div className="rounded-lg border border-[var(--app-border)] p-3">
            <input
              type="file"
              accept="application/json,.json"
              disabled={importing}
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="block w-full text-sm"
            />
            {selectedFile ? (
              <p className="mt-2 text-xs text-slate-600">Arquivo selecionado: {selectedFile.name}</p>
            ) : (
              <p className="mt-2 text-xs text-slate-600">Nenhum arquivo selecionado.</p>
            )}
          </div>
          <Button onClick={handleImport} disabled={importing || !selectedFile}>
            {importing ? "Restaurando..." : "Restaurar Backup"}
          </Button>
          {importing ? <p className="text-sm text-slate-600">Restaurando...</p> : null}
        </CardContent>
      </Card>

    </div>
  );
}

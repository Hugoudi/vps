"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";

type BankAccount = {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  saldoAtual: number;
  tipoConta?: string | null;
  titular: string;
  documentoTitular?: string | null;
  chavePix?: string | null;
  observacao?: string | null;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
};

const initialForm = {
  banco: "",
  agencia: "",
  conta: "",
  tipoConta: "",
  titular: "",
  documentoTitular: "",
  chavePix: "",
  observacao: "",
  ativo: true,
};

export default function ConfigContasBancariasPage() {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [activeTab, setActiveTab] = useState<"cadastro" | "saldo">("cadastro");
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [balanceAdjustments, setBalanceAdjustments] = useState<Record<string, string>>({});

  const loadAccounts = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/bank-accounts", { cache: "no-store" });
      const data = await res.json();
      setAccounts(data.accounts || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAccounts();
  }, []);

  const clearForm = () => {
    setForm(initialForm);
    setEditingId(null);
  };

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value || 0);

  const handleSave = async () => {
    if (!form.banco.trim() || !form.agencia.trim() || !form.conta.trim() || !form.titular.trim()) {
      alert("Preencha os campos obrigatórios: Banco, Agência, Conta e Titular.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        banco: form.banco,
        agencia: form.agencia,
        conta: form.conta,
        tipoConta: form.tipoConta || null,
        titular: form.titular,
        documentoTitular: form.documentoTitular || null,
        chavePix: form.chavePix || null,
        observacao: form.observacao || null,
        ativo: form.ativo,
      };

      const res = await fetch("/api/bank-accounts", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { id: editingId, ...payload } : payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao salvar conta bancária.");
        return;
      }

      clearForm();
      await loadAccounts();
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (account: BankAccount) => {
    setEditingId(account.id);
    setForm({
      banco: account.banco || "",
      agencia: account.agencia || "",
      conta: account.conta || "",
      tipoConta: account.tipoConta || "",
      titular: account.titular || "",
      documentoTitular: account.documentoTitular || "",
      chavePix: account.chavePix || "",
      observacao: account.observacao || "",
      ativo: account.ativo,
    });
  };

  const handleDelete = async (account: BankAccount) => {
    if (!confirm(`Deseja excluir a conta ${account.banco} / ${account.conta}?`)) return;

    setDeletingId(account.id);
    try {
      const res = await fetch("/api/bank-accounts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: account.id }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao excluir conta bancária.");
        return;
      }

      if (editingId === account.id) {
        clearForm();
      }
      await loadAccounts();
    } finally {
      setDeletingId(null);
    }
  };

  const handleApplyBalanceAdjustment = async (account: BankAccount) => {
    const raw = (balanceAdjustments[account.id] || "").replace(",", ".").trim();
    const adjustment = Number(raw || 0);

    if (!raw || Number.isNaN(adjustment) || adjustment === 0) {
      alert("Informe um ajuste válido (positivo ou negativo). Ex.: 1500,00 ou -250,00");
      return;
    }

    setAdjustingId(account.id);
    try {
      const res = await fetch("/api/bank-accounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: account.id,
          saldoAtual: Number(account.saldoAtual || 0) + adjustment,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao atualizar saldo.");
        return;
      }

      setBalanceAdjustments((prev) => ({ ...prev, [account.id]: "" }));
      await loadAccounts();
    } finally {
      setAdjustingId(null);
    }
  };

  const totalSaldo = accounts.reduce((sum, account) => sum + Number(account.saldoAtual || 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Cadastro de Conta Bancária</h1>
        <p className="text-sm text-slate-600">Cadastre e gerencie contas bancárias para uso no sistema.</p>
      </div>

      <div className="flex gap-2">
        <Button
          variant={activeTab === "cadastro" ? "default" : "outline"}
          onClick={() => setActiveTab("cadastro")}
        >
          Cadastro
        </Button>
        <Button
          variant={activeTab === "saldo" ? "default" : "outline"}
          onClick={() => setActiveTab("saldo")}
        >
          Saldo Bancário
        </Button>
      </div>

      {activeTab === "cadastro" ? (
      <>
      <Card>
        <CardHeader>
          <CardTitle>{editingId ? "Editar Conta Bancária" : "Nova Conta Bancária"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 md:grid-cols-2">
            <Input
              placeholder="Banco *"
              value={form.banco}
              onChange={(e) => setForm({ ...form, banco: e.target.value })}
            />
            <Input
              placeholder="Tipo da conta (corrente, poupança...)"
              value={form.tipoConta}
              onChange={(e) => setForm({ ...form, tipoConta: e.target.value })}
            />
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            <Input
              placeholder="Agência *"
              value={form.agencia}
              onChange={(e) => setForm({ ...form, agencia: e.target.value })}
            />
            <Input
              placeholder="Conta *"
              value={form.conta}
              onChange={(e) => setForm({ ...form, conta: e.target.value })}
            />
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            <Input
              placeholder="Titular *"
              value={form.titular}
              onChange={(e) => setForm({ ...form, titular: e.target.value })}
            />
            <Input
              placeholder="CPF/CNPJ do titular"
              value={form.documentoTitular}
              onChange={(e) => setForm({ ...form, documentoTitular: e.target.value })}
            />
          </div>

          <Input
            placeholder="Chave PIX"
            value={form.chavePix}
            onChange={(e) => setForm({ ...form, chavePix: e.target.value })}
          />

          <Textarea
            placeholder="Observação"
            value={form.observacao}
            onChange={(e) => setForm({ ...form, observacao: e.target.value })}
            rows={3}
          />

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.ativo}
              onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
            />
            Conta ativa
          </label>

          <div className="flex flex-wrap gap-2">
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Salvando..." : editingId ? "Atualizar" : "Salvar"}
            </Button>
            {editingId ? (
              <Button variant="outline" onClick={clearForm}>
                Cancelar
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contas Bancárias Cadastradas</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-slate-600">Carregando...</p>
          ) : accounts.length === 0 ? (
            <p className="text-sm text-slate-600">Nenhuma conta bancária cadastrada.</p>
          ) : (
            <ul className="space-y-3">
              {accounts.map((account) => (
                <li key={account.id} className="rounded-lg border border-[var(--app-border)] p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-semibold text-slate-900">
                        {account.banco} • Ag. {account.agencia} • C/C {account.conta}
                      </p>
                      <p className="text-sm text-slate-700">Titular: {account.titular}</p>
                      {account.documentoTitular ? (
                        <p className="text-xs text-slate-600">CPF/CNPJ: {account.documentoTitular}</p>
                      ) : null}
                      {account.chavePix ? <p className="text-xs text-slate-600">PIX: {account.chavePix}</p> : null}
                      {account.observacao ? (
                        <p className="text-xs text-slate-600 whitespace-pre-wrap">Obs: {account.observacao}</p>
                      ) : null}
                    </div>

                    <div className="flex flex-col items-end gap-2">
                      <Badge variant={account.ativo ? "success" : "secondary"}>
                        {account.ativo ? "Ativa" : "Inativa"}
                      </Badge>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => handleEdit(account)}>
                          Editar
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleDelete(account)}
                          disabled={deletingId === account.id}
                        >
                          {deletingId === account.id ? "Excluindo..." : "Excluir"}
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      </>
      ) : (
      <>
      <Card>
        <CardHeader>
          <CardTitle>Resumo de Saldo Bancário</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-3xl font-bold text-slate-900">{formatCurrency(totalSaldo)}</div>
          <p className="text-sm text-slate-600 mt-1">Soma do saldo atual de todas as contas cadastradas.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Saldo por Conta</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-slate-600">Carregando...</p>
          ) : accounts.length === 0 ? (
            <p className="text-sm text-slate-600">Nenhuma conta bancária cadastrada.</p>
          ) : (
            <ul className="space-y-3">
              {accounts.map((account) => (
                <li key={account.id} className="rounded-lg border border-[var(--app-border)] p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="font-semibold text-slate-900">
                        {account.banco} • Ag. {account.agencia} • C/C {account.conta}
                      </p>
                      <p className="text-sm text-slate-700">Titular: {account.titular}</p>
                      <p className="text-sm font-semibold text-slate-900">
                        Saldo atual: {formatCurrency(Number(account.saldoAtual || 0))}
                      </p>
                    </div>

                    <div className="w-full max-w-sm space-y-2">
                      <Input
                        placeholder="Ajuste de saldo (ex.: 1500,00 ou -250,00)"
                        value={balanceAdjustments[account.id] || ""}
                        onChange={(e) =>
                          setBalanceAdjustments((prev) => ({
                            ...prev,
                            [account.id]: e.target.value,
                          }))
                        }
                      />
                      <Button
                        size="sm"
                        onClick={() => handleApplyBalanceAdjustment(account)}
                        disabled={adjustingId === account.id}
                      >
                        {adjustingId === account.id ? "Atualizando..." : "Aplicar ajuste"}
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      </>
      )}
    </div>
  );
}

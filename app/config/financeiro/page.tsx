"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

type BankAccount = {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  titular: string;
  ativo: boolean;
  saldoAtual?: number;
};

type FinanceTransaction = {
  id: string;
  accountId: string;
  tipo: "entrada" | "saida";
  valor: number;
  descricao?: string | null;
  createdAt: string;
};

export default function ConfigFinanceiroPage() {
  const [activeTab, setActiveTab] = useState<"contas" | "saldos" | "movimentacoes">("contas");
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<FinanceTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingTransaction, setSavingTransaction] = useState(false);
  const [form, setForm] = useState({
    accountId: "",
    tipo: "entrada" as "entrada" | "saida",
    valor: "",
    descricao: "",
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [accountsRes, transactionsRes] = await Promise.all([
        fetch("/api/bank-accounts", { cache: "no-store" }),
        fetch("/api/finance-transactions", { cache: "no-store" }),
      ]);

      const accountsData = await accountsRes.json();
      const transactionsData = await transactionsRes.json();

      setAccounts(accountsData.accounts || []);
      setTransactions(transactionsData.transactions || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const activeAccounts = useMemo(() => accounts.filter((a) => a.ativo).length, [accounts]);
  const totalBalance = useMemo(
    () => accounts.reduce((sum, account) => sum + Number(account.saldoAtual || 0), 0),
    [accounts]
  );

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value || 0);

  const formatDateTime = (value: string) =>
    new Date(value).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const handleSaveTransaction = async () => {
    const valor = Number(String(form.valor).replace(",", "."));

    if (!form.accountId || !valor || valor <= 0) {
      alert("Preencha conta e valor positivo.");
      return;
    }

    setSavingTransaction(true);
    try {
      const res = await fetch("/api/finance-transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: form.accountId,
          tipo: form.tipo,
          valor,
          descricao: form.descricao || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao salvar movimentação.");
        return;
      }

      setForm({
        accountId: "",
        tipo: "entrada",
        valor: "",
        descricao: "",
      });

      await loadData();
    } finally {
      setSavingTransaction(false);
    }
  };

  const accountById = useMemo(() => {
    const map = new Map<string, BankAccount>();
    accounts.forEach((account) => map.set(account.id, account));
    return map;
  }, [accounts]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Cadastro Financeiro</h1>
        <p className="text-sm text-slate-600">Centralize os cadastros e informações financeiras do sistema.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Total de Contas</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-slate-900">{loading ? "—" : accounts.length}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Contas Ativas</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-slate-900">{loading ? "—" : activeAccounts}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Saldo Total</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-slate-900">{loading ? "—" : formatCurrency(totalBalance)}</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant={activeTab === "contas" ? "default" : "outline"} onClick={() => setActiveTab("contas")}>
          Contas
        </Button>
        <Button variant={activeTab === "saldos" ? "default" : "outline"} onClick={() => setActiveTab("saldos")}>
          Saldos
        </Button>
        <Button
          variant={activeTab === "movimentacoes" ? "default" : "outline"}
          onClick={() => setActiveTab("movimentacoes")}
        >
          Movimentações
        </Button>
      </div>

      {activeTab === "contas" ? (
        <Card>
          <CardHeader>
            <CardTitle>Cadastros Financeiros</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-slate-600">
              Gerencie contas bancárias e saldos do financeiro em um único fluxo.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/config/contas-bancarias">
                <Button>Gerenciar Contas Bancárias</Button>
              </Link>
              <Link href="/config/contas-bancarias">
                <Button variant="outline">Abrir Aba Saldo Bancário</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {activeTab === "saldos" ? (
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
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {account.banco} • Ag. {account.agencia} • C/C {account.conta}
                        </p>
                        <p className="text-sm text-slate-600">Titular: {account.titular}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm text-slate-600">Saldo atual</p>
                        <p className="font-semibold text-slate-900">{formatCurrency(Number(account.saldoAtual || 0))}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {activeTab === "movimentacoes" ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Nova Movimentação</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-2 md:grid-cols-2">
                <Select
                  value={form.accountId}
                  onChange={(e) => setForm((prev) => ({ ...prev, accountId: e.target.value }))}
                >
                  <option value="">Selecione a conta</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.banco} - Ag. {account.agencia} - C/C {account.conta}
                    </option>
                  ))}
                </Select>

                <Select
                  value={form.tipo}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      tipo: e.target.value === "saida" ? "saida" : "entrada",
                    }))
                  }
                >
                  <option value="entrada">Entrada</option>
                  <option value="saida">Saída</option>
                </Select>
              </div>

              <div className="grid gap-2 md:grid-cols-2">
                <Input
                  placeholder="Valor (ex.: 1200,50)"
                  value={form.valor}
                  onChange={(e) => setForm((prev) => ({ ...prev, valor: e.target.value }))}
                />
                <Input
                  placeholder="Descrição"
                  value={form.descricao}
                  onChange={(e) => setForm((prev) => ({ ...prev, descricao: e.target.value }))}
                />
              </div>

              <Button onClick={handleSaveTransaction} disabled={savingTransaction}>
                {savingTransaction ? "Salvando..." : "Salvar movimentação"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Histórico de Movimentações</CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-sm text-slate-600">Carregando...</p>
              ) : transactions.length === 0 ? (
                <p className="text-sm text-slate-600">Nenhuma movimentação registrada.</p>
              ) : (
                <ul className="space-y-3">
                  {transactions.map((tx) => {
                    const account = accountById.get(tx.accountId);
                    return (
                      <li key={tx.id} className="rounded-lg border border-[var(--app-border)] p-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold text-slate-900">
                              {account
                                ? `${account.banco} • Ag. ${account.agencia} • C/C ${account.conta}`
                                : "Conta não encontrada"}
                            </p>
                            <p className="text-sm text-slate-600">{tx.descricao || "Sem descrição"}</p>
                            <p className="text-xs text-slate-500">{formatDateTime(tx.createdAt)}</p>
                          </div>

                          <div className="text-right space-y-1">
                            <Badge variant={tx.tipo === "entrada" ? "success" : "danger"}>
                              {tx.tipo === "entrada" ? "Entrada" : "Saída"}
                            </Badge>
                            <p className="font-semibold text-slate-900">{formatCurrency(Number(tx.valor || 0))}</p>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

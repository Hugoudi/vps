"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PageHeader } from "@/components/ui/page-header";
import { Plus, Pencil, Trash2, ArrowUpCircle, ArrowDownCircle, ArrowLeftRight, Landmark, X, RefreshCw } from "lucide-react";

interface BankAccount {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  tipoConta?: string | null;
  titular: string;
  documentoTitular?: string | null;
  chavePix?: string | null;
  observacao?: string | null;
  saldoAtual: number;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Transaction {
  id: string;
  accountId: string;
  tipo: "entrada" | "saida";
  valor: number;
  descricao?: string | null;
  createdAt: string;
}

const fmt = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const fmtDate = (d: string) => new Date(d).toLocaleDateString("pt-BR");

const emptyAccount = () => ({
  banco: "",
  agencia: "",
  conta: "",
  tipoConta: "",
  titular: "",
  documentoTitular: "",
  chavePix: "",
  observacao: "",
  saldoAtual: 0,
  ativo: true,
});

export default function FinanceiroPage() {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string | "all">("all");

  // Modal conta
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [accountForm, setAccountForm] = useState(emptyAccount());
  const [savingAccount, setSavingAccount] = useState(false);

  // Modal transação
  const [showTxModal, setShowTxModal] = useState(false);
  const [txForm, setTxForm] = useState({ accountId: "", tipo: "entrada" as "entrada" | "saida", valor: "", descricao: "" });
  const [savingTx, setSavingTx] = useState(false);

  // Modal transferência
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferForm, setTransferForm] = useState({ fromAccountId: "", toAccountId: "", valor: "", descricao: "" });
  const [savingTransfer, setSavingTransfer] = useState(false);

  // Excluir transação
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);
  const [fixingTxId, setFixingTxId] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    const [accRes, txRes] = await Promise.all([
      fetch("/api/bank-accounts"),
      fetch("/api/finance-transactions"),
    ]);
    if (accRes.ok) setAccounts((await accRes.json()).accounts || []);
    if (txRes.ok) setTransactions((await txRes.json()).transactions || []);
    setLoading(false);
  }

  // ── Contas ──────────────────────────────────────────────────────────────

  function openNewAccount() {
    setEditingAccount(null);
    setAccountForm(emptyAccount());
    setShowAccountModal(true);
  }

  function openEditAccount(acc: BankAccount) {
    setEditingAccount(acc);
    setAccountForm({
      banco: acc.banco,
      agencia: acc.agencia,
      conta: acc.conta,
      tipoConta: acc.tipoConta || "",
      titular: acc.titular,
      documentoTitular: acc.documentoTitular || "",
      chavePix: acc.chavePix || "",
      observacao: acc.observacao || "",
      saldoAtual: acc.saldoAtual,
      ativo: acc.ativo,
    });
    setShowAccountModal(true);
  }

  async function handleSaveAccount() {
    if (!accountForm.banco || !accountForm.agencia || !accountForm.conta || !accountForm.titular) {
      alert("Preencha Banco, Agência, Conta e Titular.");
      return;
    }
    setSavingAccount(true);
    try {
      const method = editingAccount ? "PATCH" : "POST";
      const body = editingAccount ? { ...accountForm, id: editingAccount.id } : accountForm;
      const res = await fetch("/api/bank-accounts", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json();
        alert(d.error || "Erro ao salvar conta");
        return;
      }
      setShowAccountModal(false);
      load();
    } finally {
      setSavingAccount(false);
    }
  }

  async function handleDeleteAccount(id: string, banco: string) {
    if (!confirm(`Excluir a conta ${banco}?`)) return;
    const res = await fetch("/api/bank-accounts", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (res.ok) load();
    else alert("Erro ao excluir conta");
  }

  // ── Transações ──────────────────────────────────────────────────────────

  function openNewTx() {
    setTxForm({ accountId: accounts[0]?.id || "", tipo: "entrada", valor: "", descricao: "" });
    setShowTxModal(true);
  }

  async function handleSaveTx() {
    if (!txForm.accountId || !txForm.valor || Number(txForm.valor) <= 0) {
      alert("Selecione a conta e informe um valor positivo.");
      return;
    }
    setSavingTx(true);
    try {
      const res = await fetch("/api/finance-transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: txForm.accountId,
          tipo: txForm.tipo,
          valor: Number(txForm.valor),
          descricao: txForm.descricao || null,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        alert(d.error || "Erro ao registrar movimentação");
        return;
      }
      setShowTxModal(false);
      load();
    } finally {
      setSavingTx(false);
    }
  }

  function openNewTransfer() {
    const active = accounts.filter(a => a.ativo);
    setTransferForm({ fromAccountId: active[0]?.id || "", toAccountId: active[1]?.id || "", valor: "", descricao: "" });
    setShowTransferModal(true);
  }

  async function handleSaveTransfer() {
    if (!transferForm.fromAccountId || !transferForm.toAccountId || !transferForm.valor || Number(transferForm.valor) <= 0) {
      alert("Selecione as contas e informe um valor positivo.");
      return;
    }
    if (transferForm.fromAccountId === transferForm.toAccountId) {
      alert("Conta origem e destino não podem ser iguais.");
      return;
    }
    setSavingTransfer(true);
    try {
      const res = await fetch("/api/finance-transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: "transferencia",
          fromAccountId: transferForm.fromAccountId,
          toAccountId: transferForm.toAccountId,
          valor: Number(transferForm.valor),
          descricao: transferForm.descricao || null,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        alert(d.error || "Erro ao registrar transferência");
        return;
      }
      setShowTransferModal(false);
      load();
    } finally {
      setSavingTransfer(false);
    }
  }

  async function handleFixTipo(tx: Transaction) {
    const novoTipo = tx.tipo === "saida" ? "entrada" : "saida";
    const label = tx.descricao ? `"${tx.descricao}"` : `de ${fmt(tx.valor)}`;
    if (!confirm(`Corrigir movimentação ${label}\nTrocar de ${tx.tipo.toUpperCase()} para ${novoTipo.toUpperCase()}?\nO saldo será ajustado automaticamente.`)) return;
    setFixingTxId(tx.id);
    try {
      const res = await fetch("/api/finance-transactions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "fix-tipo", id: tx.id, tipo: novoTipo }),
      });
      if (!res.ok) {
        const d = await res.json();
        alert(d.error || "Erro ao corrigir movimentação");
        return;
      }
      load();
    } finally {
      setFixingTxId(null);
    }
  }

  async function handleDeleteTx(tx: Transaction) {
    const label = tx.descricao ? `"${tx.descricao}"` : `de ${fmt(tx.valor)}`;
    if (!confirm(`Excluir a movimentação ${label}?\nO efeito no saldo será revertido automaticamente.`)) return;
    setDeletingTxId(tx.id);
    try {
      const res = await fetch("/api/finance-transactions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: tx.id }),
      });
      if (!res.ok) {
        const d = await res.json();
        alert(d.error || "Erro ao excluir movimentação");
        return;
      }
      load();
    } finally {
      setDeletingTxId(null);
    }
  }

  const totalSaldo = accounts.filter(a => a.ativo).reduce((s, a) => s + a.saldoAtual, 0);

  const visibleTx = transactions.filter(
    (t) => selectedAccountId === "all" || t.accountId === selectedAccountId
  );

  const accountName = (id: string) => {
    const a = accounts.find(x => x.id === id);
    return a ? `${a.banco} – ${a.conta}` : id;
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="animate-pulse space-y-3">
            <div className="h-4 w-48 rounded bg-slate-200" />
            <div className="h-3 w-80 rounded bg-slate-200" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Financeiro" />

      {/* ── Resumo saldo total ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-slate-500 mb-1">Saldo Total</p>
            <p className="text-2xl font-bold" style={{ color: "var(--app-accent)" }}>{fmt(totalSaldo)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-slate-500 mb-1">Contas Ativas</p>
            <p className="text-2xl font-bold">{accounts.filter(a => a.ativo).length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs text-slate-500 mb-1">Movimentações</p>
            <p className="text-2xl font-bold">{transactions.length}</p>
          </CardContent>
        </Card>
      </div>

      {/* ── Contas bancárias ── */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Landmark className="h-4 w-4" /> Contas Bancárias
          </CardTitle>
          <Button size="sm" onClick={openNewAccount}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Nova Conta
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {accounts.length === 0 ? (
            <p className="text-sm text-slate-500 px-6 py-4">Nenhuma conta cadastrada.</p>
          ) : (
            <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Banco</TH>
                  <TH>Agência / Conta</TH>
                  <TH>Titular</TH>
                  <TH>Tipo</TH>
                  <TH>Chave Pix</TH>
                  <TH className="text-right">Saldo</TH>
                  <TH>Status</TH>
                  <TH></TH>
                </TR>
              </THead>
              <TBody>
                {accounts.map(acc => (
                  <TR key={acc.id}>
                    <TD className="font-medium">{acc.banco}</TD>
                    <TD>{acc.agencia} / {acc.conta}</TD>
                    <TD>{acc.titular}</TD>
                    <TD>{acc.tipoConta || "—"}</TD>
                    <TD>{acc.chavePix || "—"}</TD>
                    <TD className="text-right font-semibold">{fmt(acc.saldoAtual)}</TD>
                    <TD>
                      <Badge variant={acc.ativo ? "success" : "secondary"}>
                        {acc.ativo ? "Ativa" : "Inativa"}
                      </Badge>
                    </TD>
                    <TD>
                      <div className="flex gap-1">
                        <button onClick={() => openEditAccount(acc)} className="p-1 rounded hover:bg-slate-100">
                          <Pencil className="h-3.5 w-3.5 text-slate-500" />
                        </button>
                        <button onClick={() => handleDeleteAccount(acc.id, acc.banco)} className="p-1 rounded hover:bg-red-50">
                          <Trash2 className="h-3.5 w-3.5 text-red-400" />
                        </button>
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Movimentações ── */}
      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3 pb-3">
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle className="text-base font-semibold">Movimentações</CardTitle>
            <select
              className="text-xs border rounded px-2 py-1"
              value={selectedAccountId}
              onChange={e => setSelectedAccountId(e.target.value)}
            >
              <option value="all">Todas as contas</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>{a.banco} – {a.conta}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={openNewTransfer} disabled={accounts.filter(a => a.ativo).length < 2}>
              <ArrowLeftRight className="h-3.5 w-3.5 mr-1 shrink-0" /> Transferência
            </Button>
            <Button size="sm" onClick={openNewTx} disabled={accounts.length === 0}>
              <Plus className="h-3.5 w-3.5 mr-1 shrink-0" /> Nova Movimentação
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {visibleTx.length === 0 ? (
            <p className="text-sm text-slate-500 px-6 py-4">Nenhuma movimentação registrada.</p>
          ) : (
            <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Data</TH>
                  <TH>Conta</TH>
                  <TH>Tipo</TH>
                  <TH>Descrição</TH>
                  <TH className="text-right">Valor</TH>
                  <TH></TH>
                </TR>
              </THead>
              <TBody>
                {visibleTx.map(tx => (
                  <TR key={tx.id}>
                    <TD>{fmtDate(tx.createdAt)}</TD>
                    <TD>{accountName(tx.accountId)}</TD>
                    <TD>
                      {tx.tipo === "entrada" ? (
                        <span className="flex items-center gap-1 text-green-600 font-medium text-xs">
                          <ArrowUpCircle className="h-3.5 w-3.5" /> Entrada
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-red-500 font-medium text-xs">
                          <ArrowDownCircle className="h-3.5 w-3.5" /> Saída
                        </span>
                      )}
                    </TD>
                    <TD>{tx.descricao || "—"}</TD>
                    <TD className={`text-right font-semibold ${tx.tipo === "entrada" ? "text-green-600" : "text-red-500"}`}>
                      {tx.tipo === "entrada" ? "+" : "−"}{fmt(tx.valor)}
                    </TD>
                    <TD>
                      <div className="flex gap-1">
                        <button
                          onClick={() => handleFixTipo(tx)}
                          disabled={fixingTxId === tx.id}
                          className="p-1 rounded hover:bg-blue-50 disabled:opacity-40"
                          title={tx.tipo === "saida" ? "Corrigir para Entrada" : "Corrigir para Saída"}
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-blue-400" />
                        </button>
                        <button
                          onClick={() => handleDeleteTx(tx)}
                          disabled={deletingTxId === tx.id}
                          className="p-1 rounded hover:bg-red-50 disabled:opacity-40"
                          title="Excluir movimentação"
                        >
                          <X className="h-3.5 w-3.5 text-red-400" />
                        </button>
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Modal Conta Bancária ── */}
      <Dialog open={showAccountModal} onOpenChange={setShowAccountModal}>
        <DialogContent className="max-w-lg">
          <DialogTitle>{editingAccount ? "Editar Conta" : "Nova Conta Bancária"}</DialogTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
            <div className="col-span-2">
              <label className="text-xs font-medium mb-1 block">Banco *</label>
              <Input value={accountForm.banco} onChange={e => setAccountForm(f => ({ ...f, banco: e.target.value }))} placeholder="Ex: Bradesco" />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Agência *</label>
              <Input value={accountForm.agencia} onChange={e => setAccountForm(f => ({ ...f, agencia: e.target.value }))} placeholder="0001" />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Conta *</label>
              <Input value={accountForm.conta} onChange={e => setAccountForm(f => ({ ...f, conta: e.target.value }))} placeholder="12345-6" />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Tipo de Conta</label>
              <Input value={accountForm.tipoConta || ""} onChange={e => setAccountForm(f => ({ ...f, tipoConta: e.target.value }))} placeholder="Corrente / Poupança" />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Saldo Inicial (R$)</label>
              <Input type="number" value={accountForm.saldoAtual} onChange={e => setAccountForm(f => ({ ...f, saldoAtual: Number(e.target.value) }))} />
            </div>
            <div className="col-span-2">
              <label className="text-xs font-medium mb-1 block">Titular *</label>
              <Input value={accountForm.titular} onChange={e => setAccountForm(f => ({ ...f, titular: e.target.value }))} placeholder="Nome do titular" />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">CPF/CNPJ Titular</label>
              <Input value={accountForm.documentoTitular || ""} onChange={e => setAccountForm(f => ({ ...f, documentoTitular: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Chave Pix</label>
              <Input value={accountForm.chavePix || ""} onChange={e => setAccountForm(f => ({ ...f, chavePix: e.target.value }))} />
            </div>
            <div className="col-span-2">
              <label className="text-xs font-medium mb-1 block">Observação</label>
              <Input value={accountForm.observacao || ""} onChange={e => setAccountForm(f => ({ ...f, observacao: e.target.value }))} />
            </div>
            <div className="col-span-2 flex items-center gap-2">
              <input type="checkbox" id="ativo" checked={accountForm.ativo} onChange={e => setAccountForm(f => ({ ...f, ativo: e.target.checked }))} />
              <label htmlFor="ativo" className="text-sm">Conta ativa</label>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowAccountModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveAccount} disabled={savingAccount}>
              {savingAccount ? "Salvando..." : "Salvar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Modal Transferência ── */}
      <Dialog open={showTransferModal} onOpenChange={setShowTransferModal}>
        <DialogContent className="max-w-sm">
          <DialogTitle className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4" /> Transferência entre Contas
          </DialogTitle>
          <div className="space-y-3 mt-2">
            <div>
              <label className="text-xs font-medium mb-1 block">Conta Origem *</label>
              <select
                className="w-full border rounded px-3 py-2 text-sm"
                value={transferForm.fromAccountId}
                onChange={e => setTransferForm(f => ({ ...f, fromAccountId: e.target.value }))}
              >
                <option value="">Selecione...</option>
                {accounts.filter(a => a.ativo).map(a => (
                  <option key={a.id} value={a.id}>{a.banco} – {a.conta} ({fmt(a.saldoAtual)})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Conta Destino *</label>
              <select
                className="w-full border rounded px-3 py-2 text-sm"
                value={transferForm.toAccountId}
                onChange={e => setTransferForm(f => ({ ...f, toAccountId: e.target.value }))}
              >
                <option value="">Selecione...</option>
                {accounts.filter(a => a.ativo && a.id !== transferForm.fromAccountId).map(a => (
                  <option key={a.id} value={a.id}>{a.banco} – {a.conta} ({fmt(a.saldoAtual)})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Valor (R$) *</label>
              <Input type="number" min="0.01" step="0.01" value={transferForm.valor} onChange={e => setTransferForm(f => ({ ...f, valor: e.target.value }))} placeholder="0,00" />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Descrição</label>
              <Input value={transferForm.descricao} onChange={e => setTransferForm(f => ({ ...f, descricao: e.target.value }))} placeholder="Transferência entre contas" />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowTransferModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveTransfer} disabled={savingTransfer}>
              {savingTransfer ? "Transferindo..." : "Transferir"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Modal Nova Movimentação ── */}
      <Dialog open={showTxModal} onOpenChange={setShowTxModal}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Nova Movimentação</DialogTitle>
          <div className="space-y-3 mt-2">
            <div>
              <label className="text-xs font-medium mb-1 block">Conta *</label>
              <select
                className="w-full border rounded px-3 py-2 text-sm"
                value={txForm.accountId}
                onChange={e => setTxForm(f => ({ ...f, accountId: e.target.value }))}
              >
                <option value="">Selecione...</option>
                {accounts.filter(a => a.ativo).map(a => (
                  <option key={a.id} value={a.id}>{a.banco} – {a.conta}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Tipo *</label>
              <div className="flex gap-3">
                <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                  <input type="radio" name="tipo" value="entrada" checked={txForm.tipo === "entrada"} onChange={() => setTxForm(f => ({ ...f, tipo: "entrada" }))} />
                  <span className="text-green-600 font-medium">Entrada</span>
                </label>
                <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                  <input type="radio" name="tipo" value="saida" checked={txForm.tipo === "saida"} onChange={() => setTxForm(f => ({ ...f, tipo: "saida" }))} />
                  <span className="text-red-500 font-medium">Saída</span>
                </label>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Valor (R$) *</label>
              <Input type="number" min="0.01" step="0.01" value={txForm.valor} onChange={e => setTxForm(f => ({ ...f, valor: e.target.value }))} placeholder="0,00" />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Descrição</label>
              <Input value={txForm.descricao} onChange={e => setTxForm(f => ({ ...f, descricao: e.target.value }))} placeholder="Opcional" />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" onClick={() => setShowTxModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveTx} disabled={savingTx}>
              {savingTx ? "Salvando..." : "Registrar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

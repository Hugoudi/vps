import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { randomUUID } from "crypto";
import { requirePermission } from "@/lib/auth";
import { upsertSetting } from "@/lib/settings";
import { z } from "zod";

const financeTransactionSchema = z.object({
  tipo: z.string().optional(),
  accountId: z.string().optional(),
  fromAccountId: z.string().optional(),
  toAccountId: z.string().optional(),
  valor: z.any().optional(),
  descricao: z.string().optional(),
  id: z.string().optional(),
  action: z.string().optional(),
}).passthrough();

type BankAccount = {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  saldoAtual: number;
  ativo: boolean;
};

type FinanceTransaction = {
  id: string;
  accountId: string;
  tipo: "entrada" | "saida";
  valor: number;
  descricao?: string | null;
  createdAt: string;
};

const ACCOUNTS_KEY = "BANK_ACCOUNTS";
const TRANSACTIONS_KEY = "BANK_TRANSACTIONS";

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

async function loadAccounts(orgId: string | null): Promise<BankAccount[]> {
  const setting = await prisma.appSettings.findFirst({ where: { key: ACCOUNTS_KEY, organizationId: orgId } });
  const list = parseJson<BankAccount[]>(setting?.value, []);
  return Array.isArray(list)
    ? list.map((item) => ({ ...item, saldoAtual: Number(item?.saldoAtual || 0) }))
    : [];
}

async function saveAccounts(accounts: BankAccount[], orgId: string | null) {
  await upsertSetting(ACCOUNTS_KEY, JSON.stringify(accounts), orgId);
}

async function loadTransactions(orgId: string | null): Promise<FinanceTransaction[]> {
  const setting = await prisma.appSettings.findFirst({ where: { key: TRANSACTIONS_KEY, organizationId: orgId } });
  const list = parseJson<FinanceTransaction[]>(setting?.value, []);
  return Array.isArray(list)
    ? list.map((item) => ({
        ...item,
        valor: Number(item?.valor || 0),
        tipo: item?.tipo === "saida" ? "saida" : "entrada",
      }))
    : [];
}

async function saveTransactions(transactions: FinanceTransaction[], orgId: string | null) {
  await upsertSetting(TRANSACTIONS_KEY, JSON.stringify(transactions), orgId);
}

export async function GET() {
  try {
    const [user, err] = await requirePermission("canAccessConfig");
    if (err) return err;
    const orgId = user.organizationId ?? null;
    const transactions = await loadTransactions(orgId);
    const sorted = [...transactions].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    return NextResponse.json({ transactions: sorted });
  } catch (error) {
    console.error("Erro ao buscar movimentações financeiras:", error);
    return NextResponse.json({ error: "Falha ao buscar movimentações" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const body = financeTransactionSchema.parse(await request.json());

    // ── Transferência entre contas ───────────────────────────────────────
    if (body?.tipo === "transferencia") {
      const fromId = String(body?.fromAccountId || "").trim();
      const toId   = String(body?.toAccountId   || "").trim();
      const valor  = Number(body?.valor || 0);
      const descricao = String(body?.descricao || "").trim() || null;

      if (!fromId || !toId || valor <= 0) {
        return NextResponse.json({ error: "Informe conta origem, conta destino e valor positivo." }, { status: 400 });
      }
      if (fromId === toId) {
        return NextResponse.json({ error: "Conta origem e destino não podem ser iguais." }, { status: 400 });
      }

      const [accounts, transactions] = await Promise.all([loadAccounts(orgId), loadTransactions(orgId)]);
      const fromIdx = accounts.findIndex((a) => a.id === fromId);
      const toIdx   = accounts.findIndex((a) => a.id === toId);

      if (fromIdx < 0) return NextResponse.json({ error: "Conta origem não encontrada." }, { status: 404 });
      if (toIdx   < 0) return NextResponse.json({ error: "Conta destino não encontrada." }, { status: 404 });

      const fromBalance = Number(accounts[fromIdx].saldoAtual || 0) - valor;
      if (fromBalance < 0) {
        const sf = Number(accounts[fromIdx].saldoAtual || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
        return NextResponse.json({ error: `Saldo insuficiente na conta origem. Saldo atual: R$ ${sf}` }, { status: 400 });
      }

      accounts[fromIdx] = { ...accounts[fromIdx], saldoAtual: fromBalance };
      accounts[toIdx]   = { ...accounts[toIdx],   saldoAtual: Number(accounts[toIdx].saldoAtual || 0) + valor };

      const now = new Date().toISOString();
      const label = descricao || `Transferência entre contas`;
      transactions.push(
        { id: randomUUID(), accountId: fromId, tipo: "saida",   valor, descricao: label, createdAt: now },
        { id: randomUUID(), accountId: toId,   tipo: "entrada", valor, descricao: label, createdAt: now },
      );

      await Promise.all([saveAccounts(accounts, orgId), saveTransactions(transactions, orgId)]);
      return NextResponse.json({ ok: true }, { status: 201 });
    }

    // ── Entrada ou Saída simples ─────────────────────────────────────────
    const accountId = String(body?.accountId || "").trim();
    const tipo = body?.tipo === "saida" ? "saida" : "entrada";
    const valor = Number(body?.valor || 0);
    const descricao = String(body?.descricao || "").trim() || null;

    if (!accountId || !valor || valor <= 0) {
      return NextResponse.json(
        { error: "Campos obrigatórios: conta e valor positivo." },
        { status: 400 }
      );
    }

    const [accounts, transactions] = await Promise.all([loadAccounts(orgId), loadTransactions(orgId)]);
    const accountIndex = accounts.findIndex((item) => item.id === accountId);

    if (accountIndex < 0) {
      return NextResponse.json({ error: "Conta bancária não encontrada." }, { status: 404 });
    }

    const account = accounts[accountIndex];
    const delta = tipo === "entrada" ? valor : -valor;
    const nextBalance = Number(account.saldoAtual || 0) + delta;

    if (nextBalance < 0) {
      return NextResponse.json({ error: "Saldo insuficiente para saída." }, { status: 400 });
    }

    accounts[accountIndex] = {
      ...account,
      saldoAtual: nextBalance,
    };

    const transaction: FinanceTransaction = {
      id: randomUUID(),
      accountId,
      tipo,
      valor,
      descricao,
      createdAt: new Date().toISOString(),
    };

    transactions.push(transaction);

    await Promise.all([saveAccounts(accounts, orgId), saveTransactions(transactions, orgId)]);

    return NextResponse.json({ transaction }, { status: 201 });
  } catch (error) {
    console.error("Erro ao registrar movimentação financeira:", error);
    return NextResponse.json({ error: "Falha ao registrar movimentação" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const body = financeTransactionSchema.parse(await request.json());

    const txId = String(body?.id || "").trim();
    if (!txId) {
      return NextResponse.json({ error: "ID da transação é obrigatório." }, { status: 400 });
    }

    const [accounts, transactions] = await Promise.all([loadAccounts(orgId), loadTransactions(orgId)]);

    const txIndex = transactions.findIndex((t) => t.id === txId);
    if (txIndex < 0) {
      return NextResponse.json({ error: "Transação não encontrada." }, { status: 404 });
    }

    const tx = transactions[txIndex];
    const accountIndex = accounts.findIndex((a) => a.id === tx.accountId);

    // Reverter o efeito da transação no saldo
    if (accountIndex >= 0) {
      const delta = tx.tipo === "entrada" ? -tx.valor : tx.valor;
      accounts[accountIndex] = {
        ...accounts[accountIndex],
        saldoAtual: Number(accounts[accountIndex].saldoAtual || 0) + delta,
      };
    }

    transactions.splice(txIndex, 1);

    await Promise.all([saveAccounts(accounts, orgId), saveTransactions(transactions, orgId)]);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Erro ao excluir transação:", error);
    return NextResponse.json({ error: "Falha ao excluir transação" }, { status: 500 });
  }
}

// PATCH — corrige transações de empenho que ficaram com tipo errado (saida→entrada)
export async function PATCH(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const body = financeTransactionSchema.parse(await request.json());

    // Corrigir tipo de uma transação específica
    if (body?.action === "fix-tipo") {
      const txId  = String(body?.id   || "").trim();
      const novoTipo = body?.tipo === "saida" ? "saida" : "entrada";
      if (!txId) return NextResponse.json({ error: "ID obrigatório." }, { status: 400 });

      const [accounts, transactions] = await Promise.all([loadAccounts(orgId), loadTransactions(orgId)]);
      const txIndex = transactions.findIndex((t) => t.id === txId);
      if (txIndex < 0) return NextResponse.json({ error: "Transação não encontrada." }, { status: 404 });

      const tx = transactions[txIndex];
      if (tx.tipo === novoTipo) return NextResponse.json({ ok: true, changed: false });

      const accountIndex = accounts.findIndex((a) => a.id === tx.accountId);
      if (accountIndex >= 0) {
        // Reverter o efeito antigo e aplicar o novo
        const revert = tx.tipo === "entrada" ? -tx.valor : tx.valor;
        const apply  = novoTipo === "entrada"  ?  tx.valor : -tx.valor;
        accounts[accountIndex] = {
          ...accounts[accountIndex],
          saldoAtual: Number(accounts[accountIndex].saldoAtual || 0) + revert + apply,
        };
      }

      transactions[txIndex] = { ...tx, tipo: novoTipo };
      await Promise.all([saveAccounts(accounts, orgId), saveTransactions(transactions, orgId)]);
      return NextResponse.json({ ok: true, changed: true });
    }

    return NextResponse.json({ error: "Ação não reconhecida." }, { status: 400 });
  } catch (error) {
    console.error("Erro ao corrigir transação:", error);
    return NextResponse.json({ error: "Falha ao corrigir transação" }, { status: 500 });
  }
}

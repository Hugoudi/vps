import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { randomUUID } from "crypto";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

const bankAccountCreateSchema = z.object({
  banco: z.string().optional(),
  agencia: z.string().optional(),
  conta: z.string().optional(),
  titular: z.string().optional(),
  saldoAtual: z.any().optional(),
  tipoConta: z.string().optional(),
  documentoTitular: z.string().optional(),
  chavePix: z.string().optional(),
  observacao: z.string().optional(),
  ativo: z.boolean().optional(),
}).passthrough();

const bankAccountUpdateSchema = z.object({
  id: z.string().optional(),
  banco: z.string().optional(),
  agencia: z.string().optional(),
  conta: z.string().optional(),
  titular: z.string().optional(),
  saldoAtual: z.any().optional(),
  tipoConta: z.string().optional(),
  documentoTitular: z.string().optional(),
  chavePix: z.string().optional(),
  observacao: z.string().optional(),
  ativo: z.boolean().optional(),
}).passthrough();

const bankAccountDeleteSchema = z.object({
  id: z.string().optional(),
}).passthrough();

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

const SETTINGS_KEY = "BANK_ACCOUNTS";

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseAccounts(raw: string | null | undefined): BankAccount[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as any[]).map((acc) => ({
      ...acc,
      saldoAtual: Number(acc?.saldoAtual || 0),
    })) as BankAccount[];
  } catch {
    return [];
  }
}

async function loadAccounts(orgId: string | null): Promise<BankAccount[]> {
  const setting = await prisma.appSettings.findFirst({ where: { key: SETTINGS_KEY, organizationId: orgId } });
  return parseAccounts(setting?.value);
}

async function saveAccounts(accounts: BankAccount[], orgId: string | null) {
  const existing = await prisma.appSettings.findFirst({
    where: { key: SETTINGS_KEY, organizationId: orgId },
  });
  const value = JSON.stringify(accounts);
  if (existing) {
    await prisma.appSettings.update({ where: { id: existing.id }, data: { value } });
  } else {
    await prisma.appSettings.create({ data: { key: SETTINGS_KEY, value, organizationId: orgId } });
  }
}

export async function GET() {
  try {
    const [user, err] = await requirePermission("canAccessConfig");
    if (err) return err;
    const orgId = user.organizationId ?? null;
    const accounts = await loadAccounts(orgId);
    return NextResponse.json({ accounts });
  } catch (error) {
    console.error("Erro ao buscar contas bancárias:", error);
    return NextResponse.json({ error: "Falha ao buscar contas bancárias" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const body = bankAccountCreateSchema.parse(await request.json());

    const banco = normalizeText(body?.banco);
    const agencia = normalizeText(body?.agencia);
    const conta = normalizeText(body?.conta);
    const titular = normalizeText(body?.titular);

    if (!banco || !agencia || !conta || !titular) {
      return NextResponse.json(
        { error: "Campos obrigatórios: banco, agência, conta e titular." },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const account: BankAccount = {
      id: randomUUID(),
      banco,
      agencia,
      conta,
      saldoAtual: Number(body?.saldoAtual || 0),
      tipoConta: normalizeText(body?.tipoConta) || null,
      titular,
      documentoTitular: normalizeText(body?.documentoTitular) || null,
      chavePix: normalizeText(body?.chavePix) || null,
      observacao: normalizeText(body?.observacao) || null,
      ativo: body?.ativo !== false,
      createdAt: now,
      updatedAt: now,
    };

    const accounts = await loadAccounts(orgId);
    accounts.push(account);
    await saveAccounts(accounts, orgId);

    return NextResponse.json({ account }, { status: 201 });
  } catch (error) {
    console.error("Erro ao criar conta bancária:", error);
    return NextResponse.json({ error: "Falha ao criar conta bancária" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const body = bankAccountUpdateSchema.parse(await request.json());
    const id = normalizeText(body?.id);

    if (!id) {
      return NextResponse.json({ error: "ID é obrigatório." }, { status: 400 });
    }

    const accounts = await loadAccounts(orgId);
    const index = accounts.findIndex((acc) => acc.id === id);

    if (index < 0) {
      return NextResponse.json({ error: "Conta bancária não encontrada." }, { status: 404 });
    }

    const current = accounts[index];

    const updated: BankAccount = {
      ...current,
      banco: body?.banco !== undefined ? normalizeText(body.banco) : current.banco,
      agencia: body?.agencia !== undefined ? normalizeText(body.agencia) : current.agencia,
      conta: body?.conta !== undefined ? normalizeText(body.conta) : current.conta,
      saldoAtual: body?.saldoAtual !== undefined ? Number(body.saldoAtual || 0) : Number(current.saldoAtual || 0),
      tipoConta: body?.tipoConta !== undefined ? normalizeText(body.tipoConta) || null : current.tipoConta,
      titular: body?.titular !== undefined ? normalizeText(body.titular) : current.titular,
      documentoTitular:
        body?.documentoTitular !== undefined
          ? normalizeText(body.documentoTitular) || null
          : current.documentoTitular,
      chavePix: body?.chavePix !== undefined ? normalizeText(body.chavePix) || null : current.chavePix,
      observacao: body?.observacao !== undefined ? normalizeText(body.observacao) || null : current.observacao,
      ativo: body?.ativo !== undefined ? !!body.ativo : current.ativo,
      updatedAt: new Date().toISOString(),
    };

    if (!updated.banco || !updated.agencia || !updated.conta || !updated.titular) {
      return NextResponse.json(
        { error: "Campos obrigatórios: banco, agência, conta e titular." },
        { status: 400 }
      );
    }

    accounts[index] = updated;
    await saveAccounts(accounts, orgId);

    return NextResponse.json({ account: updated });
  } catch (error) {
    console.error("Erro ao atualizar conta bancária:", error);
    return NextResponse.json({ error: "Falha ao atualizar conta bancária" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const [user, permErr] = await requirePermission("canAccessConfig");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const body = bankAccountDeleteSchema.parse(await request.json());
    const id = normalizeText(body?.id);

    if (!id) {
      return NextResponse.json({ error: "ID é obrigatório." }, { status: 400 });
    }

    const accounts = await loadAccounts(orgId);
    const filtered = accounts.filter((acc) => acc.id !== id);

    if (filtered.length === accounts.length) {
      return NextResponse.json({ error: "Conta bancária não encontrada." }, { status: 404 });
    }

    await saveAccounts(filtered, orgId);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao excluir conta bancária:", error);
    return NextResponse.json({ error: "Falha ao excluir conta bancária" }, { status: 500 });
  }
}

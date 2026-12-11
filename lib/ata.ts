import { addDays, differenceInCalendarDays, isAfter, isBefore, startOfDay } from "date-fns";
import { z } from "zod";

export function canEmpenhar({ contratada, empenhada, novaQuantidade }: { contratada: number; empenhada: number; novaQuantidade: number }) {
  const saldo = contratada - empenhada;
  if (novaQuantidade <= 0) return { ok: false, reason: "Quantidade deve ser positiva" };
  if (novaQuantidade > saldo) return { ok: false, reason: "Quantidade excede saldo a empenhar" };
  return { ok: true, novoEmpenhado: empenhada + novaQuantidade };
}

export function canEntregar({ empenhada, entregue, novaQuantidade }: { empenhada: number; entregue: number; novaQuantidade: number }) {
  const saldo = empenhada - entregue;
  if (novaQuantidade <= 0) return { ok: false, reason: "Quantidade deve ser positiva" };
  if (novaQuantidade > saldo) return { ok: false, reason: "Quantidade excede saldo empenhado" };
  return { ok: true, novoEntregue: entregue + novaQuantidade };
}

export type Alert = { type: "VENCIMENTO" | "VENCIDA"; daysRemaining: number | null };

export function generateAlerts({ dataFim, diasAviso, hoje = new Date() }: { dataFim: Date; diasAviso: number[]; hoje?: Date }): Alert[] {
  const normalizedHoje = startOfDay(hoje);
  const normalizedFim = startOfDay(dataFim);

  if (isAfter(normalizedHoje, normalizedFim)) {
    return [{ type: "VENCIDA", daysRemaining: null }];
  }

  const daysRemaining = differenceInCalendarDays(normalizedFim, normalizedHoje);
  const alerts: Alert[] = [];

  diasAviso.forEach((dia) => {
    if (dia === daysRemaining) {
      alerts.push({ type: "VENCIMENTO", daysRemaining: dia });
    }
  });

  return alerts;
}

export const IaSuggestionPayload = z.object({
  itemDescription: z.string(),
  catalog: z.array(z.object({ id: z.string(), name: z.string(), description: z.string().optional() })),
});

export function ensureSuggestionUsesCatalog({ chosenProductId, catalogIds }: { chosenProductId?: string | null; catalogIds: string[] }) {
  if (!chosenProductId) return { ok: false, reason: "Sem produto escolhido" };
  const allowed = new Set(catalogIds);
  if (!allowed.has(chosenProductId)) {
    return { ok: false, reason: "Produto não pertence ao catálogo" };
  }
  return { ok: true };
}

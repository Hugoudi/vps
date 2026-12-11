import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number | null | undefined) {
  if (value === null || value === undefined) return "-";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function formatDate(date?: Date | string | null) {
  if (!date) return "-";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("pt-BR");
}

export function generateSlug(text: string, maxLength = 80): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, maxLength);
}

export function getBaseUrl(): string {
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/**
 * Retorna a data de ontem no fuso horário do Brasil (America/Sao_Paulo),
 * formatada como YYYY-MM-DD. Útil para o PNCP, que publica contratos do dia anterior.
 */
/**
 * Último dia útil relativo a hoje no fuso do Brasil (YYYY-MM-DD).
 * Seg→sexta anterior ... Sex→quinta; Sáb/Dom nunca são retornados —
 * o PNCP quase não publica em fim de semana, então a "última leva
 * fresca" de homologações é sempre a de um dia útil.
 */
export function getLastBusinessDayBrasil(): string {
  const ontem = new Date(getYesterdayBrasil() + "T12:00:00");
  while (ontem.getDay() === 0 || ontem.getDay() === 6) {
    ontem.setDate(ontem.getDate() - 1);
  }
  return ontem.toISOString().slice(0, 10);
}

export function getYesterdayBrasil(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(new Date());
  const y = parseInt(parts.find((p) => p.type === "year")?.value ?? "0", 10);
  const m = parseInt(parts.find((p) => p.type === "month")?.value ?? "0", 10);
  const d = parseInt(parts.find((p) => p.type === "day")?.value ?? "0", 10);
  const ontem = new Date(y, m - 1, d);
  ontem.setDate(ontem.getDate() - 1);
  const yy = ontem.getFullYear();
  const mm = String(ontem.getMonth() + 1).padStart(2, "0");
  const dd = String(ontem.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

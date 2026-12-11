import {
  QueryRequestSchema,
  QueryResponseSchema,
  ReportSchema,
  ReportsSchema,
  SchemaResponseSchema,
} from "./schemas";
import type { QueryRequest, QueryResponse, Report, SchemaResponse } from "./schemas";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";

function buildUrl(path: string) {
  if (!API_BASE_URL) return path;
  return `${API_BASE_URL.replace(/\/$/, "")}${path.startsWith("/") ? "" : "/"}${path}`;
}

async function fetchJson<T>(path: string, init?: RequestInit, schema?: { parse: (value: unknown) => T }) {
  const response = await fetch(buildUrl(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    credentials: "include",
  });

  if (!response.ok) {
    const message = await response.text().catch(() => "");
    throw new Error(message || `Request failed with status ${response.status}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }

  const data = JSON.parse(text) as unknown;
  return schema ? schema.parse(data) : (data as T);
}

export function getSchema(): Promise<SchemaResponse> {
  return fetchJson("/api/bi/schema", undefined, SchemaResponseSchema);
}

export function postQuery(payload: QueryRequest): Promise<QueryResponse> {
  QueryRequestSchema.parse(payload);
  return fetchJson("/api/bi/query", { method: "POST", body: JSON.stringify(payload) }, QueryResponseSchema);
}

export function getReports(): Promise<Report[]> {
  return fetchJson("/api/bi/reports", undefined, ReportsSchema);
}

export function getReport(id: string): Promise<Report> {
  return fetchJson(`/api/bi/reports/${id}`, undefined, ReportSchema);
}

export function createReport(report: Omit<Report, "id" | "updatedAt">): Promise<Report> {
  return fetchJson("/api/bi/reports", { method: "POST", body: JSON.stringify(report) }, ReportSchema);
}

export function updateReport(id: string, report: Omit<Report, "id" | "updatedAt">): Promise<Report> {
  return fetchJson(`/api/bi/reports/${id}`, { method: "PUT", body: JSON.stringify(report) }, ReportSchema);
}

export async function deleteReport(id: string): Promise<boolean> {
  const result = await fetchJson<{ success: boolean }>(`/api/bi/reports/${id}`, { method: "DELETE" });
  if (!result || result.success !== true) {
    throw new Error("Falha ao excluir relatorio");
  }
  return true;
}

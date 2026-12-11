import type {
  Column,
  ColumnType,
  DateRange,
  Filter,
  Metric,
  OrderBy,
  QueryRequest,
  ReportConfig,
} from "./schemas";

export type FilterValue = string | number | boolean | { from: string; to: string };

export type FilterItem = {
  id: string;
  field: string;
  op: string;
  value: FilterValue;
};

export type MetricItem = Metric & { id: string };

export type ReportBuilderState = {
  table: string;
  dimensions: string[];
  metrics: MetricItem[];
  filters: FilterItem[];
  dateRange: DateRange | null;
  orderBy: OrderBy | null;
  limit: number;
  chartType: ReportConfig["chart"]["type"];
  autoRun: boolean;
};

export function createId(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getColumnType(columns: Column[], field: string): ColumnType | undefined {
  return columns.find((column) => column.name === field)?.type;
}

export function buildQueryPayload(state: ReportBuilderState, columns: Column[]): QueryRequest {
  const columnTypeMap = new Map(columns.map((column) => [column.name, column.type]));
  const filters = state.filters
    .map((filter) => {
      const type = columnTypeMap.get(filter.field);
      const value = normalizeFilterValue(filter.value, type, filter.op);
      if (value === undefined) return null;
      return { field: filter.field, op: filter.op, value } as Filter;
    })
    .filter((f): f is Filter => f !== null);

  return {
    table: state.table,
    dimensions: state.dimensions,
    metrics: state.metrics.map(({ id, ...metric }) => metric),
    filters: filters.length ? filters : undefined,
    dateRange: state.dateRange?.field ? state.dateRange : undefined,
    orderBy: state.orderBy?.field ? state.orderBy : undefined,
    limit: state.limit || undefined,
  };
}

function normalizeFilterValue(value: FilterValue, type?: ColumnType, op?: string) {
  if (value === "" || value === null || value === undefined) return undefined;

  if (op === "between" && typeof value === "object" && value && "from" in value) {
    const fromValue = normalizeSingleValue(value.from, type);
    const toValue = normalizeSingleValue(value.to, type);
    if (fromValue === undefined || toValue === undefined) return undefined;
    return { from: fromValue, to: toValue };
  }

  if (op === "in" && typeof value === "string") {
    const items = value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => normalizeSingleValue(item, type))
      .filter((item) => item !== undefined);
    if (!items.length) return undefined;
    return items as Array<string | number | boolean>;
  }

  return normalizeSingleValue(value, type);
}

function normalizeSingleValue(value: FilterValue, type?: ColumnType) {
  if (value === "" || value === null || value === undefined) return undefined;
  if (type === "number") {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (type === "bool") {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") return value.toLowerCase() === "true";
    return undefined;
  }
  return value;
}

export function toCsv(columns: string[], rows: Array<Record<string, unknown>>) {
  const escape = (value: unknown) => {
    if (value === null || value === undefined) return "";
    const stringValue = String(value);
    if (/[",\n]/.test(stringValue)) {
      return `"${stringValue.replace(/"/g, '""')}"`;
    }
    return stringValue;
  };

  const header = columns.map(escape).join(",");
  const body = rows
    .map((row) => columns.map((column) => escape(row[column])).join(","))
    .join("\n");

  return `${header}\n${body}`;
}

import { create } from "zustand";
import type { ChartType, DateRange, OrderBy, ReportConfig } from "./schemas";
import { createId, type FilterItem, type MetricItem } from "./helpers";

export type ReportBuilderStore = {
  table: string;
  dimensions: string[];
  metrics: MetricItem[];
  filters: FilterItem[];
  dateRange: DateRange | null;
  orderBy: OrderBy | null;
  limit: number;
  chartType: ChartType;
  autoRun: boolean;
  setTable: (table: string) => void;
  setDimensions: (dimensions: string[]) => void;
  addMetric: () => void;
  updateMetric: (id: string, patch: Partial<MetricItem>) => void;
  removeMetric: (id: string) => void;
  addFilter: () => void;
  updateFilter: (id: string, patch: Partial<FilterItem>) => void;
  removeFilter: (id: string) => void;
  setDateRange: (dateRange: DateRange | null) => void;
  setOrderBy: (orderBy: OrderBy | null) => void;
  setLimit: (limit: number) => void;
  setChartType: (chartType: ChartType) => void;
  setAutoRun: (autoRun: boolean) => void;
  reset: () => void;
  setFromConfig: (config: ReportConfig) => void;
};

const defaultMetric = () => ({ id: createId("metric"), field: "", agg: "sum" as const, as: "" });
const defaultFilter = () => ({ id: createId("filter"), field: "", op: "equals", value: "" });

export const useReportBuilderStore = create<ReportBuilderStore>((set) => ({
  table: "",
  dimensions: [],
  metrics: [defaultMetric()],
  filters: [],
  dateRange: null,
  orderBy: null,
  limit: 500,
  chartType: "line",
  autoRun: false,
  setTable: (table) =>
    set(() => ({
      table,
      dimensions: [],
      metrics: [defaultMetric()],
      filters: [],
      dateRange: null,
      orderBy: null,
    })),
  setDimensions: (dimensions) => set(() => ({ dimensions })),
  addMetric: () => set((state) => ({ metrics: [...state.metrics, defaultMetric()] })),
  updateMetric: (id, patch) =>
    set((state) => ({
      metrics: state.metrics.map((metric) => (metric.id === id ? { ...metric, ...patch } : metric)),
    })),
  removeMetric: (id) =>
    set((state) => ({ metrics: state.metrics.filter((metric) => metric.id !== id) })),
  addFilter: () => set((state) => ({ filters: [...state.filters, defaultFilter()] })),
  updateFilter: (id, patch) =>
    set((state) => ({
      filters: state.filters.map((filter) => (filter.id === id ? { ...filter, ...patch } : filter)),
    })),
  removeFilter: (id) => set((state) => ({ filters: state.filters.filter((filter) => filter.id !== id) })),
  setDateRange: (dateRange) => set(() => ({ dateRange })),
  setOrderBy: (orderBy) => set(() => ({ orderBy })),
  setLimit: (limit) => set(() => ({ limit })),
  setChartType: (chartType) => set(() => ({ chartType })),
  setAutoRun: (autoRun) => set(() => ({ autoRun })),
  reset: () =>
    set({
      table: "",
      dimensions: [],
      metrics: [defaultMetric()],
      filters: [],
      dateRange: null,
      orderBy: null,
      limit: 500,
      chartType: "line" as const,
      autoRun: false,
    }),
  setFromConfig: (config) =>
    set({
      table: config.table,
      dimensions: config.dimensions,
      metrics: config.metrics.map((metric) => ({ ...metric, id: createId("metric") })),
      filters: (config.filters || []).map((filter) => ({
        ...filter,
        id: createId("filter"),
        value: (filter.value ?? "") as FilterItem["value"],
      })),
      dateRange: config.dateRange || null,
      orderBy: config.orderBy || null,
      limit: config.limit ?? 500,
      chartType: config.chart.type,
      autoRun: false,
    }),
}));

import { z } from "zod";

export const ColumnTypeSchema = z.enum(["string", "number", "date", "bool"]);
export type ColumnType = z.infer<typeof ColumnTypeSchema>;

export const ColumnSchema = z.object({
  name: z.string(),
  type: ColumnTypeSchema,
});
export type Column = z.infer<typeof ColumnSchema>;

export const TableSchema = z.object({
  name: z.string(),
  displayName: z.string().optional(),
  columns: z.array(ColumnSchema),
});
export type Table = z.infer<typeof TableSchema>;

export const SchemaResponseSchema = z.object({
  tables: z.array(TableSchema),
});
export type SchemaResponse = z.infer<typeof SchemaResponseSchema>;

export const MetricAggSchema = z.enum(["sum", "avg", "min", "max", "count"]);
export type MetricAgg = z.infer<typeof MetricAggSchema>;

export const MetricSchema = z.object({
  field: z.string(),
  agg: MetricAggSchema,
  as: z.string(),
});
export type Metric = z.infer<typeof MetricSchema>;

export const FilterSchema = z.object({
  field: z.string(),
  op: z.string(),
  value: z.any(),
});
export type Filter = z.infer<typeof FilterSchema>;

export const DateRangeSchema = z.object({
  field: z.string(),
  from: z.string(),
  to: z.string(),
});
export type DateRange = z.infer<typeof DateRangeSchema>;

export const OrderBySchema = z.object({
  field: z.string(),
  dir: z.enum(["asc", "desc"]),
});
export type OrderBy = z.infer<typeof OrderBySchema>;

export const QueryRequestSchema = z.object({
  table: z.string(),
  dimensions: z.array(z.string()),
  metrics: z.array(MetricSchema),
  filters: z.array(FilterSchema).optional(),
  dateRange: DateRangeSchema.nullable().optional(),
  orderBy: OrderBySchema.nullable().optional(),
  limit: z.number().optional(),
});
export type QueryRequest = z.infer<typeof QueryRequestSchema>;

export const QueryResponseSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))),
  runtimeMs: z.number().optional(),
});
export type QueryResponse = z.infer<typeof QueryResponseSchema>;

export const ChartTypeSchema = z.enum(["line", "bar", "area", "pie", "table"]);
export type ChartType = z.infer<typeof ChartTypeSchema>;

export const ReportConfigSchema = QueryRequestSchema.extend({
  chart: z.object({
    type: ChartTypeSchema,
  }),
});
export type ReportConfig = z.infer<typeof ReportConfigSchema>;

export const ReportSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional().nullable(),
  config: ReportConfigSchema,
  isPinned: z.boolean().optional(),
  updatedAt: z.string(),
});
export type Report = z.infer<typeof ReportSchema>;

export const ReportsSchema = z.array(ReportSchema);

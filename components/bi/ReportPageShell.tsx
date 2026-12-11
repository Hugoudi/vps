"use client";

import type { SchemaResponse, QueryResponse } from "@/lib/bi/schemas";
import type { ReportBuilderStore } from "@/lib/bi/report-builder-store";
import { Card, CardContent } from "@/components/ui/card";
import { ReportWizard } from "@/components/bi/ReportWizard";
import { VisualizationPanel } from "@/components/bi/VisualizationPanel";

type ReportPageShellProps = {
  schema: SchemaResponse | undefined;
  schemaLoading: boolean;
  schemaError?: string | null;
  builder: ReportBuilderStore;
  queryResult: QueryResponse | null;
  queryLoading: boolean;
  queryError?: string | null;
  onRun: () => void;
  onSave: () => void;
  onExportCsv: () => void;
};

export function ReportPageShell({
  schema,
  schemaLoading,
  schemaError,
  builder,
  queryResult,
  queryLoading,
  queryError,
  onRun,
  onSave,
  onExportCsv,
}: ReportPageShellProps) {
  const tables = schema?.tables || [];
  const activeTable = tables.find((table) => table.name === builder.table);
  const columns = activeTable?.columns || [];
  const canRun = Boolean(builder.table && builder.metrics.some((metric) => metric.field && metric.as));

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden border-slate-200/80 bg-gradient-to-br from-white via-blue-50/20 to-white shadow-xl shadow-slate-200/50">
        <CardContent className="p-6">
          <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-2 w-2 rounded-full bg-green-500 shadow-lg shadow-green-500/50 animate-pulse"></div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">BI Studio</p>
              </div>
              <h2 className="text-2xl font-bold text-slate-900">Construtor de Consultas</h2>
              <p className="text-sm text-slate-600">
                Configure dimensões, métricas e visualizações personalizadas.
              </p>
            </div>
            <div className="flex gap-3">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-600">⚡ Tempo</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {queryResult?.runtimeMs ?? "-"}
                  <span className="ml-1 text-xs font-normal text-slate-600">ms</span>
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-600">📊 Dados</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {queryResult?.rows.length ?? 0}
                  <span className="ml-1 text-xs font-normal text-slate-600">linhas</span>
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {schemaLoading && (
        <Card>
          <CardContent className="space-y-3 p-6">
            <div className="h-6 w-1/3 animate-pulse rounded-full bg-[var(--app-surface-muted)]" />
            <div className="h-32 animate-pulse rounded-xl bg-[var(--app-surface-muted)]" />
          </CardContent>
        </Card>
      )}

      {schemaError && <p className="text-sm text-rose-600">{schemaError}</p>}

      {!schemaLoading && schema && (
        <ReportWizard
          tables={tables}
          table={builder.table}
          columns={columns}
          dimensions={builder.dimensions}
          metrics={builder.metrics}
          filters={builder.filters}
          dateRange={builder.dateRange}
          orderBy={builder.orderBy}
          limit={builder.limit}
          autoRun={builder.autoRun}
          onTableChange={builder.setTable}
          onDimensionsChange={builder.setDimensions}
          onAddMetric={builder.addMetric}
          onUpdateMetric={builder.updateMetric}
          onRemoveMetric={builder.removeMetric}
          onAddFilter={builder.addFilter}
          onUpdateFilter={builder.updateFilter}
          onRemoveFilter={builder.removeFilter}
          onDateRangeChange={builder.setDateRange}
          onOrderByChange={builder.setOrderBy}
          onLimitChange={builder.setLimit}
          onAutoRunChange={builder.setAutoRun}
          onRun={onRun}
          onSave={onSave}
          onExportCsv={onExportCsv}
          isRunning={queryLoading}
          canRun={canRun}
        />
      )}

      <VisualizationPanel
        chartType={builder.chartType}
        onChartTypeChange={builder.setChartType}
        columns={columns}
        dimensions={builder.dimensions}
        metrics={builder.metrics}
        resultColumns={queryResult?.columns || []}
        resultRows={queryResult?.rows || []}
        isLoading={queryLoading}
        error={queryError}
      />
    </div>
  );
}

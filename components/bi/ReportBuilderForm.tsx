"use client";

import type { Column, Table } from "@/lib/bi/schemas";
import type { MetricItem, FilterItem } from "@/lib/bi/helpers";
import type { DateRange, OrderBy } from "@/lib/bi/schemas";
import { FieldSelect } from "@/components/bi/FieldSelect";
import { MetricEditor } from "@/components/bi/MetricEditor";
import { FilterBuilder } from "@/components/bi/FilterBuilder";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";

type ReportBuilderFormProps = {
  tables: Table[];
  table: string;
  columns: Column[];
  dimensions: string[];
  metrics: MetricItem[];
  filters: FilterItem[];
  dateRange: DateRange | null;
  orderBy: OrderBy | null;
  limit: number;
  autoRun: boolean;
  onTableChange: (table: string) => void;
  onDimensionsChange: (dimensions: string[]) => void;
  onAddMetric: () => void;
  onUpdateMetric: (id: string, patch: Partial<MetricItem>) => void;
  onRemoveMetric: (id: string) => void;
  onAddFilter: () => void;
  onUpdateFilter: (id: string, patch: Partial<FilterItem>) => void;
  onRemoveFilter: (id: string) => void;
  onDateRangeChange: (dateRange: DateRange | null) => void;
  onOrderByChange: (orderBy: OrderBy | null) => void;
  onLimitChange: (limit: number) => void;
  onAutoRunChange: (autoRun: boolean) => void;
  onRun: () => void;
  onSave: () => void;
  onExportCsv: () => void;
  isRunning: boolean;
  canRun: boolean;
};

export function ReportBuilderForm({
  tables,
  table,
  columns,
  dimensions,
  metrics,
  filters,
  dateRange,
  orderBy,
  limit,
  autoRun,
  onTableChange,
  onDimensionsChange,
  onAddMetric,
  onUpdateMetric,
  onRemoveMetric,
  onAddFilter,
  onUpdateFilter,
  onRemoveFilter,
  onDateRangeChange,
  onOrderByChange,
  onLimitChange,
  onAutoRunChange,
  onRun,
  onSave,
  onExportCsv,
  isRunning,
  canRun,
}: ReportBuilderFormProps) {
  const dateColumns = columns.filter((column) => column.type === "date");
  const orderByOptions = [...dimensions, ...metrics.map((metric) => metric.as)].filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 rounded-2xl border border-[color:var(--app-border)] bg-[var(--app-surface)] p-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold">Construtor de relatorio</h3>
            <p className="text-xs text-[var(--app-text-muted)]">Monte a consulta, execute e salve.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--app-text-muted)]">
            <Checkbox checked={autoRun} onCheckedChange={onAutoRunChange} aria-label="Auto executar" />
            <span>Auto executar</span>
          </div>
        </div>
        <div className="grid gap-2">
          <label className="text-xs text-[var(--app-text-muted)]">Tabela</label>
          <Select value={table} onChange={(event) => onTableChange(event.target.value)}>
            <option value="">Selecione</option>
            {tables.map((tableOption) => (
              <option key={tableOption.name} value={tableOption.name}>
                {tableOption.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <FieldSelect
            label="Dimensoes"
            options={columns}
            selected={dimensions}
            onChange={onDimensionsChange}
            emptyLabel="Selecione uma tabela para ver campos."
          />
          <MetricEditor columns={columns} metrics={metrics} onAdd={onAddMetric} onUpdate={onUpdateMetric} onRemove={onRemoveMetric} />
        </div>
        <FilterBuilder columns={columns} filters={filters} onAdd={onAddFilter} onUpdate={onUpdateFilter} onRemove={onRemoveFilter} />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-2">
            <label className="text-sm font-semibold">Date range</label>
            {dateColumns.length === 0 ? (
              <p className="text-xs text-[var(--app-text-muted)]">Sem campos date disponiveis.</p>
            ) : (
              <div className="space-y-2">
                <Select
                  value={dateRange?.field || ""}
                  onChange={(event) =>
                    onDateRangeChange({ field: event.target.value, from: dateRange?.from || "", to: dateRange?.to || "" })
                  }
                >
                  <option value="">Selecione campo</option>
                  {dateColumns.map((column) => (
                    <option key={column.name} value={column.name}>
                      {column.name}
                    </option>
                  ))}
                </Select>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    type="date"
                    value={dateRange?.from || ""}
                    onChange={(event) =>
                      onDateRangeChange({ field: dateRange?.field || "", from: event.target.value, to: dateRange?.to || "" })
                    }
                  />
                  <Input
                    type="date"
                    value={dateRange?.to || ""}
                    onChange={(event) =>
                      onDateRangeChange({ field: dateRange?.field || "", from: dateRange?.from || "", to: event.target.value })
                    }
                  />
                </div>
              </div>
            )}
          </div>
          <div className="space-y-2">
            <label className="text-sm font-semibold">Ordenacao</label>
            <div className="grid gap-2 sm:grid-cols-2">
              <Select
                value={orderBy?.field || ""}
                onChange={(event) => onOrderByChange({ field: event.target.value, dir: orderBy?.dir || "desc" })}
              >
                <option value="">Selecione</option>
                {orderByOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
              <Select
                value={orderBy?.dir || "desc"}
                onChange={(event) => onOrderByChange({ field: orderBy?.field || "", dir: event.target.value as "asc" | "desc" })}
              >
                <option value="desc">desc</option>
                <option value="asc">asc</option>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-semibold">Limite</label>
            <Input
              type="number"
              min={1}
              value={limit}
              onChange={(event) => {
                const nextValue = Number(event.target.value);
                onLimitChange(Number.isFinite(nextValue) ? nextValue : 0);
              }}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-[color:var(--app-border)] pt-4">
          <Button type="button" onClick={onRun} disabled={!canRun || isRunning}>
            {isRunning ? "Executando..." : "Executar"}
          </Button>
          <Button type="button" variant="secondary" onClick={onSave}>
            Salvar relatorio
          </Button>
          <Button type="button" variant="outline" onClick={onExportCsv}>
            Exportar CSV
          </Button>
        </div>
      </div>
    </div>
  );
}

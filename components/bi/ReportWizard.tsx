"use client";

import { useMemo, useState } from "react";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const steps = [
  { id: "source", title: "Fonte" },
  { id: "dimensions", title: "Dimensoes" },
  { id: "metrics", title: "Metricas" },
  { id: "filters", title: "Filtros e periodo" },
  { id: "order", title: "Ordenacao" },
  { id: "run", title: "Executar" },
] as const;

type StepId = (typeof steps)[number]["id"];

type ReportWizardProps = {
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

export function ReportWizard({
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
}: ReportWizardProps) {
  const [activeStep, setActiveStep] = useState<StepId>("source");
  const activeIndex = steps.findIndex((step) => step.id === activeStep);

  const dateColumns = useMemo(() => columns.filter((column) => column.type === "date"), [columns]);
  const orderByOptions = useMemo(
    () => [...dimensions, ...metrics.map((metric) => metric.as)].filter(Boolean),
    [dimensions, metrics]
  );

  const stepValid = useMemo(() => {
    switch (activeStep) {
      case "source":
        return Boolean(table);
      case "dimensions":
        return dimensions.length > 0;
      case "metrics":
        return metrics.some((metric) => metric.field && metric.as);
      case "filters":
        return !dateRange?.field || Boolean(dateRange?.from && dateRange?.to);
      default:
        return true;
    }
  }, [activeStep, table, dimensions, metrics, dateRange]);

  const goNext = () => {
    if (activeIndex < steps.length - 1) {
      setActiveStep(steps[activeIndex + 1].id);
    }
  };

  const goPrev = () => {
    if (activeIndex > 0) {
      setActiveStep(steps[activeIndex - 1].id);
    }
  };

  return (
    <Card className="border-slate-200/80 shadow-xl shadow-slate-200/50">
      <CardHeader className="space-y-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-xl font-bold text-slate-900">⚙️ Configuração do Relatório</CardTitle>
            <p className="mt-1 text-xs text-slate-600">Siga as etapas para construir sua consulta personalizada</p>
          </div>
          <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm">
            <Checkbox checked={autoRun} onCheckedChange={onAutoRunChange} />
            🔄 Auto-executar
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {steps.map((step, index) => {
            const isActive = activeStep === step.id;
            const isCompleted = index < activeIndex;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveStep(step.id)}
                className={`group relative rounded-full px-4 py-2 text-xs font-bold transition-all duration-200 ${
                  isActive
                    ? "bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-lg shadow-blue-500/30 scale-105"
                    : isCompleted
                      ? "bg-green-100 text-green-800 hover:bg-green-200"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {isCompleted && <span>✓</span>}
                  <span>{index + 1}.</span>
                  <span>{step.title}</span>
                  {isActive && <span className="ml-1 animate-pulse">●</span>}
                </span>
              </button>
            );
          })}
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {activeStep === "source" && (
          <div className="space-y-3">
            <label className="text-sm font-semibold">Tabela</label>
            <Select value={table} onChange={(event) => onTableChange(event.target.value)}>
              <option value="">Selecione</option>
              {tables.map((tableOption) => (
                <option key={tableOption.name} value={tableOption.name}>
                  {tableOption.name}
                </option>
              ))}
            </Select>
          </div>
        )}

        {activeStep === "dimensions" && (
          <FieldSelect
            label="Dimensoes"
            options={columns}
            selected={dimensions}
            onChange={onDimensionsChange}
            emptyLabel="Selecione uma tabela para ver campos."
          />
        )}

        {activeStep === "metrics" && (
          <MetricEditor columns={columns} metrics={metrics} onAdd={onAddMetric} onUpdate={onUpdateMetric} onRemove={onRemoveMetric} />
        )}

        {activeStep === "filters" && (
          <div className="space-y-6">
            <FilterBuilder columns={columns} filters={filters} onAdd={onAddFilter} onUpdate={onUpdateFilter} onRemove={onRemoveFilter} />
            <div className="space-y-3">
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
          </div>
        )}

        {activeStep === "order" && (
          <div className="grid gap-4 md:grid-cols-2">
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
        )}

        {activeStep === "run" && (
          <div className="space-y-6">
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4">
              <p className="text-sm font-medium text-blue-900">
                ✅ Configuração concluída! Execute para visualizar os resultados.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button 
                type="button" 
                onClick={onRun} 
                disabled={!canRun || isRunning}
                className="shadow-lg hover:shadow-xl transition-all"
              >
                {isRunning ? "⏳ Executando..." : "▶️ Executar Consulta"}
              </Button>
              <Button type="button" variant="secondary" onClick={onSave} className="shadow-md">
                💾 Salvar Relatório
              </Button>
              <Button type="button" variant="outline" onClick={onExportCsv}>
                📄 Exportar CSV
              </Button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 pt-4 -mx-6 -mb-6 px-6 pb-6 rounded-b-xl">
          <Button 
            type="button" 
            variant="outline" 
            onClick={goPrev} 
            disabled={activeIndex === 0}
            className="disabled:opacity-50"
          >
            ← Anterior
          </Button>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <div className="flex gap-1">
              {steps.map((_, index) => (
                <div
                  key={index}
                  className={`h-1.5 w-8 rounded-full transition-all ${
                    index === activeIndex
                      ? "bg-blue-600"
                      : index < activeIndex
                        ? "bg-green-500"
                        : "bg-slate-200"
                  }`}
                />
              ))}
            </div>
            <span>Etapa {activeIndex + 1} / {steps.length}</span>
          </div>
          <Button 
            type="button" 
            onClick={goNext} 
            disabled={!stepValid || activeIndex === steps.length - 1}
            className="bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
          >
            Próximo →
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

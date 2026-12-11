"use client";

import { useState } from "react";
import type { ChartType, Column, Metric } from "@/lib/bi/schemas";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { ChartView } from "@/components/bi/ChartView";
import { ResultsTable } from "@/components/bi/ResultsTable";

type VisualizationPanelProps = {
  chartType: ChartType;
  onChartTypeChange: (value: ChartType) => void;
  columns: Column[];
  dimensions: string[];
  metrics: Metric[];
  resultColumns: string[];
  resultRows: Array<Record<string, unknown>>;
  isLoading: boolean;
  error?: string | null;
};

export function VisualizationPanel({
  chartType,
  onChartTypeChange,
  columns,
  dimensions,
  metrics,
  resultColumns,
  resultRows,
  isLoading,
  error,
}: VisualizationPanelProps) {
  const [tab, setTab] = useState<"table" | "chart">("table");

  return (
    <Card className="border-slate-200/80 bg-white shadow-xl shadow-slate-200/50">
      <CardHeader className="flex flex-col gap-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-xl font-bold text-slate-900">📊 Visualização</CardTitle>
          <p className="mt-1 text-xs text-slate-600">
            {resultRows.length > 0 ? `${resultRows.length} resultado(s) encontrado(s)` : "Aguardando consulta"}
          </p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 shadow-sm">
          <button
            type="button"
            className={`rounded-md px-4 py-2 text-xs font-bold transition-all ${
              tab === "table" 
                ? "bg-white text-blue-700 shadow-sm" 
                : "text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => setTab("table")}
          >
            📋 Tabela
          </button>
          <button
            type="button"
            className={`rounded-md px-4 py-2 text-xs font-bold transition-all ${
              tab === "chart" 
                ? "bg-white text-blue-700 shadow-sm" 
                : "text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => setTab("chart")}
          >
            📈 Gráfico
          </button>
        </div>
      </CardHeader>
      <CardContent className="p-6">
        {isLoading && (
          <div className="space-y-4">
            <div className="h-8 w-1/3 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-96 animate-pulse rounded-xl bg-gradient-to-br from-slate-50 to-slate-100" />
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4">
            <p className="text-sm font-medium text-red-700">❌ {error}</p>
          </div>
        )}
        {!isLoading && !error && tab === "table" && (
          resultColumns.length ? (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <ResultsTable columns={resultColumns} rows={resultRows} />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 py-16">
              <div className="mb-3 text-4xl">📊</div>
              <p className="text-sm font-medium text-slate-700">Nenhum dado disponível</p>
              <p className="text-xs text-slate-500">Execute uma consulta para visualizar os resultados</p>
            </div>
          )
        )}
        {!isLoading && !error && tab === "chart" && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">Tipo de gráfico:</label>
              <Select 
                value={chartType} 
                onChange={(event) => onChartTypeChange(event.target.value as ChartType)}
                className="w-40 border-slate-200"
              >
                <option value="line">📈 Linha</option>
                <option value="area">🏔️ Área</option>
                <option value="bar">📊 Barra</option>
                <option value="pie">🥧 Pizza</option>
              </Select>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-4">
              <ChartView
                type={chartType}
                columns={columns}
                dimensions={dimensions}
                metrics={metrics}
                rows={resultRows}
              />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

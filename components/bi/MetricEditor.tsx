"use client";

import type { Column, MetricAgg } from "@/lib/bi/schemas";
import type { MetricItem } from "@/lib/bi/helpers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Trash2 } from "lucide-react";

const AGG_OPTIONS: MetricAgg[] = ["sum", "avg", "min", "max", "count"];

type MetricEditorProps = {
  columns: Column[];
  metrics: MetricItem[];
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<MetricItem>) => void;
  onRemove: (id: string) => void;
};

export function MetricEditor({ columns, metrics, onAdd, onUpdate, onRemove }: MetricEditorProps) {
  const numericColumns = columns.filter((column) => column.type === "number");

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm font-semibold">Metricas</label>
        <Button type="button" size="sm" variant="secondary" onClick={onAdd}>
          Adicionar metrica
        </Button>
      </div>
      <div className="space-y-3">
        {metrics.map((metric) => (
          <div key={metric.id} className="grid gap-2 rounded-xl border border-[color:var(--app-border)] bg-[var(--app-surface)] p-3">
            <div className="grid gap-2 md:grid-cols-[1.4fr_1fr_1fr_auto]">
              <div>
                <label className="text-xs text-[var(--app-text-muted)]">Campo</label>
                <Select
                  value={metric.field}
                  onChange={(event) => {
                    const nextField = event.target.value;
                    const nextAlias = metric.as || (nextField ? `${nextField}_${metric.agg}` : "");
                    onUpdate(metric.id, { field: nextField, as: nextAlias });
                  }}
                >
                  <option value="">Selecione</option>
                  {numericColumns.map((column) => (
                    <option key={column.name} value={column.name}>
                      {column.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="text-xs text-[var(--app-text-muted)]">Agregacao</label>
                <Select
                  value={metric.agg}
                  onChange={(event) => {
                    const nextAgg = event.target.value as MetricAgg;
                    const nextAlias = metric.as || (metric.field ? `${metric.field}_${nextAgg}` : "");
                    onUpdate(metric.id, { agg: nextAgg, as: nextAlias });
                  }}
                >
                  {AGG_OPTIONS.map((agg) => (
                    <option key={agg} value={agg}>
                      {agg}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="text-xs text-[var(--app-text-muted)]">Alias</label>
                <Input
                  value={metric.as}
                  onChange={(event) => onUpdate(metric.id, { as: event.target.value })}
                  placeholder="ex: revenue_sum"
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onRemove(metric.id)}
                  aria-label="Remover metrica"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        ))}
        {numericColumns.length === 0 && (
          <p className="text-xs text-[var(--app-text-muted)]">Sem campos numericos disponiveis.</p>
        )}
      </div>
    </div>
  );
}

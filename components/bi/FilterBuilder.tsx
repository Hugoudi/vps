"use client";

import type { Column } from "@/lib/bi/schemas";
import type { FilterItem } from "@/lib/bi/helpers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Trash2 } from "lucide-react";

const OPERATORS: Record<string, string[]> = {
  string: ["equals", "contains", "in"],
  number: ["equals", "gt", "gte", "lt", "lte", "between"],
  date: ["equals", "before", "after", "between"],
  bool: ["equals"],
};

type FilterBuilderProps = {
  columns: Column[];
  filters: FilterItem[];
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<FilterItem>) => void;
  onRemove: (id: string) => void;
};

function getColumnType(columns: Column[], field: string) {
  return columns.find((column) => column.name === field)?.type || "string";
}

export function FilterBuilder({ columns, filters, onAdd, onUpdate, onRemove }: FilterBuilderProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm font-semibold">Filtros</label>
        <Button type="button" size="sm" variant="secondary" onClick={onAdd}>
          Adicionar filtro
        </Button>
      </div>
      <div className="space-y-3">
        {filters.map((filter) => {
          const type = getColumnType(columns, filter.field);
          const operators = OPERATORS[type] || OPERATORS.string;
          return (
            <div key={filter.id} className="grid gap-2 rounded-xl border border-[color:var(--app-border)] bg-[var(--app-surface)] p-3">
              <div className="grid gap-2 md:grid-cols-[1.3fr_1fr_1.5fr_auto]">
                <div>
                  <label className="text-xs text-[var(--app-text-muted)]">Campo</label>
                  <Select
                    value={filter.field}
                    onChange={(event) => onUpdate(filter.id, { field: event.target.value, op: "equals", value: "" })}
                  >
                    <option value="">Selecione</option>
                    {columns.map((column) => (
                      <option key={column.name} value={column.name}>
                        {column.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-[var(--app-text-muted)]">Operador</label>
                  <Select value={filter.op} onChange={(event) => onUpdate(filter.id, { op: event.target.value })}>
                    {operators.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-[var(--app-text-muted)]">Valor</label>
                  {filter.op === "between" ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        type={type === "date" ? "date" : "text"}
                        value={typeof filter.value === "object" && filter.value ? filter.value.from : ""}
                        onChange={(event) =>
                          onUpdate(filter.id, {
                            value: {
                              from: event.target.value,
                              to: typeof filter.value === "object" && filter.value ? filter.value.to : "",
                            },
                          })
                        }
                        placeholder="De"
                      />
                      <Input
                        type={type === "date" ? "date" : "text"}
                        value={typeof filter.value === "object" && filter.value ? filter.value.to : ""}
                        onChange={(event) =>
                          onUpdate(filter.id, {
                            value: {
                              from: typeof filter.value === "object" && filter.value ? filter.value.from : "",
                              to: event.target.value,
                            },
                          })
                        }
                        placeholder="Ate"
                      />
                    </div>
                  ) : type === "bool" ? (
                    <Select
                      value={String(filter.value)}
                      onChange={(event) => onUpdate(filter.id, { value: event.target.value })}
                    >
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </Select>
                  ) : (
                    <Input
                      type={type === "date" ? "date" : "text"}
                      value={typeof filter.value === "object" ? "" : String(filter.value ?? "")}
                      onChange={(event) => onUpdate(filter.id, { value: event.target.value })}
                      placeholder={filter.op === "in" ? "valor1, valor2" : "Valor"}
                    />
                  )}
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => onRemove(filter.id)}
                    aria-label="Remover filtro"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
        {filters.length === 0 && <p className="text-xs text-[var(--app-text-muted)]">Sem filtros aplicados.</p>}
      </div>
    </div>
  );
}

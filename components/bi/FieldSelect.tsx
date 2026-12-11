"use client";

import { useMemo, useState } from "react";
import type { Column } from "@/lib/bi/schemas";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

type FieldSelectProps = {
  label: string;
  options: Column[];
  selected: string[];
  onChange: (values: string[]) => void;
  emptyLabel?: string;
};

export function FieldSelect({ label, options, selected, onChange, emptyLabel }: FieldSelectProps) {
  const [query, setQuery] = useState("");

  const filteredOptions = useMemo(() => {
    if (!query.trim()) return options;
    const lowered = query.toLowerCase();
    return options.filter((option) => option.name.toLowerCase().includes(lowered));
  }, [options, query]);

  const toggle = (value: string) => {
    if (selected.includes(value)) {
      onChange(selected.filter((item) => item !== value));
      return;
    }
    onChange([...selected, value]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-sm font-semibold text-[var(--foreground)]">{label}</label>
        <span className="text-xs text-[var(--app-text-muted)]">{selected.length} selecionado(s)</span>
      </div>
      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Buscar campo"
        aria-label={`Buscar ${label}`}
      />
      <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
        {filteredOptions.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-400">{emptyLabel || "Nenhum campo encontrado."}</p>
        ) : (
          filteredOptions.map((option) => (
            <label key={option.name} className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100">
              <Checkbox
                checked={selected.includes(option.name)}
                onCheckedChange={() => toggle(option.name)}
                aria-label={`Selecionar ${option.name}`}
              />
              <span className="font-medium">{option.name}</span>
              <span className="text-xs text-slate-600 dark:text-slate-400">{option.type}</span>
            </label>
          ))
        )}
      </div>
    </div>
  );
}

"use client";

import { useState, useEffect } from "react";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";

type ResultsTableProps = {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  reportId?: string;
  isCompact?: boolean;
};

export function ResultsTable({ columns, rows, reportId, isCompact = false }: ResultsTableProps) {
  const [expandedCell, setExpandedCell] = useState<string | null>(null);
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);

  const orgaoWidthClass = isCompact ? "w-full max-w-[320px] truncate text-left" : "w-full max-w-[220px] truncate text-left";
  const itemDescricaoWidthClass = isCompact ? "w-full max-w-[560px] truncate text-left" : "w-full max-w-[360px] truncate text-left";

  // Carregar preferências de colunas do localStorage
  useEffect(() => {
    if (!reportId) return;
    try {
      const saved = localStorage.getItem(`report-columns-${reportId}`);
      if (saved) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setHiddenColumns(new Set(JSON.parse(saved)));
      }
    } catch (error) {
      console.error("Erro ao carregar preferências de colunas:", error);
    }
  }, [reportId]);

  if (!columns.length) return null;

  const currencyColumns = new Set([
    "valorTotalContratado",
    "valorTotalEmpenhado",
    "valorTotal",
  ]);
  const toggleableColumns = columns;

  const formatCurrency = (value: unknown) => {
    const numberValue = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numberValue)) return String(value ?? "-");
    return numberValue.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
    });
  };

  const toggleColumn = (column: string) => {
    setHiddenColumns((current) => {
      const next = new Set(current);
      if (next.has(column)) {
        next.delete(column);
      } else {
        next.add(column);
      }
      // Salvar no localStorage
      if (reportId) {
        try {
          localStorage.setItem(`report-columns-${reportId}`, JSON.stringify(Array.from(next)));
        } catch (error) {
          console.error("Erro ao salvar preferências de colunas:", error);
        }
      }
      return next;
    });
  };

  const visibleColumns = columns.filter((column) => !hiddenColumns.has(column));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-[var(--app-text-muted)]">
        <span>{rows.length} linha(s)</span>
        {toggleableColumns.length > 0 && (
          <span>Colunas visiveis: {visibleColumns.length}</span>
        )}
      </div>
      {toggleableColumns.length > 0 && (
        <div className="relative inline-flex flex-col gap-1">
          <button
            type="button"
            className="rounded-full border border-[color:var(--app-border)] bg-white px-3 py-1 text-xs text-[var(--app-text-muted)] hover:text-slate-700"
            onClick={() => setMenuOpen((open) => !open)}
          >
            Colunas
          </button>
          {menuOpen && (
            <div className="absolute left-0 top-8 z-10 w-56 rounded-xl border border-[color:var(--app-border)] bg-white p-3 shadow-lg">
              <p className="mb-2 text-[10px] uppercase tracking-[0.2em] text-[var(--app-text-muted)]">
                Exibir/Ocultar
              </p>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {toggleableColumns.map((column) => (
                    <label key={column} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={!hiddenColumns.has(column)}
                        onChange={() => toggleColumn(column)}
                        className="h-4 w-4"
                      />
                      {column}
                    </label>
                  ))}
              </div>
              {reportId && (
                <p className="text-[10px] text-[var(--app-text-muted)] mt-3 pt-2 border-t border-[color:var(--app-border)]">
                  💡 Para salvar permanentemente, use o BI Studio
                </p>
              )}
            </div>
          )}
        </div>
      )}
      <div className="h-full max-h-none overflow-auto rounded-xl border border-[color:var(--app-border)] bg-white shadow-sm">
      <Table className={isCompact ? "min-w-[1400px]" : undefined}>
        <THead className="sticky top-0 z-10 bg-white">
          <TR>
            {visibleColumns.map((column) => (
              <TH key={column} isCompact={isCompact}>{column}</TH>
            ))}
          </TR>
        </THead>
        <TBody>
          {rows.map((row, index) => (
            <TR key={index}>
              {visibleColumns.map((column) => (
                <TD key={column} isCompact={isCompact}>
                  {column === "itemDescricao" || column === "orgao" ? (
                    <button
                      type="button"
                      className={
                        expandedCell === `${index}-${column}`
                          ? "w-full text-left whitespace-pre-wrap"
                          : column === "orgao"
                            ? orgaoWidthClass
                            : itemDescricaoWidthClass
                      }
                      title={String(row[column] ?? "-")}
                      onClick={() =>
                        setExpandedCell((current) =>
                          current === `${index}-${column}` ? null : `${index}-${column}`
                        )
                      }
                    >
                      {String(row[column] ?? "-")}
                    </button>
                  ) : currencyColumns.has(column) ? (
                    formatCurrency(row[column])
                  ) : (
                    String(row[column] ?? "-")
                  )}
                </TD>
              ))}
            </TR>
          ))}
        </TBody>
      </Table>
      </div>
    </div>
  );
}

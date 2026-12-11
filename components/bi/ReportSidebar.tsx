"use client";

import { useMemo, useState } from "react";
import type { Report } from "@/lib/bi/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Star, Trash2 } from "lucide-react";

type ReportSidebarProps = {
  reports: Report[];
  isLoading: boolean;
  error?: string | null;
  selectedReportId?: string | null;
  onSelect: (report: Report) => void;
  onCreateNew: () => void;
  onDelete: (report: Report) => void;
  onTogglePin?: (report: Report) => void;
};

export function ReportSidebar({
  reports,
  isLoading,
  error,
  selectedReportId,
  onSelect,
  onCreateNew,
  onDelete,
  onTogglePin,
}: ReportSidebarProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    if (!query.trim()) return reports;
    const lowered = query.toLowerCase();
    return reports.filter((report) => report.name.toLowerCase().includes(lowered));
  }, [query, reports]);

  const sortedReports = useMemo(() => {
    return [...filtered].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [filtered]);

  return (
    <aside className="sticky top-4 h-fit space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xl shadow-slate-200/50">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Relatórios</h2>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">
            {reports.length}
          </span>
        </div>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="🔍 Buscar relatório..."
          aria-label="Buscar relatorio"
          className="border-slate-200 bg-slate-50/50 focus:bg-white"
        />
      </div>
      <Button type="button" variant="default" onClick={onCreateNew} className="w-full shadow-md hover:shadow-lg transition-shadow">
        ✨ Novo Relatório
      </Button>
      <div className="space-y-2">
        {isLoading && <p className="text-xs text-[var(--app-text-muted)]">Carregando...</p>}
        {error && <p className="text-xs text-rose-600">{error}</p>}
        {!isLoading && filtered.length === 0 && (
          <p className="text-xs text-[var(--app-text-muted)]">Nenhum relatorio salvo.</p>
        )}
        {sortedReports.map((report) => {
          const isActive = report.id === selectedReportId;
          return (
            <div
              key={report.id}
              className={`group rounded-xl border p-3.5 transition-all duration-200 ${
                isActive
                  ? "border-blue-500 bg-gradient-to-br from-blue-50 to-blue-100/50 shadow-md ring-2 ring-blue-500/20"
                  : "border-slate-200 bg-white hover:border-blue-300 hover:shadow-md"
              }`}
            >
              <button
                type="button"
                className="w-full text-left"
                onClick={() => onSelect(report)}
                aria-label={`Abrir ${report.name}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className={`text-sm font-bold leading-tight ${
                    isActive ? "text-blue-900" : "text-slate-900 group-hover:text-blue-700"
                  }`}>
                    {report.name}
                  </p>
                  {report.isPinned && <span className="text-xs">📌</span>}
                </div>
                <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                  {report.description || "Sem descrição"}
                </p>
                <p className="mt-2 text-[10px] text-slate-500">
                  ⏱ {new Date(report.updatedAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}
                </p>
              </button>
              <div className="mt-3 flex gap-1.5">
                {onTogglePin && (
                  <Button
                    type="button"
                    size="sm"
                    variant={report.isPinned ? "secondary" : "ghost"}
                    onClick={() => onTogglePin(report)}
                    aria-label={report.isPinned ? "Remover da tela principal" : "Fixar na tela principal"}
                    className={`flex-1 transition-all ${
                      report.isPinned 
                        ? "bg-amber-100 text-amber-700 hover:bg-amber-200" 
                        : "hover:bg-blue-50 hover:text-blue-700"
                    }`}
                  >
                    <Star className={`h-3.5 w-3.5 ${report.isPinned ? "fill-current" : ""}`} />
                  </Button>
                )}
                <Button 
                  type="button" 
                  size="sm" 
                  variant="ghost" 
                  onClick={() => onDelete(report)}
                  className="flex-1 hover:bg-red-50 hover:text-red-700 transition-all"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

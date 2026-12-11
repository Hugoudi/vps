"use client";

import { useMemo, useState } from "react";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose
} from "@/components/ui/dialog";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import type { Column, Report } from "@/lib/bi/schemas";
import { postQuery } from "@/lib/bi/api";
import { Button } from "@/components/ui/button";
import { ChartView } from "@/components/bi/ChartView";
import { ResultsTable } from "@/components/bi/ResultsTable";
import { BarChart2, Table2, ChevronDown, ChevronUp, Maximize2, Settings2, Pin } from "lucide-react";

type PinnedReportCardProps = {
  report: Report;
  columns: Column[];
};

export function PinnedReportCard({ report, columns }: PinnedReportCardProps) {
  const [collapsed, setCollapsed] = useState(true);
  const [open, setOpen] = useState(false);
  const payload = useMemo(
    () => ({
      table: report.config.table,
      dimensions: report.config.dimensions,
      metrics: report.config.metrics,
      filters: report.config.filters || undefined,
      dateRange: report.config.dateRange || undefined,
      orderBy: report.config.orderBy || undefined,
      limit: report.config.limit || undefined,
    }),
    [report]
  );

  const reportQuery = useQuery({
    queryKey: ["report-run", report.id, report.config],
    queryFn: () => postQuery(payload),
    staleTime: 30_000,
  });

  const commitmentStatusQuery = useQuery({
    queryKey: ["commitment-status", report.id],
    queryFn: () =>
      postQuery({
        table: "commitments",
        dimensions: ["numero", "status"],
        metrics: [],
        limit: 1000,
      }),
    staleTime: 30_000,
    enabled: report.config.table === "commitments",
  });

  const openAtasCount = useMemo(() => {
    if (report.config.table !== "ata_items_open") return null;
    const rows = reportQuery.data?.rows || [];
    const uniqueAtas = new Set(
      rows
        .map((row) => String(row.ataNumero ?? "").trim())
        .filter((value) => value.length > 0)
    );
    return uniqueAtas.size;
  }, [report.config.table, reportQuery.data]);

  const pendingCommitmentsCount = useMemo(() => {
    if (report.config.table !== "commitments") return null;
    const rows = (commitmentStatusQuery.data?.rows || reportQuery.data?.rows || []) as Array<Record<string, unknown>>;
    const pendentes = rows.filter((row) => {
      const status = String(row.status ?? "").toLowerCase();
      return status.includes("pendente");
    });
    const uniqueCommitments = new Set(
      pendentes
        .map((row) => String(row.numero ?? "").trim())
        .filter((value) => value.length > 0)
    );
    return uniqueCommitments.size;
  }, [report.config.table, reportQuery.data, commitmentStatusQuery.data]);

  const openCommitmentsItemsCount = useMemo(() => {
    if (report.config.table !== "commitment_items_open") return null;
    const rows = reportQuery.data?.rows || [];
    const uniqueCommitments = new Set(
      rows
        .map((row) => String(row.empenhosId ?? row.empenhosNumero ?? "").trim())
        .filter((value) => value.length > 0)
    );
    return uniqueCommitments.size;
  }, [report.config.table, reportQuery.data]);

  const isChart = report.config.chart.type !== "table";
  const ReportIcon = isChart ? BarChart2 : Table2;

  return (
    <>
      <div className="w-full rounded-xl overflow-hidden transition-shadow hover:shadow-md"
        style={{ background: "var(--app-surface)", boxShadow: "0 2px 10px rgba(0,0,0,0.07)", border: "1px solid var(--app-border)" }}>

        {/* Top accent bar */}
        <div style={{ height: 4, background: "var(--app-primary)" }} />

        {/* Header */}
        <div className="p-5 border-b" style={{ borderColor: "var(--app-border)" }}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <div className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: "var(--app-primary-light)" }}>
                <ReportIcon className="h-5 w-5" style={{ color: "var(--app-primary)" }} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-[15px] truncate" style={{ color: "var(--app-text-heading)" }}>{report.name}</h3>
                  <Pin className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--app-accent)" }} />
                </div>
                <p className="text-[12px] mt-0.5" style={{ color: "var(--app-text-muted)" }}>{report.description || "Sem descrição"}</p>
              </div>
            </div>
            {/* Badges */}
            <div className="flex flex-wrap gap-1.5 items-center shrink-0">
              {openAtasCount !== null && (
                <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: "#fff0e0", color: "#f07a0a", border: "1px solid #f07a0a44" }}>
                  {openAtasCount} atas
                </span>
              )}
              {pendingCommitmentsCount !== null && (
                <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: "#e3f0fd", color: "#50a5f1", border: "1px solid #50a5f144" }}>
                  {pendingCommitmentsCount} pendentes
                </span>
              )}
              {openCommitmentsItemsCount !== null && (
                <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: "#f0e8fd", color: "#7c5cbf", border: "1px solid #7c5cbf44" }}>
                  {openCommitmentsItemsCount} em aberto
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 px-5 py-3" style={{ background: "var(--app-surface-muted)", borderBottom: collapsed ? "none" : `1px solid var(--app-border)` }}>
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-lg transition-colors"
            style={{ background: collapsed ? "var(--app-primary)" : "var(--app-accent)", color: "#fff" }}
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            {collapsed ? "Visualizar" : "Recolher"}
          </button>
          <Link href={`/config/relatorios?reportId=${report.id}`}>
            <button className="flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-lg transition-colors"
              style={{ background: "var(--app-surface)", color: "var(--app-text-muted)", border: "1px solid var(--app-border)" }}>
              <Settings2 className="h-3.5 w-3.5" />
              Customizar
            </button>
          </Link>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <button className="flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-lg transition-colors"
                style={{ background: "var(--app-surface)", color: "var(--app-text-muted)", border: "1px solid var(--app-border)" }}>
                <Maximize2 className="h-3.5 w-3.5" />
                Expandir
              </button>
            </DialogTrigger>
              <DialogContent className="!fixed !inset-0 !z-50 !flex !flex-col !bg-white !p-0 !max-w-none !w-screen !h-screen !rounded-none !border-0">
                <div className="flex flex-col h-full w-full">
                  <DialogHeader className="shrink-0 px-4 pt-4 border-b" style={{ borderColor: "var(--app-border)" }}>
                    <DialogTitle style={{ color: "var(--app-text-heading)" }}>{report.name}</DialogTitle>
                  </DialogHeader>
                  <div className="flex-1 min-h-0 min-w-0 overflow-auto px-1.5 pb-3 pt-3">
                    {reportQuery.isLoading && (
                      <p className="text-sm" style={{ color: "var(--app-text-muted)" }}>Carregando dados...</p>
                    )}
                    {reportQuery.error && (
                      <p className="text-sm text-rose-600">{reportQuery.error.message}</p>
                    )}
                    {!reportQuery.isLoading && !reportQuery.error && (
                      report.config.chart.type === "table" ? (
                        reportQuery.data?.columns?.length ? (
                          <ResultsTable reportId={report.id} columns={reportQuery.data.columns} rows={reportQuery.data.rows} isCompact={true} />
                        ) : (
                          <p className="text-sm" style={{ color: "var(--app-text-muted)" }}>Sem resultados para exibir.</p>
                        )
                      ) : (
                        <ChartView
                          type={report.config.chart.type}
                          columns={columns}
                          dimensions={report.config.dimensions}
                          metrics={report.config.metrics}
                          rows={reportQuery.data?.rows || []}
                        />
                      )
                    )}
                  </div>
                  <DialogClose asChild>
                    <Button variant="secondary" className="mt-4 self-end mx-6 mb-6">Fechar</Button>
                  </DialogClose>
                </div>
              </DialogContent>
            </Dialog>
        </div>

        {/* Dados expandidos */}
        {!collapsed && (
          <div className="p-5 space-y-4" style={{ borderTop: "1px solid var(--app-border)", background: "var(--app-surface-muted)" }}>
            {reportQuery.isLoading && (
              <p className="text-sm" style={{ color: "var(--app-text-muted)" }}>Carregando dados...</p>
            )}
            {reportQuery.error && (
              <p className="text-sm text-rose-600">{reportQuery.error.message}</p>
            )}
            {!reportQuery.isLoading && !reportQuery.error && (
              report.config.chart.type === "table" ? (
                reportQuery.data?.columns?.length ? (
                  <ResultsTable reportId={report.id} columns={reportQuery.data.columns} rows={reportQuery.data.rows} />
                ) : (
                  <p className="text-sm" style={{ color: "var(--app-text-muted)" }}>Sem resultados para exibir.</p>
                )
              ) : (
                <ChartView
                  type={report.config.chart.type}
                  columns={columns}
                  dimensions={report.config.dimensions}
                  metrics={report.config.metrics}
                  rows={reportQuery.data?.rows || []}
                />
              )
            )}
          </div>
        )}
      </div>
    </>
  );
}

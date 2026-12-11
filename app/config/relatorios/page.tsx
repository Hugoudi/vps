"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { ReportSidebar } from "@/components/bi/ReportSidebar";
import { ReportPageShell } from "@/components/bi/ReportPageShell";
import { ReportSaveDialog } from "@/components/bi/ReportSaveDialog";
import { buildQueryPayload, toCsv } from "@/lib/bi/helpers";
import { useReportBuilderStore } from "@/lib/bi/report-builder-store";
import type { QueryRequest, QueryResponse, Report, SchemaResponse } from "@/lib/bi/schemas";
import {
  createReport,
  deleteReport,
  getReport,
  getReports,
  getSchema,
  postQuery,
  updateReport,
} from "@/lib/bi/api";

function RelatoriosPageInner() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const builder = useReportBuilderStore();
  const [queryResult, setQueryResult] = useState<QueryResponse | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const searchParams = useSearchParams();
  const lastAutoRunIdRef = useRef<string | null>(null);

  const reportsQuery = useQuery<Report[], Error>({
    queryKey: ["reports"],
    queryFn: getReports,
  });

  const schemaQuery = useQuery<SchemaResponse, Error>({
    queryKey: ["schema"],
    queryFn: getSchema,
  });

  const runQuery = useMutation<QueryResponse, Error, QueryRequest>({
    mutationFn: (payload: QueryRequest) => postQuery(payload),
    onSuccess: (data) => setQueryResult(data),
  });

  const saveReport = useMutation<Report, Error, { payload: Omit<Report, "id" | "updatedAt">; id?: string }>({
    mutationFn: async ({ payload, id }: { payload: Omit<Report, "id" | "updatedAt">; id?: string }) => {
      return id ? updateReport(id, payload) : createReport(payload);
    },
    onSuccess: (data) => {
      setSelectedReport(data);
      queryClient.invalidateQueries({ queryKey: ["reports"] });
    },
  });

  const deleteReportMutation = useMutation<boolean, Error, Report, { previous?: Report[] }>({
    mutationFn: (report: Report) => deleteReport(report.id),
    onMutate: async (report: Report) => {
      await queryClient.cancelQueries({ queryKey: ["reports"] });
      const previous = queryClient.getQueryData<Report[]>(["reports"]);
      queryClient.setQueryData<Report[]>(["reports"], (current) =>
        (current || []).filter((item) => item.id !== report.id)
      );
      return { previous };
    },
    onError: (_error, _report, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["reports"], context.previous);
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["reports"] }),
  });

  const togglePinMutation = useMutation<Report, Error, Report>({
    mutationFn: async (report: Report) =>
      updateReport(report.id, {
        name: report.name,
        description: report.description || "",
        config: report.config,
        isPinned: !report.isPinned,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["reports"] }),
  });

  useEffect(() => {
    const reportId = searchParams.get("reportId");
    if (!reportId) return;
    
    getReport(reportId)
      .then((report) => {
        setSelectedReport(report);
        builder.setFromConfig(report.config);
        lastAutoRunIdRef.current = null;
      })
      .catch(() => null);
  }, [searchParams]);
  
  // Quando o relatório é atualizado com sucesso, recarregar do banco para com certeza ter o state correto
  useEffect(() => {
    if (!selectedReport) return;
    const timer = setTimeout(() => {
      getReport(selectedReport.id)
        .then((report) => {
          builder.setFromConfig(report.config);
        })
        .catch(() => null);
    }, 500);
    return () => clearTimeout(timer);
  }, [selectedReport?.updatedAt]);


  const columns = useMemo(() => {
    if (!schemaQuery.data) return [];
    const table = schemaQuery.data.tables.find((item) => item.name === builder.table);
    return table?.columns || [];
  }, [schemaQuery.data, builder.table]);

  const payload = useMemo(() => buildQueryPayload(builder, columns), [builder, columns]);
  const canRun = useMemo(
    () => Boolean(builder.table && builder.metrics.some((metric) => metric.field && metric.as)),
    [builder.table, builder.metrics]
  );

  useEffect(() => {
    if (!selectedReport) return;
    if (lastAutoRunIdRef.current === selectedReport.id) return;
    if (!canRun) return;
    lastAutoRunIdRef.current = selectedReport.id;
    runQuery.mutate(payload);
  }, [selectedReport, canRun, payload, runQuery]);

  useEffect(() => {
    if (!builder.autoRun || !canRun || runQuery.isPending) return;
    const timer = setTimeout(() => runQuery.mutate(payload), 600);
    return () => clearTimeout(timer);
  }, [builder.autoRun, canRun, payload, runQuery]);

  const handleRun = () => {
    if (!canRun) return;
    runQuery.mutate(payload);
  };

  const handleExportCsv = () => {
    if (!queryResult) return;
    const csv = toCsv(queryResult.columns, queryResult.rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `report-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSave = ({ name, description, isPinned }: { name: string; description: string; isPinned: boolean }) => {
    if (!builder.table) return;
    // Recalcular payload no momento do save para garantir que está atualizado
    const currentPayload = buildQueryPayload(builder, columns);
    const reportPayload = {
      name,
      description,
      isPinned,
      config: {
        ...currentPayload,
        chart: { type: builder.chartType },
      },
    };
    saveReport.mutate({
      payload: reportPayload,
      id: selectedReport?.id,
    });
    setSaveOpen(false);
  };

  const handleOpenReport = (report: Report) => {
    setSelectedReport(report);
    builder.setFromConfig(report.config);
    router.replace(`/config/relatorios?reportId=${report.id}`);
  };

  const handleCreateNew = () => {
    builder.reset();
    setSelectedReport(null);
    setQueryResult(null);
    router.replace("/config/relatorios");
  };

  const handleDeleteReport = (report: Report) => {
    if (!window.confirm("Remover este relatorio?")) return;
    deleteReportMutation.mutate(report);
  };

  const handleTogglePin = async (report: Report) => {
    try {
      await togglePinMutation.mutateAsync(report);
      router.push("/");
    } catch (_error) {
      // no-op, error handled by mutation state
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-slate-50">
      <div className="container mx-auto max-w-[1600px] space-y-8 px-4 py-8">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 shadow-lg shadow-blue-500/25">
              <svg className="h-7 w-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
            </div>
            <div>
              <h1 className="text-3xl font-bold text-slate-900">Relatórios BI</h1>
              <p className="text-sm text-slate-600">
                Crie, visualize e salve relatórios personalizados. Use ⭐ para fixar na tela principal.
              </p>
            </div>
          </div>
        </div>
        
        <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
          <ReportSidebar
            reports={reportsQuery.data || []}
            isLoading={reportsQuery.isLoading}
            error={reportsQuery.error?.message || null}
            selectedReportId={selectedReport?.id || null}
            onSelect={handleOpenReport}
            onCreateNew={handleCreateNew}
            onDelete={handleDeleteReport}
            onTogglePin={handleTogglePin}
          />
          <div className="space-y-6">
            <ReportPageShell
              schema={schemaQuery.data}
              schemaLoading={schemaQuery.isLoading}
              schemaError={schemaQuery.error?.message || null}
              builder={builder}
              queryResult={queryResult}
              queryLoading={runQuery.isPending}
              queryError={runQuery.error?.message || null}
              onRun={handleRun}
              onSave={() => setSaveOpen(true)}
              onExportCsv={handleExportCsv}
            />
          </div>
        </div>

        <ReportSaveDialog
          open={saveOpen}
          onOpenChange={setSaveOpen}
          selectedReport={selectedReport}
          onSave={handleSave}
          isSaving={saveReport.isPending}
        />
      </div>
    </div>
  );
}

export default function RelatoriosPage() {
  return (
    <Suspense fallback={null}>
      <RelatoriosPageInner />
    </Suspense>
  );
}

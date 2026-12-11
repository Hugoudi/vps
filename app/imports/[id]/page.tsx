import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import CompanySelector from "./company-selector";

export const dynamic = "force-dynamic";

async function getImportJob(id: string) {
  if (!id) return null;
  try {
    const res = await fetch(`/api/import-jobs/${id}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()).job as any;
  } catch (error) {
    console.error("Erro ao buscar importação", error);
    return null;
  }
}

export default async function ImportJobDetail({ params }: { params: { id: string } }) {
  const job = await getImportJob(params.id);
  if (!job) return <p className="text-sm text-slate-600">Importação não encontrada.</p>;

  // job.log tem: { summary, extractedData }
  const logData = job.log as any;
  const summary = logData?.summary || "";
  const extractedData = logData?.extractedData || {};
  const cabecalho = extractedData?.cabecalho || {};
  const parsed = logData?.parsed || job.log || null;
  const items = parsed?.items || [];
  const analise = parsed?.analise || {};

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Importação</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-slate-700 space-y-2">
          <div className="flex flex-wrap gap-3 text-xs text-slate-600">
            <span><strong>Órgão:</strong> {cabecalho?.orgao || parsed?.orgao || job.orgao || "—"}</span>
            <span><strong>Processo:</strong> {cabecalho?.numeroProcesso || parsed?.numeroProcesso || job.numeroProcesso || "—"}</span>
            <span><strong>Edital:</strong> {cabecalho?.numeroEdital || parsed?.numeroEdital || job.numeroEdital || "—"}</span>
            <span><strong>Ano:</strong> {cabecalho?.ano || parsed?.ano || job.ano || "—"}</span>
            <span><strong>Data importação:</strong> {formatDate(job.createdAt)}</span>
            <span><strong>Empresa:</strong> {job.company?.name || "—"}</span>
          </div>
          <div>
            <h3 className="font-semibold">Empresa participante</h3>
            <CompanySelector importJobId={job.id} initialCompanyId={job.company?.id || job.companyId} />
          </div>
          <div>
            <h3 className="font-semibold">Modalidade</h3>
            <p>{cabecalho?.modalidade || parsed?.modalidade || "—"}</p>
          </div>
          <div>
            <h3 className="font-semibold">Objeto</h3>
            <p>{cabecalho?.objeto || parsed?.objeto || "—"}</p>
          </div>
          <div>
            <h3 className="font-semibold">Valor Estimado</h3>
            <p>{cabecalho?.valorEstimado || parsed?.valorEstimado || "—"}</p>
          </div>
        </CardContent>
      </Card>

      {/* Card com o Parecer Jurídico Completo */}
      {summary && (
        <Card>
          <CardHeader>
            <CardTitle>📋 Parecer Jurídico Gerado</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-800">
            <div className="whitespace-pre-wrap bg-slate-50 p-4 rounded border border-slate-200 max-h-[600px] overflow-y-auto">
              {summary}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

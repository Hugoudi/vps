"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Gavel, Copy, Printer, CheckCheck, Archive, Send, ChevronDown, ChevronUp, Loader2, ExternalLink, Info } from "lucide-react";
import { TIPOS_IMPUGNACAO, TRIBUNAL_SEARCH_URLS } from "@/lib/impugnacao-knowledge";

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface ImpugnacaoListItem {
  id: string;
  createdAt: string;
  tituloEdital: string | null;
  orgao: string | null;
  numeroEdital: string | null;
  motivoUsuario: string;
  status: "GERADA" | "ENVIADA" | "ARQUIVADA";
}

interface ImpugnacaoFull extends ImpugnacaoListItem {
  textoGerado: string;
}

interface Licitacao {
  id: string;
  titulo: string;
  orgao: string | null;
  numero: string | null;
}

const STATUS_LABELS = {
  GERADA: { label: "Gerada", color: "bg-blue-100 text-blue-700" },
  ENVIADA: { label: "Enviada", color: "bg-green-100 text-green-700" },
  ARQUIVADA: { label: "Arquivada", color: "bg-slate-100 text-slate-500" },
};

function fDate(d: string) {
  return new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

// ─── Página ───────────────────────────────────────────────────────────────────

export default function ImpugnacaoPage() {
  const qc = useQueryClient();
  const [licitacaoId, setLicitacaoId] = useState("");
  const [motivo, setMotivo] = useState("");
  const [editalTexto, setEditalTexto] = useState("");
  const [showEditalManual, setShowEditalManual] = useState(false);
  const [tiposSelecionados, setTiposSelecionados] = useState<string[]>([]);
  const [resultado, setResultado] = useState<ImpugnacaoFull | null>(null);
  const [expandido, setExpandido] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  // Listar impugnações existentes
  const { data, refetch } = useQuery<{ impugnacoes: ImpugnacaoListItem[] }>({
    queryKey: ["impugnacoes"],
    queryFn: () => fetch("/api/impugnacao").then((r) => r.json()),
    staleTime: 60_000,
  });
  const historia = data?.impugnacoes ?? [];

  // Listar licitações para vincular
  const { data: bidsData } = useQuery<{ bids: Licitacao[] }>({
    queryKey: ["bids-impugnacao"],
    queryFn: () => fetch("/api/bids?limit=50").then((r) => r.json()),
    staleTime: 5 * 60_000,
  });
  const licitacoes = bidsData?.bids ?? [];

  // Gerar impugnação via IA
  const gerar = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/impugnacao", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          licitacaoId: licitacaoId || undefined,
          motivoUsuario: motivo,
          editalTexto: editalTexto || undefined,
          tiposImpugnacao: tiposSelecionados,
        }),
      });
      if (!r.ok) { const e = await r.json(); throw new Error(e.error || "Erro ao gerar"); }
      return r.json() as Promise<{ impugnacao: ImpugnacaoFull }>;
    },
    onSuccess: (d) => {
      setResultado(d.impugnacao);
      qc.invalidateQueries({ queryKey: ["impugnacoes"] });
    },
  });

  // Atualizar status
  const atualizarStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      fetch(`/api/impugnacao/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }).then((r) => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["impugnacoes"] }); if (resultado) refetch(); },
  });

  // Excluir
  const excluir = useMutation({
    mutationFn: (id: string) => fetch(`/api/impugnacao/${id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["impugnacoes"] }); if (resultado?.id === expandido) setResultado(null); },
  });

  // Buscar texto completo de uma impugnação
  const verCompleta = async (id: string) => {
    if (expandido === id) { setExpandido(null); return; }
    const r = await fetch(`/api/impugnacao/${id}`);
    const d = await r.json();
    setExpandido(id);
    if (d.impugnacao?.textoGerado) setResultado(d.impugnacao);
  };

  function copiarTexto(texto: string) {
    navigator.clipboard.writeText(texto);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  function imprimirTexto(texto: string) {
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Impugnação</title><style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;line-height:1.7;font-size:13pt;} pre{white-space:pre-wrap;font-family:inherit;}</style></head><body><pre>${texto.replace(/</g, "&lt;")}</pre></body></html>`);
    win.document.close();
    win.print();
  }

  const canGenerate = motivo.trim().length > 20;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <PageHeader
        title="Impugnação com IA"
        subtitle="Gere petições de impugnação fundamentadas na Lei 14.133/2021 com auxílio de inteligência artificial."
      />

      {/* Formulário de geração */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Gavel className="w-4 h-4" /> Nova Impugnação
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Vincular licitação */}
          <div>
            <Label className="mb-1.5 block">Licitação relacionada <span className="text-muted-foreground font-normal">(opcional — carrega o edital automaticamente)</span></Label>
            <Select value={licitacaoId} onChange={(e) => setLicitacaoId(e.target.value)}>
              <option value="">Não vincular</option>
              {licitacoes.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.orgao ? `${l.orgao} — ` : ""}{l.titulo?.slice(0, 80)}
                </option>
              ))}
            </Select>
          </div>

          {/* Tipos de impugnação */}
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Label>Tipo(s) de vício / irregularidade</Label>
              <span className="text-xs text-muted-foreground">(selecione todos que se aplicam — guia a jurisprudência usada)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {TIPOS_IMPUGNACAO.map((tipo) => {
                const ativo = tiposSelecionados.includes(tipo.value);
                return (
                  <button
                    key={tipo.value}
                    type="button"
                    onClick={() =>
                      setTiposSelecionados((prev) =>
                        ativo ? prev.filter((v) => v !== tipo.value) : [...prev, tipo.value]
                      )
                    }
                    className={`text-left rounded-lg border p-2.5 text-xs transition-all hover:border-blue-400 ${
                      ativo ? "border-blue-500 bg-blue-50 text-blue-800" : "border-border text-muted-foreground"
                    }`}
                  >
                    <p className={`font-semibold ${ativo ? "text-blue-800" : "text-foreground"}`}>{tipo.label}</p>
                    <p className="mt-0.5 leading-relaxed">{tipo.descricao}</p>
                  </button>
                );
              })}
            </div>
            {tiposSelecionados.length > 0 && (
              <p className="text-xs text-blue-600 mt-1.5 flex items-center gap-1">
                <Info className="w-3 h-3" />
                {tiposSelecionados.length} tipo{tiposSelecionados.length > 1 ? "s" : ""} selecionado{tiposSelecionados.length > 1 ? "s" : ""} — a IA vai injetar acórdãos reais do TCU/STJ/STF para cada tipo.
              </p>
            )}
          </div>

          {/* Busca nos tribunais */}
          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-xs text-muted-foreground">Pesquisar jurisprudência real:</span>
            {Object.entries(TRIBUNAL_SEARCH_URLS).map(([nome, url]) => (
              <a
                key={nome}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded font-medium text-slate-700 transition-colors"
              >
                {nome} <ExternalLink className="w-2.5 h-2.5" />
              </a>
            ))}
          </div>

          {/* Texto do edital manual */}
          <div>
            <button
              type="button"
              className="text-sm text-blue-600 hover:underline flex items-center gap-1"
              onClick={() => setShowEditalManual((v) => !v)}
            >
              {showEditalManual ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              {showEditalManual ? "Ocultar" : "Ou cole o texto do edital manualmente"}
            </button>
            {showEditalManual && (
              <textarea
                className="mt-2 w-full rounded-md border border-input bg-background p-2 text-sm min-h-[120px] resize-y focus:outline-none focus:ring-1 focus:ring-ring"
                placeholder="Cole aqui o texto ou trechos relevantes do edital..."
                value={editalTexto}
                onChange={(e) => setEditalTexto(e.target.value)}
              />
            )}
          </div>

          {/* Motivo */}
          <div>
            <Label className="mb-1.5 block">O que deseja questionar / impugnar? *</Label>
            <textarea
              className="w-full rounded-md border border-input bg-background p-2 text-sm min-h-[100px] resize-y focus:outline-none focus:ring-1 focus:ring-ring"
              placeholder="Descreva os vícios, irregularidades ou cláusulas abusivas do edital que deseja contestar. Seja específico para obter um texto mais preciso..."
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
            <p className="text-xs text-muted-foreground mt-1">{motivo.length} caracteres — mínimo 20</p>
          </div>

          <Button
            onClick={() => gerar.mutate()}
            disabled={!canGenerate || gerar.isPending}
            className="gap-2 w-full sm:w-auto"
          >
            {gerar.isPending ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Gerando (pode levar até 30s)...</>
            ) : (
              <><Gavel className="w-4 h-4" /> Gerar Impugnação com IA</>
            )}
          </Button>

          {gerar.isError && (
            <p className="text-sm text-red-600">{(gerar.error as Error).message}</p>
          )}
        </CardContent>
      </Card>

      {/* Resultado da geração */}
      {resultado && !gerar.isPending && (
        <Card className="border-green-200 bg-green-50/30">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base text-green-800">Impugnação Gerada</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => copiarTexto(resultado.textoGerado)}>
                  {copiado ? <CheckCheck className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                  {copiado ? "Copiado" : "Copiar"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => imprimirTexto(resultado.textoGerado)}>
                  <Printer className="w-4 h-4" /> Imprimir
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap text-sm font-sans leading-7 text-foreground bg-white rounded border p-4 max-h-[500px] overflow-y-auto">
              {resultado.textoGerado}
            </pre>
            <p className="text-xs text-muted-foreground mt-3">
              Substitua os colchetes pelo nome da empresa, CNPJ, representante e cidade antes de protocolar.
            </p>
            <div className="flex gap-2 mt-3">
              <Button size="sm" variant="ghost" onClick={() => atualizarStatus.mutate({ id: resultado.id, status: "ENVIADA" })} disabled={resultado.status === "ENVIADA"}>
                <Send className="w-3 h-3 mr-1" /> Marcar como Enviada
              </Button>
              <Button size="sm" variant="ghost" onClick={() => atualizarStatus.mutate({ id: resultado.id, status: "ARQUIVADA" })} disabled={resultado.status === "ARQUIVADA"}>
                <Archive className="w-3 h-3 mr-1" /> Arquivar
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Histórico */}
      {historia.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Histórico de Impugnações</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {historia.map((imp) => {
                const st = STATUS_LABELS[imp.status] ?? STATUS_LABELS.GERADA;
                const isOpen = expandido === imp.id;
                return (
                  <div key={imp.id} className="border rounded-lg overflow-hidden">
                    <button
                      className="w-full flex items-center justify-between p-3 hover:bg-muted/30 transition-colors text-left"
                      onClick={() => verCompleta(imp.id)}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <span className={`text-xs px-2 py-0.5 rounded font-medium shrink-0 mt-0.5 ${st.color}`}>{st.label}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium line-clamp-1">
                            {imp.orgao ?? "Sem órgão"}{imp.numeroEdital ? ` — ${imp.numeroEdital}` : ""}
                          </p>
                          <p className="text-xs text-muted-foreground line-clamp-1">{imp.motivoUsuario}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 ml-3">
                        <span className="text-xs text-muted-foreground">{fDate(imp.createdAt)}</span>
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </div>
                    </button>

                    {isOpen && resultado && resultado.id === imp.id && (
                      <div className="border-t p-3 bg-slate-50 space-y-3">
                        <pre className="whitespace-pre-wrap text-sm font-sans leading-7 text-foreground bg-white rounded border p-3 max-h-[400px] overflow-y-auto">
                          {resultado.textoGerado}
                        </pre>
                        <div className="flex gap-2 flex-wrap">
                          <Button size="sm" variant="ghost" onClick={() => copiarTexto(resultado.textoGerado)}>
                            <Copy className="w-3 h-3 mr-1" /> Copiar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => imprimirTexto(resultado.textoGerado)}>
                            <Printer className="w-3 h-3 mr-1" /> Imprimir
                          </Button>
                          {imp.status === "GERADA" && (
                            <Button size="sm" variant="ghost" onClick={() => atualizarStatus.mutate({ id: imp.id, status: "ENVIADA" })}>
                              <Send className="w-3 h-3 mr-1" /> Marcar Enviada
                            </Button>
                          )}
                          {imp.status !== "ARQUIVADA" && (
                            <Button size="sm" variant="ghost" onClick={() => atualizarStatus.mutate({ id: imp.id, status: "ARQUIVADA" })}>
                              <Archive className="w-3 h-3 mr-1" /> Arquivar
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" className="text-red-600 hover:text-red-700 ml-auto" onClick={() => { if (confirm("Excluir esta impugnação?")) excluir.mutate(imp.id); }}>
                            Excluir
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

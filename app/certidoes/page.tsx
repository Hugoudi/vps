"use client";

import { useEffect, useState, useRef } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { AlertTriangle, CheckCircle2, Plus, Pencil, Trash2, Upload, FileText, XCircle, RefreshCw } from "lucide-react";
import { emissorPara, EMISSOR_INFO } from "@/lib/certidao-match";

// ─── Tipos ────────────────────────────────────────────────────────────────────

type CertidaoStatus = "VALIDA" | "VENCENDO" | "VENCIDA";

interface Certidao {
  id: string;
  tipo: string;
  orgaoEmissor: string;
  numero: string | null;
  dataEmissao: string | null;
  dataVencimento: string;
  diasAviso: number[];
  observacao: string | null;
  arquivoNome: string | null;
  arquivoPath: string | null;
  status: CertidaoStatus;
  diasRestantes: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────


function StatusBadge({ status, dias }: { status: CertidaoStatus; dias: number }) {
  if (status === "VENCIDA")
    return (
      <Badge className="bg-red-100 text-red-700 border-red-300 gap-1">
        <XCircle className="w-3 h-3" /> Vencida
      </Badge>
    );
  if (status === "VENCENDO")
    return (
      <Badge className="bg-amber-100 text-amber-700 border-amber-300 gap-1">
        <AlertTriangle className="w-3 h-3" /> Vence em {dias}d
      </Badge>
    );
  return (
    <Badge className="bg-green-100 text-green-700 border-green-300 gap-1">
      <CheckCircle2 className="w-3 h-3" /> Válida ({dias}d)
    </Badge>
  );
}

// ─── Formulário ───────────────────────────────────────────────────────────────

const empty = {
  tipo: "",
  orgaoEmissor: "",
  numero: "",
  dataEmissao: "",
  dataVencimento: "",
  diasAviso: "30,15,7,3",
  observacao: "",
};

function CertidaoModal({
  open,
  onClose,
  onSaved,
  initial,
  draft,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (newId?: string) => void;
  initial: Certidao | null;
  draft?: Partial<typeof empty> | null;
}) {
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initial) {
      setForm({
        tipo: initial.tipo,
        orgaoEmissor: initial.orgaoEmissor,
        numero: initial.numero ?? "",
        dataEmissao: initial.dataEmissao ? initial.dataEmissao.slice(0, 10) : "",
        dataVencimento: initial.dataVencimento.slice(0, 10),
        diasAviso: initial.diasAviso.join(","),
        observacao: initial.observacao ?? "",
      });
    } else {
      setForm({ ...empty, ...(draft ?? {}) });
    }
    setError("");
  }, [initial, open, draft]);

  function field(key: keyof typeof empty) {
    return {
      value: form[key],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value })),
    };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload = {
        tipo: form.tipo,
        orgaoEmissor: form.orgaoEmissor,
        numero: form.numero || null,
        dataEmissao: form.dataEmissao || null,
        dataVencimento: form.dataVencimento,
        diasAviso: form.diasAviso.split(",").map((n) => parseInt(n.trim(), 10)).filter((n) => !isNaN(n)),
        observacao: form.observacao || null,
      };

      const url = initial ? `/api/certidoes/${initial.id}` : "/api/certidoes";
      const method = initial ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json();
        setError(body.error ?? "Erro ao salvar");
        return;
      }
      const created = await res.json().catch(() => null);
      onSaved(!initial ? created?.id : undefined);
      onClose();
    } catch {
      setError("Erro de conexão");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{initial ? "Editar certidão" : "Nova certidão"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1">
              <Label htmlFor="tipo">Tipo *</Label>
              <Input id="tipo" placeholder="Ex: Certidão Negativa de Débitos Federais" required {...field("tipo")} />
            </div>
            <div className="col-span-2 space-y-1">
              <Label htmlFor="emissor">Órgão emissor *</Label>
              <Input id="emissor" placeholder="Ex: Receita Federal" required {...field("orgaoEmissor")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="numero">Número / protocolo</Label>
              <Input id="numero" placeholder="Opcional" {...field("numero")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="emissao">Data de emissão</Label>
              <Input id="emissao" type="date" {...field("dataEmissao")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="vencimento">Data de vencimento *</Label>
              <Input id="vencimento" type="date" required {...field("dataVencimento")} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="diasAviso" title="Dias antes do vencimento para enviar alerta">
                Dias de aviso
              </Label>
              <Input id="diasAviso" placeholder="30,15,7,3" {...field("diasAviso")} />
            </div>
            <div className="col-span-2 space-y-1">
              <Label htmlFor="obs">Observações</Label>
              <Textarea id="obs" rows={2} {...field("observacao")} />
            </div>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Upload de PDF ────────────────────────────────────────────────────────────

function UploadModal({
  certidao,
  onClose,
  onSaved,
}: {
  certidao: Certidao;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError("");
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch(`/api/certidoes/${certidao.id}/arquivo`, { method: "POST", body: fd });
      if (!res.ok) {
        const b = await res.json();
        setError(b.error ?? "Erro no upload");
        return;
      }
      onSaved();
      onClose();
    } catch {
      setError("Erro de conexão");
    } finally {
      setUploading(false);
    }
  }

  async function removeArquivo() {
    if (!confirm("Remover o arquivo desta certidão?")) return;
    setUploading(true);
    try {
      await fetch(`/api/certidoes/${certidao.id}/arquivo`, { method: "DELETE" });
      onSaved();
      onClose();
    } finally {
      setUploading(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Arquivo — {certidao.tipo}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {certidao.arquivoNome && (
            <div className="flex items-center gap-2 rounded border px-3 py-2 text-sm bg-slate-50">
              <FileText className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate flex-1">{certidao.arquivoNome}</span>
              <button
                onClick={removeArquivo}
                className="text-red-500 hover:text-red-700"
                title="Remover arquivo"
                disabled={uploading}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
          <div>
            <input ref={inputRef} type="file" accept=".pdf,application/pdf" className="hidden" onChange={upload} />
            <Button
              type="button"
              variant="outline"
              className="w-full gap-2"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="w-4 h-4" />
              {uploading ? "Enviando…" : certidao.arquivoNome ? "Substituir PDF" : "Enviar PDF"}
            </Button>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────

export default function CertidoesPage() {
  const [certidoes, setCertidoes] = useState<Certidao[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Certidao | null>(null);
  const [uploadTarget, setUploadTarget] = useState<Certidao | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [renovando, setRenovando] = useState<string | null>(null);
  const [renovarMsg, setRenovarMsg] = useState("");
  const [tokenInfo, setTokenInfo] = useState<{ hasToken: boolean; tokenPreview: string | null } | null>(null);
  const [tokenModal, setTokenModal] = useState(false);
  const [tokenDraft, setTokenDraft] = useState("");
  const [salvandoToken, setSalvandoToken] = useState(false);
  const [tokenMsg, setTokenMsg] = useState("");

  async function loadTokenInfo() {
    const res = await fetch("/api/certidoes/config").catch(() => null);
    if (res?.ok) setTokenInfo(await res.json());
  }

  async function salvarToken(v: string) {
    setSalvandoToken(true);
    setTokenMsg("");
    try {
      const res = await fetch("/api/certidoes/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: v }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTokenMsg(body.error ?? "Falha ao salvar");
        return;
      }
      setTokenModal(false);
      setTokenDraft("");
      await loadTokenInfo();
    } catch {
      setTokenMsg("Erro de conexão");
    } finally {
      setSalvandoToken(false);
    }
  }

  async function renovar(c: Certidao) {
    setRenovando(c.id);
    setRenovarMsg("");
    try {
      const res = await fetch(`/api/certidoes/${c.id}/renovar`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRenovarMsg(body.error ?? "Renovação falhou");
        return;
      }
      await load();
    } catch {
      setRenovarMsg("Erro de conexão ao renovar");
    } finally {
      setRenovando(null);
    }
  }
  const [draft, setDraft] = useState<Partial<typeof empty> | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [lendo, setLendo] = useState(false);
  const [lerErro, setLerErro] = useState("");
  const pdfInputRef = useRef<HTMLInputElement>(null);

  // Enviar PDF → IA lê → abre o cadastro preenchido; ao salvar, o arquivo
  // já entra anexado na certidão criada.
  async function lerPdf(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLendo(true);
    setLerErro("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/certidoes/extrair", { method: "POST", body: fd });
      const body = await res.json();
      if (!res.ok) {
        setLerErro(body.error ?? "Não consegui ler o PDF");
        return;
      }
      setPendingFile(file);
      setDraft({
        tipo: body.tipo || "",
        orgaoEmissor: body.orgaoEmissor || "",
        numero: body.numero || "",
        dataEmissao: body.dataEmissao || "",
        dataVencimento: body.dataVencimento || "",
      });
      setEditing(null);
      setModalOpen(true);
    } catch {
      setLerErro("Erro de conexão");
    } finally {
      setLendo(false);
    }
  }

  async function onModalSaved(newId?: string) {
    if (pendingFile && newId) {
      const fd = new FormData();
      fd.append("file", pendingFile);
      await fetch(`/api/certidoes/${newId}/arquivo`, { method: "POST", body: fd }).catch(() => {});
    }
    setPendingFile(null);
    setDraft(null);
    await load();
  }

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/certidoes");
      if (res.ok) setCertidoes(await res.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); loadTokenInfo(); }, []);

  async function confirmDelete(c: Certidao) {
    if (!confirm(`Excluir a certidão "${c.tipo}"? Esta ação não pode ser desfeita.`)) return;
    setDeleting(c.id);
    try {
      await fetch(`/api/certidoes/${c.id}`, { method: "DELETE" });
      await load();
    } finally {
      setDeleting(null);
    }
  }

  const vencidas = certidoes.filter((c) => c.status === "VENCIDA").length;
  const vencendo = certidoes.filter((c) => c.status === "VENCENDO").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Carteira de Certidões"
        subtitle="Habilitação documental e alertas de vencimento"
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "Certidões" }]}
        actions={
          <div className="flex gap-2 items-center">
            {lerErro && <span className="text-xs text-red-600 max-w-[260px]">{lerErro}</span>}
            <input ref={pdfInputRef} type="file" accept=".pdf,application/pdf" className="hidden" onChange={lerPdf} />
            <Button variant="outline" className="gap-2" disabled={lendo} onClick={() => pdfInputRef.current?.click()}>
              <Upload className="w-4 h-4" /> {lendo ? "Lendo PDF…" : "PDF + IA"}
            </Button>
            <Button className="gap-2" onClick={() => { setDraft(null); setEditing(null); setModalOpen(true); }}>
              <Plus className="w-4 h-4" /> Nova certidão
            </Button>
          </div>
        }
      />

      {/* Banners de resumo */}
      {(vencidas > 0 || vencendo > 0) && (
        <div className="flex flex-wrap gap-3">
          {vencidas > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700">
              <XCircle className="w-4 h-4 shrink-0" />
              <strong>{vencidas}</strong> certidão(ões) vencida(s) — providencie a renovação
            </div>
          )}
          {vencendo > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-700">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <strong>{vencendo}</strong> certidão(ões) vencendo em breve
            </div>
          )}
        </div>
      )}

      <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800 space-y-2">
        <div className="flex items-start gap-2">
          <RefreshCw className="w-4 h-4 mt-0.5 shrink-0" />
          <p>
            <strong>Renovação automática:</strong> certidões do TST são emitidas grátis.
            Certidões Federais (Receita/PGFN) passam pela Infosimples — serviço pago de
            ~R$0,25 por emissão, cobrado da <strong>sua</strong> conta lá. As demais são
            renovadas manualmente no portal do órgão. Detalhes em{" "}
            <a href="https://liciteagora.com.br/certidoes" className="underline font-medium" target="_blank" rel="noreferrer">
              liciteagora.com.br/certidoes
            </a>
            .
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap pl-6">
          {tokenInfo === null ? null : tokenInfo.hasToken ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Token Infosimples ativo ({tokenInfo.tokenPreview})</span>
              <button className="underline text-xs" onClick={() => setTokenModal(true)}>
                trocar
              </button>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>Para renovar CND Federal, cadastre seu token da</span>
              <a href="https://infosimples.com" className="underline font-medium" target="_blank" rel="noreferrer">
                infosimples.com
              </a>
              <button className="underline font-medium" onClick={() => setTokenModal(true)}>
                Cadastrar token
              </button>
            </>
          )}
        </div>
      </div>

      {tokenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setTokenModal(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold">Token Infosimples — CND Federal</h3>
            <p className="text-sm text-gray-600">
              A renovação de certidões Federais é feita pela API da Infosimples e cada emissão
              (~R$0,25) é cobrada da sua conta lá. Crie a conta, adicione crédito e cole o
              token de produção aqui. O token não é exibido depois de salvo.
            </p>
            <input
              type="password"
              className="w-full rounded-md border px-3 py-2 text-sm"
              placeholder="Cole seu token Infosimples"
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.target.value)}
            />
            {tokenMsg && <p className="text-xs text-red-600">{tokenMsg}</p>}
            <div className="flex justify-end gap-2">
              {tokenInfo?.hasToken && (
                <Button variant="ghost" onClick={() => salvarToken("")}>Remover token</Button>
              )}
              <Button variant="outline" onClick={() => setTokenModal(false)}>Cancelar</Button>
              <Button disabled={salvandoToken} onClick={() => salvarToken(tokenDraft)}>
                {salvandoToken ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {renovarMsg && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-700">
          {renovarMsg}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Certidões cadastradas</CardTitle>
        </CardHeader>
        <CardContent>
          {loading && <p className="text-sm text-slate-500">Carregando…</p>}
          {!loading && certidoes.length === 0 && (
            <div className="py-10 text-center text-slate-500">
              <p className="mb-3">Nenhuma certidão cadastrada.</p>
              <Button variant="outline" onClick={() => { setEditing(null); setModalOpen(true); }}>
                <Plus className="w-4 h-4 mr-2" /> Adicionar primeira certidão
              </Button>
            </div>
          )}
          {!loading && certidoes.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-medium uppercase tracking-wide text-slate-500 border-b">
                    <th className="pb-2 pr-4">Status</th>
                    <th className="pb-2 pr-4">Tipo</th>
                    <th className="pb-2 pr-4">Órgão emissor</th>
                    <th className="pb-2 pr-4">Número</th>
                    <th className="pb-2 pr-4">Emissão</th>
                    <th className="pb-2 pr-4">Vencimento</th>
                    <th className="pb-2 pr-4">Arquivo</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {certidoes.map((c) => (
                    <tr key={c.id} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="py-2 pr-4">
                        <StatusBadge status={c.status} dias={c.diasRestantes} />
                      </td>
                      <td className="py-2 pr-4 font-medium max-w-[200px] truncate" title={c.tipo}>
                        {c.tipo}
                      </td>
                      <td className="py-2 pr-4 text-slate-600">{c.orgaoEmissor}</td>
                      <td className="py-2 pr-4 text-slate-500 font-mono text-xs">{c.numero ?? "—"}</td>
                      <td className="py-2 pr-4 text-slate-500">{formatDate(c.dataEmissao)}</td>
                      <td className="py-2 pr-4 font-medium">{formatDate(c.dataVencimento)}</td>
                      <td className="py-2 pr-4">
                        {c.arquivoNome ? (
                          <button
                            className="flex items-center gap-1 text-blue-600 hover:underline text-xs"
                            onClick={() => setUploadTarget(c)}
                          >
                            <FileText className="w-3 h-3" /> {c.arquivoNome}
                          </button>
                        ) : (
                          <button
                            className="text-slate-400 hover:text-slate-600 text-xs underline"
                            onClick={() => setUploadTarget(c)}
                          >
                            Anexar PDF
                          </button>
                        )}
                      </td>
                      <td className="py-2 flex items-center gap-1 justify-end">
                        {(() => {
                          const em = emissorPara(c.tipo, c.orgaoEmissor);
                          if (!em) return null;
                          const info = EMISSOR_INFO[em];
                          return (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                              title={info.pago
                                ? `Renovar no ${info.nome} — ~R$0,25 cobrado da sua conta Infosimples`
                                : `Renovar grátis no ${info.nome}`}
                              disabled={renovando === c.id}
                              onClick={() => renovar(c)}
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${renovando === c.id ? "animate-spin" : ""}`} />
                            </Button>
                          );
                        })()}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          title="Editar"
                          onClick={() => { setEditing(c); setModalOpen(true); }}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                          title="Excluir"
                          disabled={deleting === c.id}
                          onClick={() => confirmDelete(c)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <CertidaoModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setDraft(null); setPendingFile(null); }}
        onSaved={onModalSaved}
        initial={editing}
        draft={draft}
      />
      {uploadTarget && (
        <UploadModal
          certidao={uploadTarget}
          onClose={() => setUploadTarget(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}

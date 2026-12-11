"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import DOMPurify from "isomorphic-dompurify";

interface TemplateItem {
  id: string;
  name: string;
  description?: string;
  category: string;
  entityType: string;
  template: string;
  format: string;
  isActive: boolean;
  isDefault: boolean;
  createdAt: string;
}

const CATEGORIES = [
  { key: "email", label: "E-mails", color: "bg-amber-100 text-amber-700" },
  { key: "report", label: "Relatórios", color: "bg-blue-100 text-blue-700" },
  { key: "proposal", label: "Propostas / Folder", color: "bg-emerald-100 text-emerald-700" },
  { key: "pages", label: "Páginas HTML", color: "bg-purple-100 text-purple-700" },
];

const EMAIL_ENTITY_TYPES = [
  { value: "pncp_alert", label: "Alerta PNCP (individual)" },
  { value: "pncp_digest", label: "Digest PNCP (diário)" },

  { value: "monitor_keyword", label: "Alerta Monitor de Sessão" },
  { value: "certidao_alert", label: "Alerta de Certidão" },
  { value: "welcome", label: "Boas-vindas" },
  { value: "password_reset", label: "Redefinição de Senha" },
  { value: "invite", label: "Convite de Usuário" },
  { value: "verification", label: "Verificação de E-mail" },
];

const REPORT_ENTITY_TYPES = [
  { value: "Bid", label: "Licitação" },
  { value: "Proposal", label: "Proposta" },
  { value: "Ata", label: "ATA" },
  { value: "Commitment", label: "Empenho" },
];

const PROPOSAL_ENTITY_TYPES = [
  { value: "folder_pncp", label: "Folder PNCP" },

  { value: "folder_completo", label: "Folder Completo (geral)" },
];

export default function AdminTemplatesPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("email");
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    description: "",
    category: "email",
    entityType: "pncp_alert",
    template: "",
    format: "html",
    isActive: true,
  });

  const previewRef = useRef<HTMLDivElement | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  // ─── Editor de Páginas do Site ───
  const [siteFiles, setSiteFiles] = useState<{ name: string; size: number; modified: string }[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [editorContent, setEditorContent] = useState("");
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorSaved, setEditorSaved] = useState(false);
  const [editorTab, setEditorTab] = useState<"html" | "css">("html");
  const [previewKey, setPreviewKey] = useState(0); // força reload do iframe

  useEffect(() => {
    fetch("/api/admin/dashboard")
      .then((r) => {
        if (r.status === 403 || r.status === 401) {
          setIsSuperAdmin(false);
          return null;
        }
        setIsSuperAdmin(true);
        loadTemplates();
        loadSiteFiles();
        return r.json();
      })
      .catch(() => setIsSuperAdmin(false));
  }, [router]);

  async function loadTemplates() {
    setLoading(true);
    const res = await fetch("/api/report-templates");
    const data = await res.json();
    setTemplates(data.templates || []);
    setLoading(false);
  }

  async function loadSiteFiles() {
    const res = await fetch("/api/admin/site-templates?action=list");
    const data = await res.json();
    setSiteFiles(data.files || []);
  }

  async function loadSiteFile(name: string) {
    const res = await fetch(`/api/admin/site-templates?file=${encodeURIComponent(name)}`);
    const data = await res.json();
    setSelectedFile(data.name);
    setEditorContent(data.content);
    setEditorTab(data.name.endsWith(".css") ? "css" : "html");
    setEditorSaved(false);
  }

  async function saveSiteFile() {
    if (!selectedFile) return;
    setEditorSaving(true);
    const res = await fetch("/api/admin/site-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: selectedFile, content: editorContent }),
    });
    setEditorSaving(false);
    if (res.ok) {
      setEditorSaved(true);
      setPreviewKey((k) => k + 1);
      loadSiteFiles();
      setTimeout(() => setEditorSaved(false), 2000);
    }
  }

  const filtered = templates.filter((t) => t.category === activeTab);

  async function handleCreate() {
    await fetch("/api/report-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    resetForm();
    loadTemplates();
  }

  async function handleUpdate(id: string) {
    await fetch(`/api/report-templates/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    resetForm();
    loadTemplates();
  }

  async function handleDelete(id: string, isDefault: boolean) {
    if (isDefault) {
      alert("Templates padrão do sistema não podem ser excluídos.");
      return;
    }
    if (!confirm("Confirma a exclusão deste template?")) return;
    await fetch(`/api/report-templates/${id}`, { method: "DELETE" });
    loadTemplates();
  }

  function startEdit(t: TemplateItem) {
    setForm({
      name: t.name,
      description: t.description || "",
      category: t.category,
      entityType: t.entityType,
      template: t.template,
      format: t.format,
      isActive: t.isActive,
    });
    setEditingId(t.id);
    setIsCreating(false);
  }

  function resetForm() {
    setForm({
      name: "",
      description: "",
      category: activeTab,
      entityType: activeTab === "email" ? "pncp_alert" : activeTab === "proposal" ? "folder_pncp" : "Bid",
      template: "",
      format: "html",
      isActive: true,
    });
    setEditingId(null);
    setIsCreating(false);
  }

  function handlePrint() {
    if (previewRef.current) {
      const printWindow = window.open("", "", "width=900,height=700");
      if (printWindow) {
        printWindow.document.write(`
          <!DOCTYPE html><html><head><meta charset="UTF-8"><title>Preview</title>
          <style>body{font-family:Arial,sans-serif;margin:20px;line-height:1.6}*{box-sizing:border-box}@media print{body{margin:0}}</style>
          </head><body>${previewRef.current.innerHTML}</body></html>
        `);
        printWindow.document.close();
        setTimeout(() => printWindow.print(), 250);
      }
    }
  }

  const entityTypesForTab =
    activeTab === "email" ? EMAIL_ENTITY_TYPES :
    activeTab === "proposal" ? PROPOSAL_ENTITY_TYPES :
    activeTab === "report" ? REPORT_ENTITY_TYPES :
    [];

  if (isSuperAdmin === false) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-2xl font-bold text-slate-700">Acesso negado</p>
        <p className="text-slate-500">Voce precisa ser superadmin para acessar esta pagina.</p>
        <Button variant="outline" onClick={() => router.push("/admin")}>Voltar ao Admin</Button>
      </div>
    );
  }

  if (!isSuperAdmin) {
    return <div className="p-8 text-slate-500">Carregando...</div>;
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Central de Templates</h1>
          <p className="text-gray-600 text-sm mt-1">
            Gerencie layouts de e-mails, relatórios, propostas e páginas HTML
          </p>
        </div>
        <Button variant="outline" onClick={() => router.push("/admin")}>
          ← Voltar ao Admin
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            onClick={() => {
              setActiveTab(cat.key);
              resetForm();
            }}
            className={`px-4 py-2 rounded-lg font-medium text-sm transition-colors ${
              activeTab === cat.key
                ? `${cat.color} border-2 border-current`
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {cat.label}
            <span className="ml-2 text-xs opacity-70">
              ({templates.filter((t) => t.category === cat.key).length})
            </span>
          </button>
        ))}
      </div>

      {/* Lista + Botão novo */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">
          Templates de {CATEGORIES.find((c) => c.key === activeTab)?.label}
        </h2>
        <Button onClick={() => { resetForm(); setIsCreating(true); }}>
          + Novo Template
        </Button>
      </div>

      {/* Formulário */}
      {(isCreating || editingId) && (
        <Card className="p-6 mb-6 border-2 border-blue-200">
          <h3 className="font-semibold mb-4">
            {editingId ? "Editar Template" : "Novo Template"}
          </h3>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium block mb-1">Nome</label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Alerta PNCP - Padrão"
                />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Descrição</label>
                <Input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Para que serve este template?"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="text-sm font-medium block mb-1">Categoria</label>
                <select
                  className="w-full border rounded px-3 py-2 text-sm"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Tipo</label>
                <select
                  className="w-full border rounded px-3 py-2 text-sm"
                  value={form.entityType}
                  onChange={(e) => setForm({ ...form, entityType: e.target.value })}
                >
                  {entityTypesForTab.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">Formato</label>
                <select
                  className="w-full border rounded px-3 py-2 text-sm"
                  value={form.format}
                  onChange={(e) => setForm({ ...form, format: e.target.value })}
                >
                  <option value="html">HTML</option>
                  <option value="markdown">Markdown</option>
                  <option value="json">JSON</option>
                  <option value="txt">Texto</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-sm font-medium block mb-1">
                Conteúdo do Template
                <span className="text-xs text-gray-500 ml-2 font-normal">
                  Use Mustache: {"{{nome}}"}, {"{{#itens}}"}...{"{{/itens}}"}
                </span>
              </label>
              <textarea
                className="w-full border rounded p-3 font-mono text-sm min-h-[400px]"
                value={form.template}
                onChange={(e) => setForm({ ...form, template: e.target.value })}
                placeholder={`<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body style="font-family:sans-serif;background:#f4f4f5;padding:24px;">
  <div style="background:#fff;border-radius:8px;max-width:480px;margin:auto;padding:32px;">
    <h1>{{titulo}}</h1>
    <p>Olá, <strong>{{nome}}</strong>!</p>
    <p>{{mensagem}}</p>
    {{#itens}}
    <div>{{descricao}} — Qtd: {{quantidade}}</div>
    {{/itens}}
  </div>
</body>
</html>`}
              />
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="w-4 h-4"
                />
                <span className="text-sm">Template ativo</span>
              </label>
            </div>

            <div className="flex gap-2 pt-2">
              <Button onClick={() => (editingId ? handleUpdate(editingId) : handleCreate())}>
                {editingId ? "Salvar Alterações" : "Criar Template"}
              </Button>
              <Button variant="outline" onClick={() => setShowPreview(true)}>
                Preview
              </Button>
              <Button variant="outline" onClick={resetForm}>
                Cancelar
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Editor de Páginas do Site */}
      {activeTab === "pages" && (
        <div className="flex flex-col lg:flex-row gap-4 h-[calc(100vh-280px)] min-h-[500px]">
          {/* Sidebar: lista de arquivos */}
          <div className="w-full lg:w-56 shrink-0 flex flex-col gap-2">
            <h3 className="text-sm font-bold text-gray-700 px-1">Arquivos em /templates</h3>
            <div className="flex-1 overflow-auto border rounded-lg bg-white">
              {siteFiles.map((f) => (
                <button
                  key={f.name}
                  onClick={() => loadSiteFile(f.name)}
                  className={`w-full text-left px-3 py-2 text-sm border-b last:border-b-0 flex items-center gap-2 hover:bg-gray-50 transition-colors ${
                    selectedFile === f.name ? "bg-purple-50 text-purple-700 font-medium" : "text-gray-600"
                  }`}
                >
                  <svg className="w-4 h-4 shrink-0 opacity-50" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    {f.name.endsWith(".css") ? (
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/>
                    ) : (
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
                    )}
                  </svg>
                  {f.name}
                </button>
              ))}
              {siteFiles.length === 0 && (
                <p className="text-sm text-gray-400 px-3 py-4">Nenhum arquivo encontrado</p>
              )}
            </div>
          </div>

          {/* Editor + Preview */}
          <div className="flex-1 flex flex-col gap-3 min-h-0">
            {selectedFile ? (
              <>
                {/* Toolbar */}
                <div className="flex items-center justify-between bg-white border rounded-lg px-3 py-2">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-gray-700">{selectedFile}</span>
                    {editorSaved && (
                      <span className="text-xs text-green-600 font-medium">✓ Salvo</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={editorTab === "html" ? "default" : "outline"}
                      onClick={() => setEditorTab("html")}
                      className={editorTab === "html" ? "bg-purple-600 hover:bg-purple-700" : ""}
                    >
                      HTML
                    </Button>
                    <Button
                      size="sm"
                      variant={editorTab === "css" ? "default" : "outline"}
                      onClick={() => setEditorTab("css")}
                      className={editorTab === "css" ? "bg-purple-600 hover:bg-purple-700" : ""}
                    >
                      CSS
                    </Button>
                    <div className="w-px h-6 bg-gray-200 mx-1" />
                    <Button size="sm" variant="outline" onClick={() => setPreviewKey((k) => k + 1)}>
                      ↻ Atualizar preview
                    </Button>
                    <Button
                      size="sm"
                      onClick={saveSiteFile}
                      disabled={editorSaving}
                      className="bg-green-600 hover:bg-green-700 text-white"
                    >
                      {editorSaving ? "Salvando..." : "💾 Salvar"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => window.open(`/templates/${selectedFile}`, "_blank")}
                    >
                      Abrir
                    </Button>
                  </div>
                </div>

                {/* Split view: Editor | Preview */}
                <div className="flex-1 flex gap-3 min-h-0">
                  {/* Code editor */}
                  <div className="flex-1 flex flex-col min-h-0">
                    <textarea
                      className="flex-1 w-full border rounded-lg p-3 font-mono text-xs leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white"
                      value={editorContent}
                      onChange={(e) => {
                        setEditorContent(e.target.value);
                        setEditorSaved(false);
                      }}
                      spellCheck={false}
                    />
                  </div>

                  {/* Live preview */}
                  <div className="flex-1 flex flex-col min-h-0 border rounded-lg bg-white overflow-hidden">
                    <div className="bg-gray-50 border-b px-3 py-1.5 text-xs font-medium text-gray-500 flex items-center gap-2">
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                      Preview ao vivo
                    </div>
                    <iframe
                      key={previewKey}
                      src={`/templates/${selectedFile}`}
                      className="flex-1 w-full border-0"
                      title="Preview"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center border rounded-lg bg-gray-50 text-gray-400">
                <div className="text-center">
                  <svg className="w-10 h-10 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
                  <p className="text-sm font-medium">Selecione um arquivo ao lado para editar</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Lista */}
      {activeTab !== "pages" && (loading ? (
        <div className="text-center text-gray-500 py-12">Carregando templates...</div>
      ) : (
        <div className="space-y-3">
          {filtered.map((t) => (
            <Card key={t.id} className={`p-4 ${t.isDefault ? "border-amber-300 bg-amber-50/30" : ""}`}>
              <div className="flex items-start justify-between">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <h3 className="font-semibold">{t.name}</h3>
                    {t.isDefault && (
                      <Badge className="bg-amber-100 text-amber-700 text-xs">
                        Padrão do Sistema
                      </Badge>
                    )}
                    {t.isActive ? (
                      <Badge className="bg-green-100 text-green-700 text-xs">Ativo</Badge>
                    ) : (
                      <Badge className="bg-gray-100 text-gray-500 text-xs">Inativo</Badge>
                    )}
                    <Badge className="bg-blue-50 text-blue-700 text-xs uppercase">{t.format}</Badge>
                  </div>
                  {t.description && (
                    <p className="text-sm text-gray-500 mb-2">{t.description}</p>
                  )}
                  <div className="bg-gray-50 rounded p-2 font-mono text-xs max-h-24 overflow-auto text-gray-600">
                    {t.template.substring(0, 300)}
                    {t.template.length > 300 && "..."}
                  </div>
                </div>
                <div className="flex gap-2 ml-4 shrink-0">
                  <Button size="sm" variant="outline" onClick={() => startEdit(t)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={t.isDefault}
                    onClick={() => handleDelete(t.id, t.isDefault)}
                  >
                    Excluir
                  </Button>
                </div>
              </div>
            </Card>
          ))}
          {filtered.length === 0 && !isCreating && (
            <Card className="p-8 text-center text-gray-500">
              <p className="mb-2">Nenhum template nesta categoria</p>
              <p className="text-sm">Clique em "Novo Template" para criar</p>
            </Card>
          )}
        </div>
      ))}

      {/* Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-4xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b p-4">
              <h2 className="text-lg font-bold">Preview do Template</h2>
              <div className="flex items-center gap-2">
                <Button size="sm" className="bg-black text-white" onClick={handlePrint}>
                  Imprimir / PDF
                </Button>
                <button onClick={() => setShowPreview(false)} className="text-gray-400 hover:text-gray-600 text-2xl">
                  ✕
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto">
              <div
                ref={previewRef}
                className="p-6 bg-white"
                dangerouslySetInnerHTML={{
                  __html: DOMPurify.sanitize(form.template || "<p class='text-gray-500 text-center py-8'>Sem conteúdo.</p>"),
                }}
              />
            </div>
            <div className="border-t p-4 flex justify-end">
              <Button variant="outline" onClick={() => setShowPreview(false)}>
                Fechar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

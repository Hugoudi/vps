"use client";

import DOMPurify from "isomorphic-dompurify";
import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import Link from "next/link";

interface ReportTemplate {
  id: string;
  name: string;
  description?: string;
  entityType: string;
  template: string;
  format: string;
  isActive: boolean;
  createdAt: string;
}

export default function ReportsPage() {
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    description: "",
    entityType: "Bid",
    template: "",
    format: "html",
    isActive: true,
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);

  function handlePrint() {
    if (previewRef.current) {
      const printWindow = window.open("", "", "width=900,height=700");
      if (printWindow) {
        printWindow.document.write(`
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="UTF-8">
            <title>Pré-visualização do Template</title>
            <style>
              body { font-family: Arial, sans-serif; margin: 20px; line-height: 1.6; }
              * { box-sizing: border-box; }
              @media print { body { margin: 0; } }
            </style>
          </head>
          <body>
            ${previewRef.current?.innerHTML}
          </body>
          </html>
        `);
        printWindow.document.close();
        setTimeout(() => printWindow.print(), 250);
      }
    }
  }

  async function loadTemplates() {
    const res = await fetch("/api/report-templates");
    const data = await res.json();
    setTemplates(data.templates || []);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadTemplates();
  }, []);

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

  async function handleDelete(id: string) {
    if (!confirm("Confirma a exclusão deste template?")) return;
    await fetch(`/api/report-templates/${id}`, { method: "DELETE" });
    loadTemplates();
  }

  function startEdit(template: ReportTemplate) {
    setForm({
      name: template.name,
      description: template.description || "",
      entityType: template.entityType,
      template: template.template,
      format: template.format,
      isActive: template.isActive,
    });
    setEditingId(template.id);
    setIsCreating(false);
  }

  function resetForm() {
    setForm({
      name: "",
      description: "",
      entityType: "Bid",
      template: "",
      format: "html",
      isActive: true,
    });
    setIsCreating(false);
    setEditingId(null);
  }

  const entityTypes = [
    { value: "Bid", label: "Licitação" },
    { value: "Proposal", label: "Proposta" },
    { value: "Ata", label: "ATA" },
    { value: "Commitment", label: "Empenho" },
    { value: "ImportJob", label: "Importação" },
  ];

  const formats = [
    { value: "html", label: "HTML" },
    { value: "markdown", label: "Markdown" },
    { value: "json", label: "JSON" },
    { value: "pdf", label: "PDF" },
    { value: "docx", label: "Word (DOCX)" },
    { value: "txt", label: "Texto (TXT)" },
  ];

  async function handleImportFile(file: File) {
    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/report-templates/import", {
      method: "POST",
      body: formData,
    });

    if (!res.ok) {
      alert("Falha ao converter arquivo");
      return;
    }

    const data = await res.json();
    setForm((prev) => ({ ...prev, template: data.html || prev.template }));
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Templates de Relatórios</h1>
          <p className="text-gray-600 text-sm mt-1">
            Configure templates padronizados para exportação de dados
          </p>
          <div className="bg-blue-50 border border-blue-200 rounded p-3 mt-2 text-sm text-blue-700">
            💡 <strong>Exemplos de formato:</strong> Todos os templates pré-carregados são exemplos. Você pode editá-los, remover ou criar novos templates personalizados.
          </div>
        </div>
        <Link href="/config">
          <Button variant="outline">← Voltar</Button>
        </Link>
      </div>

      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold">Templates Cadastrados</h2>
        <Button onClick={() => setIsCreating(true)}>+ Novo Template</Button>
      </div>

      {/* Formulário */}
      {(isCreating || editingId) && (
        <Card className="p-6 mb-6">
          <h2 className="font-semibold mb-4">
            {editingId ? "Editar Template" : "Novo Template"}
          </h2>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium block mb-2">Nome do Template</label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ex: Relatório de Licitação Completo"
              />
            </div>

            <div>
              <label className="text-sm font-medium block mb-2">Descrição</label>
              <Input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Para que serve este template?"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium block mb-2">Tipo de Entidade</label>
                <Select
                  value={form.entityType}
                  onChange={(e) => setForm({ ...form, entityType: e.target.value })}
                >
                  {entityTypes.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="text-sm font-medium block mb-2">Formato de Saída</label>
                <Select
                  value={form.format}
                  onChange={(e) => setForm({ ...form, format: e.target.value })}
                >
                  {formats.map((fmt) => (
                    <option key={fmt.value} value={fmt.value}>
                      {fmt.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <label className="text-sm font-medium block mb-2">
                Template
                <span className="text-xs text-gray-500 ml-2">
                  Use variáveis como {"{{orgao}}"}, {"{{numeroProcesso}}"}, {"{{items}}"}, etc.
                </span>
              </label>
              <div className="flex items-center gap-3 mb-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".docx,.txt"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImportFile(file);
                  }}
                  className="hidden"
                />
                <Button
                  type="button"
                  className="bg-black text-white hover:bg-black/90"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Importar modelo (Word/TXT)
                </Button>
                <span className="text-xs text-gray-500">Converter para HTML e preencher o template</span>
              </div>
              <textarea
                className="w-full border rounded p-3 font-mono text-sm min-h-[300px]"
                value={form.template}
                onChange={(e) => setForm({ ...form, template: e.target.value })}
                placeholder={`Exemplo HTML:
<html>
  <head><title>Licitação {{numeroEdital}}/{{ano}}</title></head>
  <body>
    <h1>{{orgao}}</h1>
    <h2>Processo: {{numeroProcesso}}</h2>
    <p>{{description}}</p>
    
    <h3>Itens:</h3>
    <ul>
      {{#items}}
      <li>{{descricaoTecnica}} - Qtd: {{quantidade}} {{unidade}}</li>
      {{/items}}
    </ul>
  </body>
</html>`}
              />
              <div className="flex items-center gap-2 mt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowPreview(true)}
                >
                  Visualizar prévia
                </Button>
                <span className="text-xs text-gray-500">Abre pré-visualização em tela cheia com opção de impressão</span>
              </div>
              <p className="text-xs text-gray-500 mt-2">
                💡 Dica: Use sintaxe Mustache/Handlebars para loops e condicionais
              </p>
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

            <div className="flex gap-2 pt-4">
              <Button onClick={() => (editingId ? handleUpdate(editingId) : handleCreate())}>
                {editingId ? "Salvar Alterações" : "Criar Template"}
              </Button>
              <Button variant="outline" onClick={resetForm}>
                Cancelar
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Lista de Templates */}
      <div className="space-y-4">
        {templates.map((template) => (
          <Card key={template.id} className="p-4">
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <h3 className="font-semibold text-lg">{template.name}</h3>
                  <span className="px-2 py-1 text-xs rounded bg-blue-100 text-blue-700">
                    {entityTypes.find((t) => t.value === template.entityType)?.label}
                  </span>
                  <span className="px-2 py-1 text-xs rounded bg-gray-100 text-gray-700 uppercase">
                    {template.format}
                  </span>
                  {template.isActive && (
                    <span className="px-2 py-1 text-xs rounded bg-green-100 text-green-700">
                      ✓ Ativo
                    </span>
                  )}
                </div>
                {template.description && (
                  <p className="text-sm text-gray-600 mb-3">{template.description}</p>
                )}
                <div className="bg-gray-50 rounded p-3 font-mono text-xs max-h-32 overflow-auto">
                  {template.template.substring(0, 200)}
                  {template.template.length > 200 && "..."}
                </div>
              </div>
              <div className="flex gap-2 ml-4">
                <Button size="sm" variant="outline" onClick={() => startEdit(template)}>
                  Editar
                </Button>
                <Button size="sm" variant="destructive" onClick={() => handleDelete(template.id)}>
                  Excluir
                </Button>
              </div>
            </div>
          </Card>
        ))}
        {templates.length === 0 && !isCreating && (
          <Card className="p-8 text-center text-gray-500">
            <p className="mb-2">Nenhum template cadastrado</p>
            <p className="text-sm">
              Clique em &quot;Novo Template&quot; para criar seu primeiro template de relatório
            </p>
          </Card>
        )}
      </div>

      {/* Modal de Pré-visualização */}
      {showPreview && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-lg w-full max-w-4xl max-h-[90vh] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between border-b p-4">
              <h2 className="text-lg font-bold">Pré-visualização do Template</h2>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  className="bg-black text-white hover:bg-black/90"
                  onClick={handlePrint}
                >
                  🖨️ Imprimir / PDF
                </Button>
                <button
                  onClick={() => setShowPreview(false)}
                  className="text-gray-400 hover:text-gray-600 text-2xl leading-none"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Conteúdo da Pré-visualização */}
            <div className="flex-1 overflow-auto">
              <div
                ref={previewRef}
                className="p-6 bg-white"
                dangerouslySetInnerHTML={{
                  __html: DOMPurify.sanitize(form.template || "<p class='text-gray-500 text-center py-8'>Sem conteúdo para pré-visualizar.</p>"),
                }}
              />
            </div>

            {/* Footer */}
            <div className="border-t p-4 flex justify-end gap-2">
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

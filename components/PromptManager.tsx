"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";

interface PromptConfig {
  id: string;
  name: string;
  description?: string;
  systemPrompt: string;
  userPromptTemplate: string;
  isActive: boolean;
  createdAt: string;
}

export function PromptManager() {
  const [configs, setConfigs] = useState<PromptConfig[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    description: "",
    systemPrompt: "",
    userPromptTemplate: "",
  });

  useEffect(() => {
    loadConfigs();
  }, []);

  async function loadConfigs() {
    try {
      const res = await fetch("/api/prompt-configs");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setConfigs(data.configs || []);
    } catch (error) {
      console.error("Erro ao carregar prompts:", error);
      setConfigs([]);
    }
  }

  async function handleCreate() {
    try {
      // Validação no front-end
      if (!form.name.trim()) {
        alert("❌ O campo 'Nome' é obrigatório!");
        return;
      }
      if (!form.systemPrompt.trim()) {
        alert("❌ O campo 'System Prompt' é obrigatório!");
        return;
      }

      const res = await fetch("/api/prompt-configs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, isActive: false }),
      });
      
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || `HTTP ${res.status}`);
      }
      
      alert("✅ Prompt criado com sucesso!");
      setForm({ name: "", description: "", systemPrompt: "", userPromptTemplate: "" });
      setIsCreating(false);
      loadConfigs();
    } catch (error) {
      console.error("Erro ao criar prompt:", error);
      alert(`❌ Erro ao criar prompt: ${error instanceof Error ? error.message : "Desconhecido"}`);
    }
  }

  async function handleUpdate(id: string) {
    await fetch(`/api/prompt-configs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setForm({ name: "", description: "", systemPrompt: "", userPromptTemplate: "" });
    setEditingId(null);
    loadConfigs();
  }

  async function handleActivate(id: string) {
    await fetch(`/api/prompt-configs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: true }),
    });
    loadConfigs();
  }

  async function handleDelete(id: string) {
    if (!confirm("Confirma a exclusão?")) return;
    await fetch(`/api/prompt-configs/${id}`, { method: "DELETE" });
    loadConfigs();
  }

  function startEdit(config: PromptConfig) {
    setForm({
      name: config.name,
      description: config.description || "",
      systemPrompt: config.systemPrompt,
      userPromptTemplate: config.userPromptTemplate,
    });
    setEditingId(config.id);
    setIsCreating(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">Prompts de IA</h3>
        <Button size="sm" variant="default" onClick={() => setIsCreating(true)}>
          + Novo Prompt
        </Button>
      </div>

      {(isCreating || editingId) && (
        <Card className="p-4">
          <h4 className="font-semibold mb-3">{editingId ? "Editar Prompt" : "Novo Prompt"}</h4>
          <div className="space-y-3">
            <div>
              <label className="text-sm font-medium">
                Nome <span className="text-red-600">*</span>
              </label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ex: Padrão Governo Federal"
              />
            </div>
            <div>
              <label className="text-sm font-medium">Descrição (opcional)</label>
              <Input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Contexto ou uso deste prompt"
              />
            </div>
            <div>
              <label className="text-sm font-medium">
                System Prompt <span className="text-red-600">*</span>
              </label>
              <Textarea
                className="font-mono min-h-[100px]"
                value={form.systemPrompt}
                onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
                placeholder="Instruções para a IA sobre como interpretar o edital..."
              />
            </div>
            <div>
              <label className="text-sm font-medium">
                User Prompt Template (opcional)
              </label>
              <Textarea
                className="font-mono min-h-[100px]"
                value={form.userPromptTemplate}
                onChange={(e) => setForm({ ...form, userPromptTemplate: e.target.value })}
                placeholder="Use {{TEXT}} onde o texto do edital será inserido. Se vazio, usa apenas o System Prompt."
              />
              <p className="text-xs text-[var(--app-text-muted)] mt-1">
                Use <code>{"{{TEXT}}"}</code> como placeholder. Deixe vazio para usar valor padrão.
              </p>
            </div>
            <div className="flex gap-2">
              <Button 
                size="sm" 
                variant="default"
                onClick={() => (editingId ? handleUpdate(editingId) : handleCreate())}
                disabled={!form.name.trim() || !form.systemPrompt.trim()}
              >
                {editingId ? "💾 Salvar Alterações" : "✅ Criar Prompt"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setIsCreating(false);
                  setEditingId(null);
                  setForm({ name: "", description: "", systemPrompt: "", userPromptTemplate: "" });
                }}
              >
                Cancelar
              </Button>
            </div>
            {(!form.name.trim() || !form.systemPrompt.trim()) && (
              <p className="text-xs text-red-600 mt-2">
                ⚠️ Preencha todos os campos obrigatórios: Nome e System Prompt
              </p>
            )}
          </div>
        </Card>
      )}

      {configs.length === 0 && !isCreating ? (
        <p className="text-center text-[var(--app-text-muted)] text-sm py-8 border rounded-lg border-[var(--app-border)]">
          Nenhum prompt cadastrado
        </p>
      ) : configs.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-[var(--app-border)]">
          <Table>
            <THead>
              <TR>
                <TH className="px-4 py-3 text-left text-sm">Nome</TH>
                <TH className="px-4 py-3 text-left text-sm">Descrição</TH>
                <TH className="px-4 py-3 text-center text-sm">Status</TH>
                <TH className="px-4 py-3 text-center text-sm">Ações</TH>
              </TR>
            </THead>
            <TBody>
              {configs.map((config) => (
                <TR key={config.id}>
                  <TD className="px-4 py-3 text-sm font-medium text-slate-900">
                    {config.name}
                  </TD>
                  <TD className="px-4 py-3 text-sm text-slate-600">
                    {config.description || "—"}
                  </TD>
                  <TD className="px-4 py-3 text-center">
                    {config.isActive ? (
                      <Badge variant="success">Ativo</Badge>
                    ) : (
                      <Badge variant="secondary">Inativo</Badge>
                    )}
                  </TD>
                  <TD className="px-4 py-3">
                    <div className="flex items-center justify-center gap-2">
                      {!config.isActive && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() => handleActivate(config.id)}
                        >
                          Ativar
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs"
                        onClick={() => startEdit(config)}
                      >
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="text-xs"
                        onClick={() => handleDelete(config.id)}
                      >
                        Excluir
                      </Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      ) : null}
    </div>
  );
}

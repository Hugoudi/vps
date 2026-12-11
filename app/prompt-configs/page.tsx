"use client";

import { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export default function PromptConfigsPage() {
  const [prompts, setPrompts] = useState<any[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    description: "",
    systemPrompt: "",
    userPromptTemplate: "{{TEXT}}",
    isActive: false
  });

  const fetchPrompts = async () => {
    const res = await fetch("/api/prompt-configs");
    const data = await res.json();
    setPrompts(data.configs || []);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchPrompts();
  }, []);

  const handleSave = async () => {
    if (editingId) {
      // Update
      await fetch(`/api/prompt-configs/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      setEditingId(null);
    } else {
      // Create
      await fetch("/api/prompt-configs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
    }
    setForm({ name: "", description: "", systemPrompt: "", userPromptTemplate: "{{TEXT}}", isActive: false });
    await fetchPrompts();
  };

  const handleEdit = (prompt: any) => {
    setEditingId(prompt.id);
    setForm({
      name: prompt.name || "",
      description: prompt.description || "",
      systemPrompt: prompt.systemPrompt || "",
      userPromptTemplate: prompt.userPromptTemplate || "{{TEXT}}",
      isActive: prompt.isActive || false
    });
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Tem certeza que deseja excluir este prompt?")) return;
    await fetch(`/api/prompt-configs/${id}`, { method: "DELETE" });
    await fetchPrompts();
  };

  const handleCancel = () => {
    setEditingId(null);
    setForm({ name: "", description: "", systemPrompt: "", userPromptTemplate: "{{TEXT}}", isActive: false });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
            <CardTitle>{editingId ? "Editar Prompt" : "Novo Prompt"}</CardTitle>
        </CardHeader>
        <CardContent>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Nome</label>
                <Input
                  placeholder="Nome do prompt"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Descrição (opcional)</label>
                <Input
                  placeholder="Descrição"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">System Prompt</label>
                <Textarea
                  placeholder="System prompt..."
                  value={form.systemPrompt}
                  onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
                  rows={6}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">User Prompt Template</label>
                <Textarea
                  placeholder="Use {{TEXT}} para inserir o texto extraído"
                  value={form.userPromptTemplate}
                  onChange={(e) => setForm({ ...form, userPromptTemplate: e.target.value })}
                  rows={4}
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  id="isActive"
                />
                <label htmlFor="isActive" className="text-sm">Ativo (usado nas análises)</label>
              </div>
              <div className="flex gap-2">
                <Button onClick={handleSave}>
                  {editingId ? "Atualizar" : "Salvar"}
                </Button>
                {editingId && (
                  <Button variant="outline" onClick={handleCancel}>
                    Cancelar
                  </Button>
                )}
              </div>
            </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Prompts Cadastrados</CardTitle>
        </CardHeader>
        <CardContent>
            {prompts.length === 0 ? (
              <p className="text-gray-500">Nenhum prompt cadastrado</p>
            ) : (
              <div className="space-y-4">
                {prompts.map((p) => (
                  <div key={p.id} className="border rounded-lg p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex-1">
                        <h3 className="font-semibold text-lg">{p.name}</h3>
                        {p.description && (
                          <p className="text-sm text-gray-600 mt-1">{p.description}</p>
                        )}
                        {p.isActive && (
                          <span className="inline-block mt-2 px-2 py-1 text-xs bg-green-100 text-green-800 rounded">
                            Ativo
                          </span>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => handleEdit(p)}>
                          Editar
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleDelete(p.id)}>
                          Excluir
                        </Button>
                      </div>
                    </div>
                    <div className="mt-3 space-y-2">
                      <div>
                        <span className="text-sm font-medium">System Prompt:</span>
                        <div className="mt-1 p-2 bg-gray-50 rounded text-sm max-h-32 overflow-y-auto">
                          {p.systemPrompt}
                        </div>
                      </div>
                      <div>
                        <span className="text-sm font-medium">User Template:</span>
                        <div className="mt-1 p-2 bg-gray-50 rounded text-sm max-h-20 overflow-y-auto">
                          {p.userPromptTemplate}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
        </CardContent>
      </Card>
    </div>
  );
}

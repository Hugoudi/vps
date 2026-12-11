"use client";

import { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function ConfigCompaniesPage() {
  const [companies, setCompanies] = useState<any[]>([]);
  const [form, setForm] = useState({
    name: "",
    apelido: "",
    cnpj: "",
    endereco: "",
    numero: "",
    bairro: "",
    cidade: "",
    cep: "",
    logoData: "",
    logoPosicao: "topo-esquerda",
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadCompanies = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/companies");
      const data = await res.json();
      setCompanies(data.companies || []);
    } finally {
      setLoading(false);
    }
  };

  const formatCnpj = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 14);
    const parts = [
      digits.slice(0, 2),
      digits.slice(2, 5),
      digits.slice(5, 8),
      digits.slice(8, 12),
      digits.slice(12, 14),
    ].filter(Boolean);
    if (parts.length <= 1) return parts[0] || "";
    if (parts.length === 2) return `${parts[0]}.${parts[1]}`;
    if (parts.length === 3) return `${parts[0]}.${parts[1]}.${parts[2]}`;
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}/${parts[3]}`;
    return `${parts[0]}.${parts[1]}.${parts[2]}/${parts[3]}-${parts[4]}`;
  };

  const formatCep = (value: string) => {
    const digits = value.replace(/\D/g, "").slice(0, 8);
    if (digits.length <= 5) return digits;
    return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  };

  // Redimensiona a imagem para no máx. 500px no maior lado e retorna data URL.
  const handleLogoFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Envie um arquivo de imagem (PNG, JPG, SVG...)");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const MAX = 500;
        const scale = Math.min(1, MAX / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const isPng = file.type === "image/png" || file.type === "image/svg+xml";
        const dataUrl = isPng
          ? canvas.toDataURL("image/png")
          : canvas.toDataURL("image/jpeg", 0.85);
        setForm((f) => ({ ...f, logoData: dataUrl }));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    loadCompanies();
  }, []);

  const handleSave = async () => {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        apelido: form.apelido.trim() || null,
        cnpj: form.cnpj.trim() || null,
        endereco: form.endereco.trim() || null,
        numero: form.numero.trim() || null,
        bairro: form.bairro.trim() || null,
        cidade: form.cidade.trim() || null,
        cep: form.cep.trim() || null,
        logoData: form.logoData || null,
        logoPosicao: form.logoPosicao || "topo-esquerda",
      };

      if (editingId) {
        await fetch("/api/companies", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingId, ...payload }),
        });
      } else {
        await fetch("/api/companies", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }

      setForm({
        name: "",
        apelido: "",
        cnpj: "",
        endereco: "",
        numero: "",
        bairro: "",
        cidade: "",
        cep: "",
        logoData: "",
        logoPosicao: "topo-esquerda",
      });
      setEditingId(null);
      await loadCompanies();
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (company: any) => {
    setEditingId(company.id);
    setForm({
      name: company.name || "",
      apelido: company.apelido || "",
      cnpj: company.cnpj || "",
      endereco: company.endereco || "",
      numero: company.numero || "",
      bairro: company.bairro || "",
      cidade: company.cidade || "",
      cep: company.cep || "",
      logoData: company.logoData || "",
      logoPosicao: company.logoPosicao || "topo-esquerda",
    });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setForm({
      name: "",
      apelido: "",
      cnpj: "",
      endereco: "",
      numero: "",
      bairro: "",
      cidade: "",
      cep: "",
      logoData: "",
      logoPosicao: "topo-esquerda",
    });
  };

  const handleDelete = async (company: any) => {
    const label = company?.apelido ? `${company.apelido} (${company.name})` : company?.name;
    if (!confirm(`Deseja excluir a empresa ${label}?`)) return;

    setDeletingId(company.id);
    try {
      const res = await fetch("/api/companies", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: company.id }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(data?.error || "Erro ao excluir empresa");
        return;
      }

      if (editingId === company.id) {
        handleCancelEdit();
      }
      await loadCompanies();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Cadastro de Empresa</h1>
        <p className="text-sm text-slate-600">Gerencie empresas cadastradas no sistema.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{editingId ? "Editar Empresa" : "Nova Empresa"}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Input
            placeholder="Nome da empresa"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Input
            placeholder="Apelido (nome curto)"
            value={form.apelido}
            onChange={(e) => setForm({ ...form, apelido: e.target.value })}
          />
          <Input
            placeholder="CNPJ"
            value={form.cnpj}
            onChange={(e) => setForm({ ...form, cnpj: formatCnpj(e.target.value) })}
          />
          <Input
            placeholder="Endereço"
            value={form.endereco}
            onChange={(e) => setForm({ ...form, endereco: e.target.value })}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              placeholder="Número"
              value={form.numero}
              onChange={(e) => setForm({ ...form, numero: e.target.value })}
            />
            <Input
              placeholder="Bairro"
              value={form.bairro}
              onChange={(e) => setForm({ ...form, bairro: e.target.value })}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              placeholder="Cidade"
              value={form.cidade}
              onChange={(e) => setForm({ ...form, cidade: e.target.value })}
            />
            <Input
              placeholder="CEP"
              value={form.cep}
              onChange={(e) => setForm({ ...form, cep: formatCep(e.target.value) })}
            />
          </div>
          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            <p className="text-sm font-medium text-slate-700">Logotipo (usado na proposta impressa)</p>
            <div className="flex flex-wrap items-center gap-3">
              {form.logoData ? (
                <img
                  src={form.logoData}
                  alt="Logo"
                  className="h-12 max-w-[160px] object-contain rounded border border-slate-200 bg-white p-1"
                />
              ) : null}
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                {form.logoData ? "Trocar logo" : "Enviar logo"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleLogoFile(e.target.files?.[0])}
                />
              </label>
              {form.logoData ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setForm({ ...form, logoData: "" })}
                >
                  Remover
                </Button>
              ) : null}
            </div>
            {form.logoData ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Posição na proposta:</span>
                <select
                  value={form.logoPosicao}
                  onChange={(e) => setForm({ ...form, logoPosicao: e.target.value })}
                  className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm"
                >
                  <option value="topo-esquerda">Canto superior esquerdo</option>
                  <option value="topo-centro">Topo centralizado</option>
                  <option value="topo-direita">Canto superior direito</option>
                  <option value="marca-dagua">Marca d&apos;água (fundo)</option>
                  <option value="rodape">Rodapé</option>
                </select>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={handleSave} disabled={saving || !form.name.trim()}>
              {saving ? "Salvando..." : editingId ? "Atualizar" : "Salvar"}
            </Button>
            {editingId ? (
              <Button type="button" variant="outline" onClick={handleCancelEdit}>
                Cancelar
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Empresas Cadastradas</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-slate-600">Carregando...</p>
          ) : companies.length === 0 ? (
            <p className="text-sm text-slate-600">Nenhuma empresa cadastrada.</p>
          ) : (
            <ul className="space-y-3">
              {companies.map((c) => (
                <li key={c.id} className="text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold">
                        {c.apelido ? `${c.apelido} (${c.name})` : c.name}
                        {c.cnpj ? `: ${c.cnpj}` : ""}
                      </div>
                      <div className="text-slate-600">
                        {[c.endereco, c.numero, c.bairro].filter(Boolean).join(", ")}
                        {c.cidade || c.cep ? " - " : ""}
                        {[c.cidade, c.cep].filter(Boolean).join(" / ")}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => handleEdit(c)}>
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => handleDelete(c)}
                        disabled={deletingId === c.id}
                      >
                        {deletingId === c.id ? "Excluindo..." : "Excluir"}
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

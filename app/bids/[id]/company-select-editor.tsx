"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, Pencil, X } from "lucide-react";

type Company = {
  id: string;
  name: string;
};

type CompanySelectEditorProps = {
  licitacaoId: string;
  initialValue?: string | null;
};

export function CompanySelectEditor({ licitacaoId, initialValue }: CompanySelectEditorProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [value, setValue] = useState(initialValue || "");

  useEffect(() => {
    setValue(initialValue || "");
  }, [initialValue]);

  const loadCompanies = async () => {
    if (companies.length > 0) return;
    setLoadingCompanies(true);
    try {
      const res = await fetch("/api/companies");
      const data = await res.json();
      setCompanies(Array.isArray(data?.companies) ? data.companies : []);
    } catch (error) {
      console.error("Erro ao carregar empresas:", error);
    } finally {
      setLoadingCompanies(false);
    }
  };

  const handleStartEdit = async () => {
    await loadCompanies();
    setEditing(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/bids/${licitacaoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: value || null }),
      });
      if (res.ok) {
        setEditing(false);
      }
    } catch (error) {
      console.error("Erro ao atualizar empresa:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setValue(initialValue || "");
    setEditing(false);
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <select
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-7 min-w-56 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900"
          disabled={saving || loadingCompanies}
          autoFocus
        >
          <option value="">Sem empresa</option>
          {companies.map((company) => (
            <option key={company.id} value={company.name}>
              {company.name}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          variant="ghost"
          onClick={handleSave}
          disabled={saving || loadingCompanies}
          className="h-7 w-7 p-0"
        >
          <Check className="w-3 h-3 text-green-600" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={handleCancel}
          disabled={saving}
          className="h-7 w-7 p-0"
        >
          <X className="w-3 h-3 text-red-600" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <span className="text-sm font-semibold text-blue-700">{value || "—"}</span>
      <Button size="sm" variant="ghost" onClick={handleStartEdit} className="h-6 w-6 p-0" disabled={loadingCompanies}>
        <Pencil className="w-3 h-3" />
      </Button>
    </div>
  );
}

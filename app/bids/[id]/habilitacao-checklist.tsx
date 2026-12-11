"use client";

import { useState, useCallback, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { FileCheck, Loader2, AlertCircle, ShieldCheck, ShieldAlert, ShieldX } from "lucide-react";
import { parseDocumentosFromBloco, extractDocsFromText } from "@/lib/habilitacao-utils";
import { matchCertidoes, type CertidaoMin } from "@/lib/certidao-match";

interface ChecklistItem {
  id: string;
  text: string;
  checked: boolean;
  completedAt?: string;
}

interface Carteira extends CertidaoMin {
  id: string;
}

interface HabilitacaoChecklistProps {
  licitacaoId: string;
  initialChecklist?: ChecklistItem[] | null;
  documentosExtraidos?: string[];
}

export default function HabilitacaoChecklist({
  licitacaoId,
  initialChecklist,
  documentosExtraidos,
}: HabilitacaoChecklistProps) {
  const [items, setItems] = useState<ChecklistItem[]>(() => {
    if (initialChecklist && initialChecklist.length > 0) return initialChecklist;
    const docs = documentosExtraidos || [];
    return docs.map((d, i) => ({ id: `doc-${i}`, text: d, checked: false }));
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [carteira, setCarteira] = useState<Carteira[] | null>(null);

  // carteira de certidões do usuário — cruzamento edital ↔ certidões
  useEffect(() => {
    fetch("/api/certidoes")
      .then((r) => (r.ok ? r.json() : []))
      .then(setCarteira)
      .catch(() => setCarteira([]));
  }, []);

  const matchDe = (text: string): Carteira[] =>
    carteira ? matchCertidoes(text, carteira) : [];

  const checkedCount = items.filter((i) => i.checked).length;
  const progress = items.length > 0 ? Math.round((checkedCount / items.length) * 100) : 0;

  const saveChecklist = useCallback(
    async (newItems: ChecklistItem[]) => {
      setSaving(true);
      setSaveError(null);
      try {
        const res = await fetch(`/api/bids/${licitacaoId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checklistHabilitacao: newItems }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          const msg = data?.error || `Erro ${res.status}`;
          setSaveError(msg);
        }
      } catch (err) {
        console.error("Erro ao salvar checklist:", err);
        setSaveError("Falha na conexão");
      } finally {
        setSaving(false);
      }
    },
    [licitacaoId]
  );

  const toggle = useCallback(
    async (id: string) => {
      const newItems = items.map((item) =>
        item.id === id
          ? {
              ...item,
              checked: !item.checked,
              completedAt: !item.checked ? new Date().toISOString() : undefined,
            }
          : item
      );
      setItems(newItems);
      await saveChecklist(newItems);
    },
    [items, saveChecklist]
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <Card className="border-l-4 border-l-emerald-500">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileCheck className="w-4 h-4 text-emerald-600" />
            Checklist de Habilitação
          </CardTitle>
          <div className="flex items-center gap-2">
            {saveError && (
              <span className="flex items-center gap-1 text-xs text-amber-600" title={saveError}>
                <AlertCircle className="w-3 h-3" />
                Erro ao salvar
              </span>
            )}
            {saving && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
            <Badge variant={progress === 100 ? "default" : "outline"} className="text-xs">
              {checkedCount}/{items.length}
            </Badge>
          </div>
        </div>
        <div className="w-full bg-slate-200 rounded-full h-1.5 mt-2">
          <div
            className="bg-emerald-500 h-1.5 rounded-full transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
        <p className="text-xs text-slate-500 mt-1">
          {progress === 100
            ? "✓ Todos os documentos conferidos"
            : `${items.length - checkedCount} documento(s) pendente(s)`}
        </p>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
          {items.map((item) => (
            <label
              key={item.id}
              className={`flex items-start gap-2 p-2 rounded-lg cursor-pointer transition-colors ${
                item.checked ? "bg-emerald-50/50" : "hover:bg-slate-50"
              }`}
            >
              <Checkbox
                checked={item.checked}
                onCheckedChange={() => toggle(item.id)}
                className="mt-0.5 shrink-0"
              />
              <span
                className={`text-sm leading-snug ${
                  item.checked
                    ? "text-slate-400 line-through"
                    : "text-slate-700"
                }`}
              >
                {item.text}
                {(() => {
                  const exige = /certid/i.test(item.text);
                  if (!exige || carteira === null) return null;
                  const encontradas = matchDe(item.text);
                  if (!encontradas.length) {
                    return (
                      <span className="mt-1 flex items-center gap-1 text-xs text-red-600">
                        <ShieldX className="w-3 h-3" /> Não cadastrada na carteira
                      </span>
                    );
                  }
                  return (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {encontradas.map((c) =>
                        c.status === "VENCIDA" ? (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-1 rounded bg-red-50 border border-red-200 px-1.5 py-0.5 text-xs text-red-700"
                            title={`${c.tipo} — vencida`}
                          >
                            <ShieldX className="w-3 h-3" /> {c.tipo} · vencida
                          </span>
                        ) : c.status === "VENCENDO" ? (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-xs text-amber-700"
                            title={`${c.tipo} — vence em ${c.diasRestantes}d`}
                          >
                            <ShieldAlert className="w-3 h-3" /> {c.tipo} · {c.diasRestantes}d
                          </span>
                        ) : (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-xs text-emerald-700"
                            title={`${c.tipo} — válida por ${c.diasRestantes}d`}
                          >
                            <ShieldCheck className="w-3 h-3" /> {c.tipo} · ok
                          </span>
                        )
                      )}
                    </span>
                  );
                })()}
              </span>
            </label>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

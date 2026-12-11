"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, X, Pencil } from "lucide-react";

interface EditalEditorProps {
  licitacaoId: string;
  initialValue?: string | null;
  variant?: "badge" | "text";
  className?: string;
  textClassName?: string;
}

export function EditalEditor({
  licitacaoId,
  initialValue,
  variant = "text",
  className,
  textClassName,
}: EditalEditorProps) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(initialValue || "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/bids/${licitacaoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numeroEdital: value.trim() || null }),
      });

      if (res.ok) {
        setEditing(false);
      }
    } catch (error) {
      console.error("Erro ao atualizar edital:", error);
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
      <div className={`flex items-center gap-1 ${className || ""}`.trim()}>
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-7 text-[11px] w-28"
          autoFocus
        />
        <Button
          size="sm"
          variant="ghost"
          onClick={handleSave}
          disabled={saving}
          className="h-7 w-7 p-0"
        >
          <Check className="w-3 h-3 text-green-600" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={handleCancel}
          className="h-7 w-7 p-0"
        >
          <X className="w-3 h-3 text-red-600" />
        </Button>
      </div>
    );
  }

  const content = (
    <div className={`flex items-center gap-1 ${className || ""}`.trim()}>
      <span className={textClassName}>{value || "—"}</span>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setEditing(true)}
        className="h-6 w-6 p-0"
      >
        <Pencil className="w-3 h-3" />
      </Button>
    </div>
  );

  if (variant === "badge") {
    return (
      <div className="rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-700">
        {content}
      </div>
    );
  }

  return content;
}

"use client";

import { useEffect, useState } from "react";
import type { Report } from "@/lib/bi/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type ReportSaveDialogProps = {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  selectedReport: Report | null;
  onSave: (payload: { name: string; description: string; isPinned: boolean }) => void;
  isSaving: boolean;
};

export function ReportSaveDialog({
  open,
  onOpenChange,
  selectedReport,
  onSave,
  isSaving,
}: ReportSaveDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(selectedReport?.name || "");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDescription(selectedReport?.description || "");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsPinned(Boolean(selectedReport?.isPinned));
  }, [selectedReport, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Salvar relatorio</DialogTitle>
          <DialogDescription>Defina nome e descricao para o relatorio.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs text-[var(--app-text-muted)]">Nome</label>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--app-text-muted)]">Descricao</label>
            <Textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} />
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--app-text-muted)]">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(event) => setIsPinned(event.target.checked)}
              className="h-4 w-4"
            />
            Mostrar na tela principal
          </label>
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => onSave({ name, description, isPinned })} disabled={!name || isSaving}>
            {isSaving ? "Salvando..." : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

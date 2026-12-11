"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from "./dialog";
import { Button } from "./button";
import { useState } from "react";

export function SuccessDialog({ message = "Operação realizada com sucesso" }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="success" onClick={() => setOpen(true)}>
          Mostrar aviso
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xs w-full flex flex-col items-center justify-center py-8">
        <DialogHeader>
          <DialogTitle className="text-green-600 text-center">{message}</DialogTitle>
        </DialogHeader>
        <DialogClose asChild>
          <Button variant="outline" className="mt-6 w-24 mx-auto" onClick={() => setOpen(false)}>
            OK
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

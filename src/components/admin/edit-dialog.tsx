"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const EditDialogContext = createContext<(() => void) | null>(null);

/** Closes the surrounding EditDialog; null outside one, so a form can call it after a clean save wherever it is used. */
export const useCloseEditDialog = () => useContext(EditDialogContext);

/**
 * A page section's "Düzenle" button and the Dialog its form opens in (#1806): pages show data, forms live in a modal.
 * Stock Dialog + Button; the form is passed as children from the server page and closes the dialog through
 * useCloseEditDialog() after a save that needs no further reading (an error or a warning keeps it open).
 */
export function EditDialog({ title, description, label = "Düzenle", children }: {
  title: string; description?: ReactNode; label?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button variant="outline"/>}><Pencil data-icon="inline-start" aria-hidden="true"/>{label}</DialogTrigger>
    <DialogContent className="max-h-5/6 overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <EditDialogContext value={() => setOpen(false)}>{children}</EditDialogContext>
    </DialogContent>
  </Dialog>;
}

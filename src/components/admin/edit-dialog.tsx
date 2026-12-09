"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Pencil, Plus, Upload } from "lucide-react";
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
export function EditDialog({ title, description, label = "Düzenle", create = false, upload = false, closeOnSubmit = false, defaultOpen = false, size = "lg", children }: {
  title: string; description?: ReactNode; label?: string;
  /** A "Yeni …" trigger: filled primary with a plus instead of the outline pencil. */
  create?: boolean;
  /** An upload trigger: outline with an upload icon. */
  upload?: boolean;
  /** For a plain server-action form whose redirect reports the result on the page: close as it submits. */
  closeOnSubmit?: boolean;
  /** Open on arrival, e.g. after a redirect that brings the rejected input back for correction. */
  defaultOpen?: boolean;
  size?: "md" | "lg";
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button variant={create ? "default" : "outline"}/>}>
      {create ? <Plus data-icon="inline-start" aria-hidden="true"/> : upload ? <Upload data-icon="inline-start" aria-hidden="true"/> : <Pencil data-icon="inline-start" aria-hidden="true"/>}{label}
    </DialogTrigger>
    <DialogContent className={size === "md" ? "max-h-5/6 overflow-y-auto sm:max-w-md" : "max-h-5/6 overflow-y-auto sm:max-w-3xl"}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <EditDialogContext value={() => setOpen(false)}>
        {/* The submit event bubbles here after the form has started its action; closing on the next tick leaves it running. */}
        <div className="contents" onSubmit={closeOnSubmit ? () => setTimeout(() => setOpen(false)) : undefined}>{children}</div>
      </EditDialogContext>
    </DialogContent>
  </Dialog>;
}

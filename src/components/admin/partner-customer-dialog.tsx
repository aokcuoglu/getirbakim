"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Pencil, Save } from "lucide-react";
import { savePartnerCustomer, type PartnerCustomerResult } from "@/modules/admin/partner-actions";
import { percentText } from "@/modules/admin/partner-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";

export type EditableCustomer = { partner: string; ref: string; label: string; discountBps: number | null; partnerDiscountBps: number };

/** The list's own params (partner, filters, sort, page), carried back so the redirect keeps the admin's place. */
type ListParams = Record<string, string | undefined>;

/**
 * "Düzenle" (#1535): a partner customer's panel name and own B2B rate. An empty rate means the customer follows the
 * partner's rate; 0 means no discount for this customer.
 */
export function PartnerCustomerDialog({ customer, list }: { customer: EditableCustomer; list: ListParams }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button variant="outline" size="sm" aria-label={`Düzenle: ${customer.ref}`}/>}>
      <Pencil data-icon="inline-start" aria-hidden="true"/>Düzenle
    </DialogTrigger>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{customer.partner} · {customer.ref}</DialogTitle>
        <DialogDescription>Müşterinin panelde görünen adını ve kendi B2B indirimini düzenleyin.</DialogDescription>
      </DialogHeader>
      {/* Remounted on each open: fields start from the saved values and the last result is not shown again. */}
      {open && <CustomerForm customer={customer} list={list} onSaved={() => setOpen(false)}/>}
    </DialogContent>
  </Dialog>;
}

function CustomerForm({ customer, list, onSaved }: { customer: EditableCustomer; list: ListParams; onSaved: () => void }) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  // Controlled: React 19 resets an action form after submit, so an error result would otherwise clear what was typed.
  const [values, setValues] = useState({ label: customer.label, discount: customer.discountBps == null ? "" : percentText(customer.discountBps) });
  const set = (field: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value;
    setValues(previous => ({ ...previous, [field]: value }));
  };
  const [result, submit, pending] = useActionState(async (previous: PartnerCustomerResult, form: FormData) => {
    const next = await savePartnerCustomer(previous, form);
    if (next.status === "success") { onSaved(); if (next.next) router.replace(next.next, { scroll: false }); }
    return next;
  }, { status: "idle" });
  const errors = result.errors ?? {};
  // noValidate: the browser no longer focuses the first invalid field, so do it once the server errors are shown.
  useEffect(() => { if (!pending && result.errors) formRef.current?.querySelector<HTMLElement>("[aria-invalid=\"true\"]")?.focus(); }, [pending, result]);
  const describe = (field: keyof typeof errors) => [`${id}-${field}-hint`, errors[field] && `${id}-${field}-error`].filter(Boolean).join(" ");

  return <form ref={formRef} action={submit} noValidate className="flex min-w-0 flex-col gap-4">
    <input type="hidden" name="partner" value={customer.partner}/>
    <input type="hidden" name="ref" value={customer.ref}/>
    <input type="hidden" name="expected" value={customer.discountBps ?? ""}/>
    {Object.entries(list).map(([key, value]) => key !== "partner" && value && <input key={key} type="hidden" name={key} value={value}/>)}
    <fieldset disabled={pending} className="min-w-0"><FieldGroup>
      <Field data-invalid={Boolean(errors.label)}>
        <FieldLabel htmlFor={`${id}-label`}>Ad (isteğe bağlı)</FieldLabel>
        <Input id={`${id}-label`} name="label" maxLength={120} autoComplete="off" value={values.label} onChange={set("label")}
          aria-invalid={Boolean(errors.label)} aria-describedby={describe("label")}/>
        <FieldDescription id={`${id}-label-hint`}>Yalnız bu panelde görünür; en fazla 120 karakter.</FieldDescription>
        {errors.label && <FieldError id={`${id}-label-error`}>{errors.label[0]}</FieldError>}
      </Field>
      <Field data-invalid={Boolean(errors.discount)}>
        <FieldLabel htmlFor={`${id}-discount`}>B2B indirim</FieldLabel>
        <InputGroup>
          <InputGroupInput id={`${id}-discount`} name="discount" inputMode="decimal" autoComplete="off" className="text-right tabular-nums" value={values.discount}
            placeholder={percentText(customer.partnerDiscountBps)} onChange={set("discount")} aria-invalid={Boolean(errors.discount)} aria-describedby={describe("discount")}/>
          <InputGroupAddon align="inline-end"><InputGroupText>%</InputGroupText></InputGroupAddon>
        </InputGroup>
        <FieldDescription id={`${id}-discount-hint`}>%0–%90. Boş bırakılırsa partnerin oranı (%{percentText(customer.partnerDiscountBps)}) geçerli olur; %0 girilirse bu müşteriye indirim uygulanmaz.</FieldDescription>
        {errors.discount && <FieldError id={`${id}-discount-error`}>{errors.discount[0]}</FieldError>}
      </Field>
    </FieldGroup></fieldset>
    {result.message && <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true"/><AlertDescription>{result.message}</AlertDescription></Alert>}
    <DialogFooter>
      <Button type="submit" disabled={pending}>
        {pending ? <Spinner data-icon="inline-start" aria-hidden="true"/> : <Save data-icon="inline-start" aria-hidden="true"/>}
        {pending ? "Kaydediliyor…" : "Kaydet"}
      </Button>
    </DialogFooter>
  </form>;
}

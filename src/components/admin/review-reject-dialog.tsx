import { rejectReviewAction } from "@/modules/admin/review-actions";
import { SubmitButton } from "@/components/admin/submit-button";
import { PendingDialogCancel } from "@/components/admin/pending-dialog-cancel";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/** Rejecting a review needs a reason (kept in the history); the buyer may edit a rejected review and resubmit it. `back` returns to the same list view. */
export function ReviewRejectDialog({ reviewId, version, product, back }: { reviewId: string; version: string; product: string; back: Record<string, string | undefined> }) {
  return <AlertDialog>
    <AlertDialogTrigger render={<Button variant="outline" aria-label={`Değerlendirmeyi reddet: ${product}`}/>}>Reddet</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Değerlendirme reddedilsin mi?</AlertDialogTitle>
        <AlertDialogDescription>Değerlendirme mağazada yayınlanmaz. Müşteriye ret nedeni e-postayla bildirilir; müşteri nedeni sipariş sayfasında da görür ve değerlendirmeyi düzenleyip yeniden gönderebilir.</AlertDialogDescription>
      </AlertDialogHeader>
      <form action={rejectReviewAction} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={reviewId}/>
        <input type="hidden" name="version" value={version}/>
        {Object.entries(back).map(([key, value]) => value ? <input key={key} type="hidden" name={key} value={value}/> : null)}
        <Field>
          <FieldLabel htmlFor={`reject-reason-${reviewId}`}>Ret nedeni</FieldLabel>
          <Textarea id={`reject-reason-${reviewId}`} name="reason" required maxLength={500} rows={3}/>
          <FieldDescription>En fazla 500 karakter; müşteriye e-postayla ve sipariş sayfasında gösterilir.</FieldDescription>
        </Field>
        <AlertDialogFooter>
          <PendingDialogCancel>Vazgeç</PendingDialogCancel>
          <SubmitButton variant="destructive">Reddet</SubmitButton>
        </AlertDialogFooter>
      </form>
    </AlertDialogContent>
  </AlertDialog>;
}

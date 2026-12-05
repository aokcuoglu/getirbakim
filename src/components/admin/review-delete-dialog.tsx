import { deleteReviewAction } from "@/modules/admin/review-actions";
import { SubmitButton } from "@/components/admin/submit-button";
import { PendingDialogCancel } from "@/components/admin/pending-dialog-cancel";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/** Permanent deletion on the customer's request (#1719). `back` returns to the same list view. */
export function ReviewDeleteDialog({ reviewId, product, back }: { reviewId: string; product: string; back: Record<string, string | undefined> }) {
  return <AlertDialog>
    <AlertDialogTrigger render={<Button variant="outline" aria-label={`Değerlendirmeyi sil: ${product}`}/>}><Trash2 data-icon="inline-start" aria-hidden="true"/>Sil</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Değerlendirme kalıcı olarak silinsin mi?</AlertDialogTitle>
        <AlertDialogDescription>Değerlendirme ve inceleme geçmişi kalıcı olarak silinir; geri alınamaz. Yalnızca müşterinin silme talebi üzerine kullan. Olumsuz bir değerlendirmeyi kaldırmak için kullanılmaz; kurallara aykırı içerik için “Reddet” seçeneğini kullan.</AlertDialogDescription>
      </AlertDialogHeader>
      <form action={deleteReviewAction} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={reviewId}/>
        {Object.entries(back).map(([key, value]) => value ? <input key={key} type="hidden" name={key} value={value}/> : null)}
        <AlertDialogFooter>
          <PendingDialogCancel>Vazgeç</PendingDialogCancel>
          <SubmitButton variant="destructive">Kalıcı olarak sil</SubmitButton>
        </AlertDialogFooter>
      </form>
    </AlertDialogContent>
  </AlertDialog>;
}

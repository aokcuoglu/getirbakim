import { ShieldCheck } from "lucide-react";
import { setPartnerCustomerRequired } from "@/modules/admin/partner-actions";
import { SubmitButton } from "@/components/admin/submit-button";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/** Making X-Partner-Customer-Id mandatory (#1537) refuses a partner's headerless requests at once, so it is confirmed first. */
export function PartnerCustomerRequiredDialog({ partner }: { partner: string }) {
  return <AlertDialog>
    <AlertDialogTrigger render={<Button variant="outline" aria-label={`${partner}: Başlığı zorunlu yap`}/>}>
      <ShieldCheck data-icon="inline-start" aria-hidden="true"/>Başlığı zorunlu yap
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{partner} için X-Partner-Customer-Id zorunlu olsun mu?</AlertDialogTitle>
        <AlertDialogDescription>Başlığı göndermeyen ürün, teklif ve sipariş istekleri 400 VALIDATION_ERROR ile reddedilir. Partnerin her çağrıda başlığı gönderdiğinden emin olun. İstediğiniz zaman kapatabilirsiniz.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Vazgeç</AlertDialogCancel>
        <form action={setPartnerCustomerRequired}>
          <input type="hidden" name="partner" value={partner}/>
          <input type="hidden" name="required" value="1"/>
          <SubmitButton icon={<ShieldCheck data-icon="inline-start" aria-hidden="true"/>}>Zorunlu yap</SubmitButton>
        </form>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

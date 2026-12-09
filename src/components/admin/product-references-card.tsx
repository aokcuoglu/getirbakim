import { db } from "@/lib/db";
import { requireAdmin } from "@/modules/auth/session";
import { loadProductReferences } from "@/modules/admin/product-reference-store";
import { PageHelp } from "./page-help";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProductReferencesManager } from "./product-references-manager";

/** The product's OEM numbers, cross-reference codes and barcodes (#582): added by hand or hidden from the automatic ones. */
export async function ProductReferencesCard({ productId }: { productId: string }) {
  await requireAdmin();
  const references = await loadProductReferences(db, productId);
  return <Card id="referanslar">
    <CardHeader><CardTitle><h2>Referans numaraları</h2></CardTitle>
      <CardDescription>OEM, muadil ve barkod numaraları.</CardDescription>
      <CardAction><PageHelp>
        <p>Elle eklenen numaralar ürün sayfasında görünür ve kod aramasında ürünü bulur.</p>
        <p>Yanlış otomatik numarayı “Gizle” ile mağazadan ve aramadan çıkarın; tedarikçi OEM alanı ürün genelinde tek seferde gizlenir. Tedarikçi güncellemeleri bu kararları değiştirmez.</p>
        <p>Gizlenen tedarikçi OEM&apos;i muadil eşleştirmede de kullanılmaz; bu OEM&apos;den doğan muadil bağlantıları kaldırılır, elle eklenenler korunur.</p>
      </PageHelp></CardAction></CardHeader>
    <CardContent><ProductReferencesManager productId={productId} references={references}/></CardContent>
  </Card>;
}

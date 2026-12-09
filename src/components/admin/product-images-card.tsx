import { db } from "@/lib/db";
import { requireAdmin } from "@/modules/auth/session";
import { loadProductImages } from "@/modules/admin/product-image-store";
import { supplierNames } from "@/modules/admin/products";
import { PageHelp } from "./page-help";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProductImagesManager } from "./product-images-manager";

/** The product's store gallery (#581): uploads, their order and the automatic enrichment image. */
export async function ProductImagesCard({ productId }: { productId: string }) {
  await requireAdmin();
  const { images, hideAutomatic, automatic } = await loadProductImages(db, productId);
  return <Card id="gorseller">
    <CardHeader><CardTitle><h2>Görseller</h2></CardTitle>
      <CardDescription>İlk görsel ana görseldir.</CardDescription>
      <CardAction><PageHelp>
        <p>Yüklenen görseller mağazada otomatik (zenginleştirme) görselin önünde gösterilir; tedarikçi güncellemeleri ve yenilemeler onları değiştirmez.</p>
        <p>İlk görsel ürün kartlarında, sepette ve bayi API&apos;sinde görünür. Otomatik görseli ana görsel yapmak için “Yüklemeye çevir”i kullanın.</p>
        <p>Güncel listede bulunmayan tedarikçi kaydının görseli mağazada gösterilmez, yalnız burada önizlenir.</p>
      </PageHelp></CardAction></CardHeader>
    <CardContent>
      <ProductImagesManager productId={productId} images={images} hideAutomatic={hideAutomatic}
        automatic={automatic.map(image => ({ ...image, supplier: supplierNames[image.supplier] ?? image.supplier }))}/>
    </CardContent>
  </Card>;
}

"use server";
import { revalidatePath } from "next/cache";
import { viewableOrder } from "@/modules/store/order-read";
import { reviewInput, type ReviewState } from "@/modules/store/review-rules";
import { saveReview } from "@/modules/store/reviews";

// The only storefront order action that accepts a signed e-mail link (access "link"): payment and cancel actions stay
// owner/admin only in ../actions.ts (scripts/test-order-email.ts and test-product-reviews.ts guard both).

const reviewMessages = {
  saved: "Değerlendirmen alındı. İncelendikten sonra ürün sayfasında yayınlanır.",
  ineligible: "Bu ürünü yalnızca teslim edilen siparişinden değerlendirebilirsin.",
  locked: "Bu değerlendirme yayınlandı; artık değiştirilemez.",
  denied: "Bu siparişi değerlendirme yetkin yok.",
  invalid: "Puanı seç; başlık en fazla 80, yorum en fazla 2000 karakter olabilir.",
  failed: "Değerlendirmen kaydedilemedi. Biraz sonra yeniden dene.",
} as const;

/**
 * A verified-purchase review of one order line (#1716). Only the order's own browser/account, or the browser that opened
 * the order through its signed e-mail link, may review; an admin viewing someone else's order may not. Eligibility
 * (delivered, not a partner order) is decided in saveReview, in the same statement that writes.
 */
export async function submitReview(_previous: ReviewState, form: FormData): Promise<ReviewState> {
  const input = reviewInput.safeParse(Object.fromEntries(form));
  if (!input.success) return { status: "error", message: reviewMessages.invalid };
  const { orderId } = input.data;
  try {
    const result = await viewableOrder(orderId);
    if (!result || result.order.id !== orderId || (result.access !== "owner" && result.access !== "link")) return { status: "error", message: reviewMessages.denied };
    const outcome = await saveReview(input.data);
    if (outcome !== "saved") return { status: "error", message: reviewMessages[outcome] };
  } catch (error) {
    console.error("Review submission failed", { orderId, error: error instanceof Error ? error.message : error });
    return { status: "error", message: reviewMessages.failed };
  }
  revalidatePath(`/siparis/${orderId}`, "layout");
  revalidatePath("/yonetim", "layout");
  return { status: "success", message: reviewMessages.saved };
}

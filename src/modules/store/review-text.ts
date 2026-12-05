// Kept apart from review-rules.ts so the storefront review form does not pull zod into the client bundle (#968).
export type ReviewState = { status: "idle" | "success" | "error"; message: string };

/** Shown next to every review form: what happens to the text and the name. */
export const reviewNoticeText = "Değerlendirmen incelendikten sonra, olumlu ya da olumsuz olmasına bakılmaksızın ürün sayfasında adın maskelenerek yayınlanır. Kişisel veri, reklam, hakaret veya ürünle ve alışverişle ilgisi olmayan içerik barındıran değerlendirmeler yayınlanmaz. Yayınlanan değerlendirme değiştirilemez; silinmesini iletişim kanallarımızdan isteyebilirsin.";

export type ReviewStatus = "pending" | "approved" | "rejected";
export const reviewStatusLabel: Record<ReviewStatus, string> = { pending: "Onay bekliyor", approved: "Yayında", rejected: "Yayınlanmadı" };

// The product page's approved reviews (#1717): constants, paging and text helpers shared by the query, the page and the
// markup. Pure: no database, no schema library.
export const productReviewPageSize = 5;
export const reviewsAnchor = "degerlendirmeler";
export const reviewsParam = "yorumlar";
const maxReviewPage = 10000;

export type ProductReview = { id: string; rating: number; title: string; body: string; display_name: string; created_at: Date };
export type ProductReviews = { total: number; average: number; page: number; pages: number; rows: ProductReview[] };

/** The page number of `?yorumlar=`: an integer from 1 to 10000, otherwise 1. */
export function reviewPageFrom(value: string | string[] | undefined): number {
  const text = Array.isArray(value) ? value[0] : value;
  if (!text || !/^\d{1,9}$/.test(text)) return 1;
  return Math.min(Math.max(Number(text), 1), maxReviewPage);
}

/** One decimal with a Turkish comma ("4,6"). */
export function ratingText(average: number): string {
  return average.toFixed(1).replace(".", ",");
}

/** The address of a review page; the bare path (page 1) stays the canonical one. */
export function reviewsHref(path: string, page: number): string {
  return `${path}${page > 1 ? `?${reviewsParam}=${page}` : ""}#${reviewsAnchor}`;
}

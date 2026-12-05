import { z } from "zod";

// Verified-purchase review rules (#1716), pure: no database, no Next. The SQL fragment and the TypeScript predicate
// state the same eligibility so the order page and the insert cannot disagree.

export { reviewStatusLabel, reviewNoticeText, type ReviewState, type ReviewStatus } from "./review-text";

export const reviewInput = z.object({
  orderId: z.uuid(),
  productId: z.uuid(),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().max(80).default(""),
  body: z.string().trim().max(2000).default(""),
  /** A checkbox: present ("on") when ticked. */
  showFirstName: z.string().optional().transform(value => value === "on"),
});
export type ReviewInput = z.infer<typeof reviewInput>;

const tidy = (token: string) => token.replace(/^[^\p{L}\p{N}]+/u, "");
const initial = (token: string) => Array.from(tidy(token))[0]?.toLocaleUpperCase("tr-TR") ?? "";
// Only a plain word (letters, hyphen, apostrophe) is ever shown in full: "Ahmet.Yılmaz" or "Yılmaz,Ahmet" may hold a surname.
const plainWord = (token: string) => /^[\p{L}'’-]+$/u.test(tidy(token));
const capitalise = (token: string) => {
  const [head = "", ...rest] = Array.from(tidy(token).slice(0, 30));
  return head.toLocaleUpperCase("tr-TR") + rest.join("").toLocaleLowerCase("tr-TR");
};
// A word that looks like contact data (an e-mail, a phone number) is never shown, not even as an initial.
const contactLike = (token: string) => /[@\d]/.test(token);

/**
 * The public reviewer name from the order's customer name: only the first and last whitespace-separated word are used.
 * Default `A*** Y***`; with `showFirstName` `Ahmet Y***`. The surname is never shown in full, and no e-mail or phone is read.
 */
export function maskReviewerName(customerName: string, showFirstName: boolean): string {
  const tokens = customerName.split(/\s+/).filter(token => initial(token) !== "");
  // A name field holding contact data is not a name: nothing of it is used.
  if (!tokens.length || tokens.some(contactLike)) return "Müşteri";
  const first = tokens[0], last = tokens.length > 1 ? tokens[tokens.length - 1] : null;
  const firstText = showFirstName && plainWord(first) ? capitalise(first) : `${initial(first)}***`;
  return last ? `${firstText} ${initial(last)}***` : firstText;
}

/** An order whose lines may be reviewed: delivered, not a partner order, and not refunded (or awaiting a refund). */
export function reviewableOrder(order: { status: string; payment_status: string; owner_kind: string }) {
  return order.status === "delivered" && order.owner_kind !== "partner" && !["refunded", "refund_required"].includes(order.payment_status);
}
/** The same rule as reviewableOrder for a query that aliases commerce_orders as `o`. */
export const reviewableOrderSql = "o.status='delivered' AND o.owner_kind<>'partner' AND o.payment_status NOT IN ('refunded','refund_required')";

import type { StatusTone } from "@/modules/suppliers/run-status";

// Order email state shared by delivery (order-email.ts) and /yonetim/siparisler (#1035); no database access here.

export const orderEmailKinds = ["confirmation", "shipped", "cancelled", "refunded", "review_rejected"] as const;
export type OrderEmailKind = (typeof orderEmailKinds)[number];
export type OrderEmailStatus = "pending" | "sent" | "skipped" | "failed";
/** A claim older than this is not in flight any more (a send takes seconds; the SMTP timeouts are 10–15 s). */
export const ORDER_EMAIL_LEASE_MINUTES = 10;

/** One commerce_order_emails row as the admin order list reads it; `in_flight` = claimed within the lease. */
export type AdminOrderEmail = {
  kind: OrderEmailKind; status: OrderEmailStatus; attempts: number; last_error: string | null; sent_at: string | null;
  created_at: string; claimed_at: string | null; requeued_at: string | null; in_flight: boolean;
};

export const orderEmailKindLabel: Record<OrderEmailKind, string> = {
  confirmation: "Sipariş onay e-postası", shipped: "Kargoya verildi e-postası", cancelled: "Sipariş iptal e-postası", refunded: "Ödeme iadesi e-postası",
  review_rejected: "Değerlendirme ret e-postası",
};
export const orderEmailStatusLook: Record<OrderEmailStatus, { tone: StatusTone; label: string }> = {
  sent: { tone: "success", label: "Gönderildi" },
  pending: { tone: "info", label: "Sırada" },
  skipped: { tone: "warning", label: "Gönderilmedi" },
  failed: { tone: "error", label: "Gönderilemedi" },
};

/** last_error in the admin's words; a provider's own message is shown as it came, after "Son hata:". */
export function orderEmailErrorLabel(lastError: string): string {
  if (lastError === "stale") return "Bir gün içinde gönderilemedi";
  if (lastError === "order no longer pending") return "Sipariş durumu değişti; bu e-posta artık gönderilmez";
  if (lastError === "no rejected review") return "Bildirilecek reddedilmiş değerlendirme kalmadı (müşteri düzenledi, onaylandı ya da silindi)";
  if (/^(MAIL_|SMTP_|unknown MAIL_TRANSPORT)/.test(lastError)) return "E-posta gönderimi ayarlı değil";
  const stale = /^stale after (\d+) attempts: ([\s\S]*)$/.exec(lastError);
  if (stale) return `${stale[1]} denemeden sonra bırakıldı: ${stale[2]}`;
  return `Son hata: ${lastError}`;
}

type OrderState = { status: string; payment_status: string };
/** Whether the order still wants this email; delivery checks it before every send. */
export const orderEmailDue: Record<OrderEmailKind, (order: OrderState) => boolean> = {
  // Only an order still waiting for confirmation after a settled payment is confirmed; a cancel or refund in between skips it.
  confirmation: order => order.status === "pending" && order.payment_status === "paid",
  // Status emails (#1036) follow the order's current state: a shipped email for an order since delivered is not sent late.
  shipped: order => order.status === "shipped",
  cancelled: order => order.status === "cancelled",
  refunded: order => order.payment_status === "refunded",
  // Reviews (#1721) exist only on delivered orders; which rejections are still untold is checked at send time.
  review_rejected: order => order.status === "delivered",
};

/** Why the admin cannot resend an email whose order no longer wants it (orderEmailDue false). */
export const orderEmailNotDueLabel: Record<OrderEmailKind, string> = {
  confirmation: "Sipariş artık teyit beklemiyor; bu e-posta yeniden gönderilmez.",
  shipped: "Sipariş artık kargoda değil; bu e-posta yeniden gönderilmez.",
  cancelled: "Sipariş iptal durumunda değil; bu e-posta yeniden gönderilmez.",
  refunded: "Siparişin iadesi tamamlanmış durumda değil; bu e-posta yeniden gönderilmez.",
  review_rejected: "Sipariş teslim edilmiş durumda değil; bu e-posta yeniden gönderilmez.",
};

/** An admin may put the email back in the queue unless a send is under way or the order no longer wants it. */
export function canResendOrderEmail(email: { kind: OrderEmailKind; in_flight: boolean }, order: OrderState) {
  return !email.in_flight && orderEmailDue[email.kind](order);
}

'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/modules/auth/session';
import { deliverOrderEmailsSafely } from '@/modules/store/order-email';
import { deleteReview, moderateReview } from './reviews';

const page = '/yonetim/degerlendirmeler';
// The list the admin came from: the filter, header sort and page travel with the form.
const back = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'all']).catch('pending'),
  sort: z.enum(['created', 'rating']).optional().catch(undefined),
  dir: z.enum(['asc', 'desc']).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100000).optional().catch(undefined),
});
const listUrl = (input: z.infer<typeof back>, outcome: string) => {
  const query = new URLSearchParams({ status: input.status });
  if (input.sort) query.set('sort', input.sort);
  if (input.dir) query.set('dir', input.dir);
  if (input.page) query.set('page', String(input.page));
  return `${page}?${query}&${outcome}`;
};

async function decide(form: FormData, decision: 'approved' | 'rejected') {
  const admin = await requireAdmin();
  const raw = Object.fromEntries(form);
  const origin = back.parse(raw);
  const input = z.object({
    id: z.uuid(),
    version: z.string().min(1).max(64),
    reason: decision === 'rejected' ? z.string().trim().min(1).max(500) : z.undefined(),
  }).safeParse({ id: raw.id, version: raw.version, reason: decision === 'rejected' ? raw.reason : undefined });
  if (!input.success) redirect(listUrl(origin, 'error=1'));
  const changed = await moderateReview(input.data.id, decision, input.data.reason ?? null, admin.id, input.data.version);
  // The buyer's rejection email (#1721), queued with the decision, goes out after the response.
  if (changed && decision === 'rejected') after(() => deliverOrderEmailsSafely({ orderId: changed.orderId }));
  revalidatePath('/yonetim', 'layout');
  // The product pages print the approved reviews (#1717): an approval or a withdrawal changes them.
  if (changed) revalidatePath('/(store)/urun/[id]', 'page');
  redirect(listUrl(origin, changed ? `saved=${decision}` : 'error=1'));
}

export async function approveReviewAction(form: FormData) { await decide(form, 'approved'); }
export async function rejectReviewAction(form: FormData) { await decide(form, 'rejected'); }

/** Permanent deletion on the customer's request (#1719): the review and its history go; only ids are logged, no personal data. */
export async function deleteReviewAction(form: FormData) {
  const admin = await requireAdmin();
  const raw = Object.fromEntries(form);
  const origin = back.parse(raw);
  const input = z.object({ id: z.uuid() }).safeParse({ id: raw.id });
  if (!input.success) redirect(listUrl(origin, 'error=delete'));
  const deleted = await deleteReview(input.data.id);
  if (deleted) {
    console.info('Review deleted', { reviewId: input.data.id, status: deleted.status, adminId: admin.id });
    revalidatePath('/yonetim', 'layout');
    revalidatePath(`/siparis/${deleted.orderId}`, 'layout');
    revalidatePath('/(store)/urun/[id]', 'page');
  }
  redirect(listUrl(origin, deleted ? 'saved=deleted' : 'error=delete'));
}

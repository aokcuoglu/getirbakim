import type { NextRequest } from "next/server";
import { partnerCustomer, partnerError, partnerFailure, partnerGuard, partnerNoStore, partnerOrderLimiters, readJson } from "@/modules/partner/guard";
import { quoteRequestSchema } from "@/modules/partner/order-schema";
import { partnerOrderConfig, quotePartnerOrder } from "@/modules/partner/orders";

/**
 * `POST /api/partner/v1/order-quotes` (#426, docs/partner-order-contract.md): binding prices for offer lines, valid
 * 15 minutes, with the signed `confirmationToken` the order request carries back. Nothing is reserved. An
 * `X-Partner-Customer-Id` (#1207) prices the quote with that customer's discount and binds the quote to it;
 * mandatory when operations require it for the partner (#1537, 400 VALIDATION_ERROR).
 */
export async function POST(request: NextRequest) {
  const guard = partnerGuard(request, partnerOrderLimiters);
  if ("response" in guard) return guard.response;
  const { partner } = guard;
  const customer = partnerCustomer(request);
  if ("response" in customer) return customer.response;
  const parsed = quoteRequestSchema.safeParse(await readJson(request));
  if (!parsed.success) return partnerError(400, "VALIDATION_ERROR", "Invalid quote request.", { issues: parsed.error.issues.map(issue => ({ path: issue.path.join("."), message: issue.message })) });
  try {
    return Response.json({ quote: await quotePartnerOrder(partner.code, customer.customerRef, parsed.data, partnerOrderConfig()) }, { headers: partnerNoStore });
  } catch (error) {
    return partnerFailure(error, "order-quotes", partner.code);
  }
}

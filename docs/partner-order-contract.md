# Partner order contract (v2.6)

Partner orders (#426) let a partner (BakımX) order parts found through
`GET /api/partner/v1/products` for delivery to a workshop. Version 2.0 replaces
the 1.0 pilot (single line, reservation TTL, `RESERVATION_EXPIRED`); it is not
backwards compatible. Version 2.1 (#1007) adds return requests on shipped
orders (`POST`/`GET /orders/:id/returns`, the Return object); Order objects are
unchanged and keep `contractVersion: "2.0"`. Version 2.2 (#1002) adds
[webhooks](#webhooks): a signed `partner.order.updated` event when an order
changes; Order (`"2.0"`) and Return (`"2.1"`) objects are unchanged. Version
2.3 (#1002) adds the `partner.return.updated` event when operations approve or
reject a return request, and sends events right after an operations step or a
carrier update instead of waiting for the next sweep; objects are unchanged.
Version 2.4 (#1207) adds the optional `X-Partner-Customer-Id` header on quotes
and orders: the order is priced with that customer's discount and the quote is
bound to the customer. Request bodies, Order and Return objects (still
`"2.0"`/`"2.1"`) and webhooks are unchanged; without the header nothing changes.
Version 2.5 (#1536) adds the optional `customerRef` to the Order object in
`GET`, `POST` and `DELETE` answers and in `partner.order.updated`: present only
for orders placed with `X-Partner-Customer-Id`. The Order object stays
`contractVersion: "2.0"`; Return objects and request bodies are unchanged.
Version 2.6 (#1537) lets operations make `X-Partner-Customer-Id` mandatory per
partner; off by default, so nothing changes until a partner is switched.

All endpoints live under `/api/partner/v1`, take `Authorization: Bearer <key>`
(`PARTNER_API_KEYS`) and answer JSON with `Cache-Control: no-store`. A
request with a valid key is limited per partner key only, whatever address it
comes from: the order endpoints share 300 requests per minute (products: 600).
A partner calling from its own servers therefore shares no budget between its
workshops' addresses (#1093). Requests with a missing or wrong key are counted
per client address (order endpoints: 60 per minute, products: 120); an address
over that budget is refused before its key is checked. Over a limit the answer
is `429 RATE_LIMITED` with `Retry-After`. The address is the one our edge
reports (CloudFront's viewer address, else the last `X-Forwarded-For` hop),
never `X-Real-IP`. Counters are kept per application task, so with several
tasks the effective limit is the per-task limit times the task count. The partner identity comes only from the key: request bodies
are strict and refuse unknown fields, including any partner field.

Amounts are integer kuruş in TRY. `*NetKurus` excludes VAT, `*VatKurus` is the
VAT, `*GrossKurus` = net + VAT. `unitNetKurus` is the binding unit price. VAT
is computed once per line, like an e-invoice line:
`lineNetKurus = unitNetKurus × quantity`,
`lineVatKurus = round(lineNetKurus × vatRateBps / 10000)` (half up),
`lineGrossKurus = lineNetKurus + lineVatKurus`. Order totals are sums of the
lines: `netKurus`, `vatKurus`, then `grossKurus` = goods gross + `shippingKurus`.
Example: 1001 × 99 at 20% is 99099 net, 19820 VAT, 118919 gross.

`shippingKurus` is VAT-inclusive (the store fee as charged); `netKurus` and
`vatKurus` cover the goods only, so `grossKurus = netKurus + vatKurus + shippingKurus`.

**Shipping** uses the storefront's rule: the store shipping fee (VAT
included) unless the goods gross total reaches the free-shipping threshold
(or the fee is 0). It is part of the quote, bound by its token, re-checked at
order time like the prices, stored on the order and counted in the limit.

## Flow

1. Pick offers from the products endpoint (`offers[].selectedOfferId`, format
   `offer_<32 hex>`). Catalog prices are informational.
2. `POST /order-quotes` with the lines. The answer is binding for 15 minutes
   and carries a signed `confirmationToken`. Nothing is reserved.
3. `POST /orders` with an `Idempotency-Key` header, the token, the same lines
   with `expectedUnitNetKurus` = the quoted `unitNetKurus`, and the workshop's
   shipping address.
4. Follow the order with [webhooks](#webhooks) (`partner.order.updated`), or
   poll `GET /orders/:id` or `GET /orders/by-key/:key`.
5. To cancel, `DELETE /orders/:id` (see below).
6. To return lines of a shipped or delivered order, `POST /orders/:id/returns`
   and follow the decision with webhooks (`partner.return.updated`) or
   `GET /orders/:id/returns`.

## Customer reference

`X-Partner-Customer-Id` (optional, #1207) names the partner's own customer (a
workshop) the quote or order is for. Same rules as on the products endpoint
(see the products contract's request headers): an opaque, case-sensitive
reference of 1–64 letters, digits, `.`, `_`, `:` or `-` starting with a letter
or digit; a value that is only 10 to 12 digits once `.`, `_`, `:` and `-` are
removed is refused so no tax, identity or phone number (with or without the
country code) is stored; a malformed value is `400 VALIDATION_ERROR`
(`Invalid X-Partner-Customer-Id.`), an empty one counts as absent. A new
reference is registered (up to 5000 per partner) and gets the partner's
discount until operations set its own. Operations may make the header
mandatory for a partner (2.6, #1537): quotes and new orders without it are then
`400 VALIDATION_ERROR` (`X-Partner-Customer-Id is required.`). Replaying an
order created before the switch with its `Idempotency-Key` still answers `200`.

- The discount is the customer's rate, else the partner's, else
  `PARTNER_B2B_DISCOUNT_BPS`, else none (see the products contract's Discount
  section); never below cost.
- The quote token binds the customer: send the same header on `POST /orders`
  as on the quote. A quote made for another customer, or with and without the
  header, is `409 QUOTE_CHANGED`.
- The header is part of the idempotent request: the same `Idempotency-Key` with
  another customer (or with and without the header) is
  `409 IDEMPOTENCY_CONFLICT`.
- Orders are not readable per customer: `GET`, `DELETE` and returns ignore the
  header. The Order object carries the reference as `customerRef` (#1536).

## POST /order-quotes

```json
{ "lines": [ { "selectedOfferId": "offer_0000a569053e4b84a484d510f04fab3b", "quantity": 2 } ] }
```

1–20 lines, each offer once, quantity 1–99. Answer `200`:

```json
{ "quote": {
  "contractVersion": "2.0",
  "lines": [ { "selectedOfferId": "offer_…", "quantity": 2, "unitNetKurus": 13000, "vatRateBps": 2000,
               "lineNetKurus": 26000, "lineVatKurus": 5200, "lineGrossKurus": 31200 } ],
  "totals": { "netKurus": 26000, "vatKurus": 5200, "shippingKurus": 5000, "grossKurus": 36200 },
  "currency": "TRY",
  "expiresAt": "2026-11-18T10:15:00.000Z",
  "confirmationToken": "<opaque>"
} }
```

The unit price is the partner's B2B price before VAT (the partner's discount
applied, never below cost), from the storefront's current saved price. Only
supplier offers the storefront sells right now can be quoted. The discount is
the [customer's](#customer-reference) rate when the header names one with a
rate, else the partner's `/yonetim/partnerler` value, else
`PARTNER_B2B_DISCOUNT_BPS`, else none, read fresh for every quote and again
inside the order transaction. The
token binds the unit prices, so a discount changed between quote and order is
refused with `PRICE_CHANGED` (the new unit price in `details.lines`); the
partner requests a new quote.

## POST /orders

Headers: `Idempotency-Key: <UUID>` (required).

```json
{
  "confirmationToken": "<from the quote>",
  "lines": [ { "selectedOfferId": "offer_…", "quantity": 2, "expectedUnitNetKurus": 13000 } ],
  "shippingAddress": {
    "recipientName": "Usta Oto Servis",
    "phone": "0532 000 00 00",
    "email": "servis@example.com",
    "province": "İstanbul",
    "district": "Kadıköy",
    "addressLine": "Test Mahallesi 1. Sokak No 2",
    "postalCode": "34710"
  },
  "note": "optional, up to 1000 characters"
}
```

- `lines` must be exactly the quoted lines (any order).
- `phone` must be a Turkish number (landline or mobile, with or without
  `0`/`+90`); it is stored as `+90XXXXXXXXXX`.
- `email` and `postalCode` are optional. Province and district must be a
  Turkish province and one of its districts, matched ignoring case and stored
  with the official spelling; a postal code must belong to the province.
- Answer `201 { "order": <Order>, "replayed": false }`.
- The same key with the same body answers `200 { "order": <the original>, "replayed": true }`,
  even after the quote expired. The body is compared after validation
  (field order, letter case of province/district and surrounding spaces do not
  matter; line order does).
- The same key with another body is `409 IDEMPOTENCY_CONFLICT`.
- Keys are per partner: another partner's key never collides.

At order time the server, in this order: replays a known key; refuses a
partner whose order intake is paused; refuses when ordering is not configured; verifies the token (partner, lines, expiry); checks
the suppliers live (the storefront's checkout rule, `supplier-checkout-policy`:
Başbuğ, SETA and Dinamik are asked for these codes when the live mode is on; a
supplier that does not answer leaves the line on its fresh saved data, marked
for operations); then, under a per-partner lock, re-prices every line, checks
the open-order limit and creates the order.

**Payment is on account.** No payment is taken; GetirBakım invoices the partner
later.

**Open-order limit.** The partner's outstanding amount is the gross total
(VAT and shipping included) of its orders that are neither cancelled nor
delivered, plus its delivered orders GetirBakım has not invoiced yet. The
outstanding amount plus the new order must not exceed the partner's limit;
a delivered order stops counting once operations mark it invoiced. Returned
items do not reduce it: a delivered order stays in the outstanding amount
(`openKurus` in `CREDIT_LIMIT_EXCEEDED`) with its full total until it is
invoiced. If operations undo a wrong invoiced mark, those orders count again;
orders already accepted are not affected, but a new order may then be refused
with `CREDIT_LIMIT_EXCEEDED`. Correcting an invoice's number or date does not
change the outstanding amount. The limit
is the one set for the partner in the GetirBakım admin, else the deployment
default `PARTNER_ORDER_LIMIT_KURUS`. Orders of one partner are created one at
a time, so two concurrent orders cannot both pass a limit they exceed
together. A partner with no limit cannot order
(`503 ORDER_LIMIT_UNAVAILABLE`).

**Paused order intake.** GetirBakım can pause a partner's order intake from
its admin. While paused, `POST /order-quotes` and new `POST /orders` are
refused with `503 ORDER_INTAKE_PAUSED` (no `details`, no `Retry-After`). On
`POST /order-quotes` body validation (`400 VALIDATION_ERROR`) and
`QUOTE_CONFIGURATION_UNAVAILABLE` come first; on `POST /orders` the pause is
checked after the replay of a known key and before the limit, the quote or a
supplier check, and again when the order is created. `GET /products`,
`GET /orders/:id`, `GET /orders/by-key/:key` and `DELETE /orders/:id` keep
working, and repeating an order created before the pause with the same
`Idempotency-Key` and body still answers `200` with that order. A key that did
not create an order is not replayed: retrying it while paused, including a
request that was in flight when the pause landed, gets `503` again. Quotes
issued before a pause keep their 15-minute expiry, so after a longer pause the
partner requests a new quote (`409 QUOTE_EXPIRED` otherwise). Do not retry
automatically; ordering resumes once GetirBakım reopens intake.

## GET /orders/:id and GET /orders/by-key/:key

`200 { "order": <Order> }`. Only the calling partner's orders are visible;
anything else, including a malformed id or key, is `404 ORDER_NOT_FOUND`.
`by-key` lets a client whose create call timed out find out whether the order
exists before retrying.

## DELETE /orders/:id

Cancels one of the calling partner's orders, or asks operations to:

| Order status | Answer | Effect |
| --- | --- | --- |
| `REQUESTED` | `200 { "order", "cancellation": "CANCELLED" }` | Cancelled at once; `cancelledBy: "PARTNER"`. |
| `CONFIRMED` | `202 { "order", "cancellation": "REQUESTED" }` | A cancel request is recorded (`cancellationRequest.status: "PENDING"`); the order is not shipped until operations decide it. |
| `CONFIRMED`, request rejected | `409 CANCELLATION_REJECTED` | Final: the order ships; return it with `POST /orders/:id/returns` once shipped. |
| `SHIPPED`, `COMPLETED` | `409 ORDER_ALREADY_SHIPPED` | Request a return with `POST /orders/:id/returns`. |
| `CANCELLED` | `200 { "order", "cancellation": "CANCELLED" }` | Nothing changes. |

`DELETE` is repeatable: a repeated call answers the same and keeps the first
request time. Another partner's order, or a malformed id, is
`404 ORDER_NOT_FOUND`. There is no request body. After a `202`, follow the
decision with `GET /orders/:id`: approved, the order becomes `CANCELLED` with
`cancelledBy: "PARTNER"`; rejected, `cancellationRequest.status` becomes
`REJECTED` and the order continues to `SHIPPED`.

## POST /orders/:id/returns

Asks GetirBakım to take back lines of one of the calling partner's shipped or
delivered orders. Operations approve or reject the request; nothing is
refunded or credited by this call. Headers: `Idempotency-Key: <UUID>`
(required, its own key space: not an order's key).

```json
{
  "lines": [ { "selectedOfferId": "offer_…", "quantity": 1, "reason": "DEFECTIVE" } ],
  "note": "optional, up to 1000 characters"
}
```

- 1–20 lines, each offer once, quantity 1–99; `selectedOfferId` is a line of
  the order. Strict: unknown fields are refused.
- `reason`: `NOT_FIT`, `WRONG_ITEM`, `DAMAGED`, `DEFECTIVE`, `CHANGED_MIND` or
  `OTHER`.
- Per order line, accepted returns + pending requests + this request must not
  exceed the ordered quantity; a rejected request frees its quantity.
- Answer `201 { "return": <Return>, "replayed": false }`. The same key with the
  same order and body answers `200 { "return": <the original>, "replayed": true }`;
  the same key with another order or body is `409 IDEMPOTENCY_CONFLICT`.
- Checked in this order: key, `Idempotency-Key`, body (`400`), replay of a
  known key, the order (`404 ORDER_NOT_FOUND`), its status
  (`409 ORDER_NOT_SHIPPED` unless `SHIPPED` or `COMPLETED`), the lines
  (`409 RETURN_LINE_UNKNOWN`), the quantities (`409 RETURN_QUANTITY_EXCEEDED`).
- A paused order intake does not block return requests.

**Approved returns do not reduce the outstanding amount; credit notes settle
them.** The order keeps counting against the limit as described under
`POST /orders` until it is invoiced, and GetirBakım issues a credit note for an
approved return outside this API. Shipping is not part of a return request.

## GET /orders/:id/returns

`200 { "returns": [<Return>] }`, oldest first (empty when none). Another
partner's order, or a malformed id, is `404 ORDER_NOT_FOUND`.

## Return

```json
{
  "contractVersion": "2.1",
  "id": "uuid", "orderId": "uuid", "idempotencyKey": "uuid",
  "status": "REQUESTED",
  "lines": [ { "selectedOfferId": "offer_…", "partNo": "LUK 510 0207 10", "name": "…", "quantity": 1, "reason": "DEFECTIVE",
               "unitNetKurus": 13000, "vatRateBps": 2000, "lineNetKurus": 13000, "lineVatKurus": 2600, "lineGrossKurus": 15600 } ],
  "totals": { "netKurus": 13000, "vatKurus": 2600, "grossKurus": 15600 },
  "note": "",
  "requestedAt": "2026-11-21T10:00:00.000Z",
  "decidedAt": null
}
```

`status`: `REQUESTED` (operations have not decided; `decidedAt: null`),
`APPROVED` (the lines are recorded as returned) or `REJECTED` (final for this
request; its quantity can be requested again). Amounts are the order line's
unit price for the returned quantity, computed like order lines. They are
indicative: line VAT is rounded again for the returned quantity, so partial
returns of one line may differ by a kuruş from the order line's share; the
credit note GetirBakım issues is authoritative.

## Order

```json
{
  "contractVersion": "2.0",
  "id": "uuid", "number": 1042, "idempotencyKey": "uuid",
  "status": "REQUESTED",
  "paymentStatus": "ON_ACCOUNT",
  "currency": "TRY",
  "totals": { "netKurus": 26000, "vatKurus": 5200, "shippingKurus": 5000, "grossKurus": 36200 },
  "lines": [ { "selectedOfferId": "offer_…", "partNo": "LUK 510 0207 10", "name": "…", "quantity": 2,
               "unitNetKurus": 13000, "vatRateBps": 2000, "lineNetKurus": 26000, "lineVatKurus": 5200, "lineGrossKurus": 31200 } ],
  "shippingAddress": { "recipientName": "…", "phone": "…", "email": null, "province": "İstanbul", "district": "Kadıköy", "addressLine": "…", "postalCode": null },
  "note": "",
  "shipment": null,
  "cancelledBy": null, "cancelledAt": null,
  "cancellationRequest": null,
  "createdAt": "2026-11-18T10:01:00.000Z"
}
```

`customerRef` (#1536) is the `X-Partner-Customer-Id` the order was placed with,
a string in the header's format. For an order placed without the header the key
is absent (never `null`), so the base example above does not show it. A partner
whose parser rejects unknown keys must allow `customerRef` before it starts
sending the header.

`shipment` is set once the order ships:
`{ "carrier", "trackingNo", "trackingUrl", "shippedAt", "deliveredAt" }`.

`cancellationRequest` is `null` unless the partner asked to cancel a confirmed
order: `{ "status", "requestedAt", "decidedAt" }`, `status` one of `PENDING`
(operations have not decided; `decidedAt: null`), `APPROVED` (the order was
cancelled; `decidedAt` = `cancelledAt`) or `REJECTED` (final; `decidedAt` =
the rejection time). If operations cancel such an order themselves,
`cancelledBy` is `GETIRBAKIM` and the request reads `APPROVED`.

### Statuses

| Contract | Store order status | Meaning |
| --- | --- | --- |
| `REQUESTED` | `pending` | Received; operations confirm stock and price with the supplier. |
| `CONFIRMED` | `confirmed` | Operations confirmed it; being procured. |
| `SHIPPED` | `shipped` | Handed to the carrier (`shipment`). |
| `COMPLETED` | `delivered` | Delivered. |
| `CANCELLED` | `cancelled` | Cancelled; `cancelledBy` is `GETIRBAKIM` (operations) or `PARTNER`. |

Changes from 1.0: `RESERVATION_EXPIRED` is gone (nothing is reserved and
nothing expires); `REJECTED` is not emitted, an order operations refuse is
`CANCELLED` with `cancelledBy: "GETIRBAKIM"`. A partner's own cancellation
(`DELETE`, or an approved cancel request) is `cancelledBy: "PARTNER"`.

## Webhooks

GetirBakım tells the partner's system when one of its orders or return
requests changes, so it does not have to poll `GET /orders/:id` or
`GET /orders/:id/returns`. Webhooks are optional: a partner
without a configured endpoint gets none and keeps polling.

**Events.**

- `partner.order.updated` fires when a partner-visible field of the order
  changes: its status (confirmed, shipped, delivered, cancelled), the shipment
  (carrier, tracking number or link, shipped/delivered time), the cancellation,
  or a cancel request and its rejection. Placing an order sends no event (the
  `POST /orders` answer carries it); invoicing and internal changes send none.
- `partner.return.updated` fires when operations approve or reject a return
  request. Creating one sends no event (the `POST /orders/:id/returns` answer
  carries it).

Route on the body's `eventType` and ignore (answer `2xx` to) types you do not
know: new event types may be added without a new `specVersion`.

**Body** of `partner.order.updated` (`Content-Type: application/json`):

```json
{
  "specVersion": "1.0",
  "eventId": "uuid",
  "eventType": "partner.order.updated",
  "occurredAt": "2026-11-21T09:30:00.000Z",
  "partnerId": "bakimx",
  "order": { "contractVersion": "2.0", "id": "uuid", "number": 1042, "status": "SHIPPED", "…": "the Order object" }
}
```

The embedded Order is the same object as the API's and carries `customerRef`
under the same rule (only for orders placed with the header). The signature
rules are unchanged: it covers the raw body, whatever keys it holds.

Body of `partner.return.updated`: the same envelope with `return` instead of
`order`.

```json
{
  "specVersion": "1.0",
  "eventId": "uuid",
  "eventType": "partner.return.updated",
  "occurredAt": "2026-11-21T11:00:00.000Z",
  "partnerId": "bakimx",
  "return": { "contractVersion": "2.1", "id": "uuid", "orderId": "uuid", "status": "APPROVED", "…": "the Return object" }
}
```

`occurredAt` is when the change happened; `order` is the [Order](#order) object
and `return` the [Return](#return) object as it is **when the event is sent**,
not as it was at `occurredAt`.

**Headers.**

| Header | Value |
| --- | --- |
| `User-Agent` | `GetirBakim-Webhooks/1` |
| `X-GetirBakim-Event-Id` | Copy of `eventId`; unchanged across retries |
| `X-GetirBakim-Event-Type` | Copy of `eventType` |
| `X-GetirBakim-Timestamp` | Unix time in seconds of this attempt |
| `X-GetirBakim-Signature` | `v1=` + hex HMAC-SHA256 of `<timestamp>.<raw body>` with the partner's webhook secret |

`X-GetirBakim-Event-Id` and `X-GetirBakim-Event-Type` are unsigned convenience
copies for logging; only the body is signed. Deduplicate and route on the
body's `eventId` and `eventType` after verifying the signature.

**Verification.** Read the raw body bytes before parsing JSON. Compute
`HMAC-SHA256(secret, timestamp + "." + rawBody)` in hex, compare it to the
value after `v1=` in constant time (e.g. `crypto.timingSafeEqual`), and refuse
the request when they differ or the timestamp is more than 5 minutes away from
your clock. Each attempt is signed afresh, so a retry carries a current
timestamp.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verify(secret, timestamp, signature, rawBody) {
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  if (!/^v1=[0-9a-f]{64}$/.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
  const received = Buffer.from(signature.slice(3), "hex");
  // Equal lengths are checked first: timingSafeEqual throws a RangeError on different lengths.
  return received.length === expected.length && timingSafeEqual(received, expected);
}
```

**Semantics.**

- At least once: the same event can arrive more than once; deduplicate on
  `eventId`.
- State-carrying: `order` (or `return`) is the object at send time, so a late
  or repeated event never moves your copy backwards if you apply the newest
  object you have seen. Several changes in quick succession may each send the
  same final state.
- Order is not guaranteed: a retried event can arrive after a later one.
- `GET /orders/:id` stays authoritative; read it when in doubt or after a gap.

**Delivery.** Answer with any `2xx` within 10 seconds; the body is ignored.
Anything else is a failure: another status, a timeout, a network error, or a
redirect (`3xx` answers are not followed; configure the final URL). Failed
events are retried by the sweep that runs every 5 minutes: the first retry
about 5–10 minutes later (on a 5-minute sweep), then after about 15, 45 and 135 minutes,
then every 6 hours, and given up 72 hours after the change. The first attempt
is made right after a change made by operations or reported by the carrier;
any other change (or a first attempt that could not run then) waits for the next
sweep, so expect a delay of up to about 5 minutes. An event given up may be sent again
later by operations, with the same `eventId`.

**Configuration.** Each partner's endpoint and secret are set by GetirBakım in
`PARTNER_WEBHOOKS_JSON` (see [Configuration](#configuration)); the URL must be
`https://` and carry no credentials. The secret is exchanged out of band;
rotating it means a coordinated switch. A partner without an entry gets no
webhooks (its events are recorded and skipped); while its entry is invalid or
disabled, or the variable is unreadable, its events wait (and still give up
after 72 hours).

## Errors

`{ "error": { "code", "message", "details"? } }`

| Status | Code | When | details |
| --- | --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Bad body, missing or non-UUID `Idempotency-Key`, malformed `X-Partner-Customer-Id`, or missing when required for the partner | `issues: [{ path, message }]` (not for the customer header) |
| 401 | `UNAUTHORIZED` | Missing or wrong key | |
| 404 | `ORDER_NOT_FOUND` | Not this partner's order | |
| 409 | `OFFER_UNAVAILABLE` | Unknown offer, not sold now, or the supplier no longer has it | `selectedOfferIds` |
| 409 | `QUANTITY_UNAVAILABLE` | A line asks for more than can be ordered per line | `lines: [{ selectedOfferId, requestedQuantity }]`; the orderable quantity is not disclosed (stock counts are not shared) |
| 409 | `PRICE_CHANGED` | A line's price or the shipping fee moved since the quote | `lines: [{ selectedOfferId, expectedUnitNetKurus, unitNetKurus }]`; `unitNetKurus` is the new price, or `null` while the supplier's new cost is still being saved; `shipping: { expectedShippingKurus, shippingKurus }` when the fee changed |
| 409 | `QUOTE_EXPIRED` | The quote is older than 15 minutes | `expiredAt` |
| 409 | `QUOTE_CHANGED` | Token not signed by us, for another partner or another (or no) `X-Partner-Customer-Id`, or lines differ; checkout rules changed | |
| 409 | `CREDIT_LIMIT_EXCEEDED` | Outstanding amount (open + delivered, uninvoiced orders) + this order exceed the limit | `limitKurus, openKurus` (outstanding amount), `orderKurus` |
| 409 | `IDEMPOTENCY_CONFLICT` | Key reused with another body or another `X-Partner-Customer-Id` (returns: or another order) | |
| 409 | `CANCELLATION_REJECTED` | `DELETE` on a confirmed order whose cancel request operations rejected | |
| 409 | `ORDER_ALREADY_SHIPPED` | `DELETE` on a shipped or delivered order; request a return instead | |
| 409 | `ORDER_NOT_SHIPPED` | Return request on an order that is not shipped or delivered | `status` (`REQUESTED`, `CONFIRMED` or `CANCELLED`) |
| 409 | `RETURN_LINE_UNKNOWN` | Return line whose offer is not a line of the order | `selectedOfferIds` |
| 409 | `RETURN_QUANTITY_EXCEEDED` | Accepted + pending returns + requested exceed the ordered quantity | `lines: [{ selectedOfferId, orderedQuantity, returnedQuantity, pendingQuantity, requestedQuantity }]` |
| 429 | `RATE_LIMITED` | Too many requests | |
| 503 | `QUOTE_CONFIGURATION_UNAVAILABLE` | `PARTNER_QUOTE_SIGNING_SECRET` missing (< 32 chars) | |
| 503 | `ORDER_LIMIT_UNAVAILABLE` | No limit for the partner (admin value or `PARTNER_ORDER_LIMIT_KURUS`) | |
| 503 | `ORDER_INTAKE_PAUSED` | GetirBakım paused new quotes and orders for this partner; reads and cancels keep working. Do not retry automatically | |
| 503 | `SUPPLIER_CHECK_UNAVAILABLE` | The live check failed on our side; retry with the same key | |
| 500 | `INTERNAL_ERROR` | Unexpected | |

On every order-creation 409 except `IDEMPOTENCY_CONFLICT` the partner requests
a new quote and orders with a new `Idempotency-Key`. The `DELETE` 409s are final
for that order. After a return 409 other than `IDEMPOTENCY_CONFLICT`, correct the
request and send it with a new `Idempotency-Key`.

## Storage

A partner order is a `commerce_orders` row (`owner_kind='partner'`,
`owner_id=<partner code>`, `request_key` = Idempotency-Key,
`partner_fingerprint` = SHA-256 of the validated body and the customer
reference, `partner_customer_ref` = the `X-Partner-Customer-Id` or null (exposed as `customerRef`),
`payment_status='on_account'`, `status='pending'`, no `payment_due_at`,
`subtotal_kurus` = goods gross, `shipping_kurus`, `total_kurus` = both) with
`commerce_order_items` lines (`unit_price_kurus` = line gross ÷ quantity,
rounded, for the store's screens; `reserved_quantity` 0;
`pricing_snapshot.partner` = binding unit net, VAT rate and the line's net, VAT
and gross, plus `customer_ref`, the requested `requested_discount_bps` and its
`discount_source`: `customer`, `panel`, `env` or `none`).
Customers are `partner_customers` rows (`partner_code`, `external_ref`, a
panel `label`, `discount_bps` or null for the partner's, first and last seen);
every change of a customer's rate is a `partner_customer_discount_changes` row. `email` is stored as an empty string when none is sent (the column
is NOT NULL for store orders).
A partner cancel is stored as `cancelled_by='customer'` (the owner kind tells
partner from store customer); a cancel request as `cancel_requested_at` and,
when rejected, `cancel_request_rejected_at`. While a request is open (requested,
not rejected) the order cannot be shipped by hand or with a Geliver label.
Operations handle it in `/yonetim/siparisler` like a paid order; the TAMI payment
window and its expiry never touch it. Invoice columns stay empty (the partner
is invoiced) and no consumer pre-contract documents are stored.
A return request is a `partner_return_requests` row (`request_key` =
Idempotency-Key, `fingerprint` = SHA-256 of the order id and validated body,
`status` `requested`/`approved`/`rejected`) with `partner_return_request_lines`.
Only an approval writes `commerce_returns` rows (one per line, with
`partner_return_request_id`); pending requests hold their quantity against
returns operations record by hand as well.
Webhook events are `partner_webhook_events` rows (`db/partner.sql`), written by
an `AFTER UPDATE` trigger on `commerce_orders` for partner orders only and by
one on `partner_return_requests` when a request's status changes
(`return_request_id` set); the answer's body, the endpoint and the secret are
never stored.

## Configuration

- `PARTNER_API_KEYS`: `code:key` pairs (see `.env.example`).
- `PARTNER_QUOTE_SIGNING_SECRET`: at least 32 characters; rotating it voids open quotes.
- `PARTNER_ORDER_LIMIT_KURUS`: default open-order limit per partner in kuruş, VAT and shipping included; a limit set in
  `/yonetim/partnerler` overrides it.
- `PARTNER_B2B_DISCOUNT_BPS`: optional fallback discount in basis points for partners (and their customers) without
  a discount set in `/yonetim/partnerler` (see the products contract's Discount section).
- `PARTNER_WEBHOOKS_JSON`: optional webhook endpoints per partner (#1002), JSON
  `{"bakimx":{"url":"https://…","secret":"<at least 32 characters>","enabled":true}}`. An entry with a non-https URL
  (in production), credentials in the URL, a shorter secret or `"enabled": false` holds that partner's events (logged
  on each sweep); the other partners still receive webhooks. Broken JSON holds every partner's events. Only a partner with
  no entry has its events skipped.

# Refunds

The product rule for Razorpay refund events, decided with #554 and corrected with #593.
Razorpay sends `refund.processed` when the money comes back. It sends no `payment.refunded` event.
`api/payments-webhook.js` carries the figures. `apply_order_refund` makes the decision.
Its current body is in `supabase/migrations/20261127a_paid_access_boundary.sql`.
This file records what the decision is.
The manual side is in `docs/PAYMENTS-RECONCILIATION.md`, under "Manual exceptions".

## The rule

- **Full refund** — the cumulative refunded amount has reached the ORDER's own
  captured amount (`amount_inr * 100`): revoke as always.
  The order ends as `failed`, from `pending` or from `paid` (migration 20261127a).
  The entitlement is deleted, `failed` is final, and the sale leaves the ledger.
- **Partial refund** — anything less: the entitlement and the `paid` status
  SURVIVE, and the cumulative refunded paise is recorded on the order
  (`refunded_paise`). The buyer keeps the plan; the money story is not a
  receipt for nothing.

## Why

The old rule ("a refund revokes the entitlement") was written for full
refunds and read every refund event as one. A goodwill ₹50 back on a ₹500
sale therefore confiscated the buyer's whole plan and erased 90% of the sale
from the books — both directions wrong at once: the money largely outlived
the entitlement.

## Discipline

- The cumulative figure is Razorpay's `payment.amount_refunded` (the payment
  entity's running total), never a sum of refund events — webhook deliveries
  can be missed.
- The threshold compares against the ORDER's own `amount_inr`, never the
  event's captured amount — the same trust boundary `api/_checkout.js` applies
  to prices.
- One decision point: the webhook cannot revoke or record directly; it calls
  `apply_order_refund` with the figures and reports the outcome
  (`revoked` / `recorded` / `unknown-order` / `invalid`).

## Known remainder

The creator's earnings ledger currently reports a partially-refunded sale at
its full amount (the entitlement row survives with its `amount_paid_inr`).
Netting the refund out of `deriveActualSales` / `get_creator_sales` is the
follow-up half — the recording this change adds is what makes that
subtraction possible at all.

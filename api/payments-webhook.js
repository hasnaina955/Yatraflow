// ============ POST /api/payments-webhook — Razorpay crash recovery (M7) ======
import { supabaseServiceHeaders } from './_supabase-headers.js'
import { json, hmacHex, timingSafeEqualHex } from './_payment-helpers.js'
import { markOrderPaid } from './_order-mark.js'
// Razorpay POSTs `payment.captured` here. This is the path that catches a
// user who closes the tab between the gateway capturing the payment and the
// browser's /api/payments-verify call landing: the webhook marks the order
// paid and grants the entitlement with service_role, idempotently.
//
// Signature: the raw request body is HMAC-SHA256'd by Razorpay with
// RAZORPAY_WEBHOOK_SECRET and sent as the x-razorpay-signature header. The
// RAW body must be read for the check to hold — never a re-serialized copy.
//
// Env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RAZORPAY_WEBHOOK_SECRET.

/** Read the raw body as a string — webhook signatures cover exact bytes. */
function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > 1_000_000) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function grantEntitlement(supabaseUrl, serviceKey, razorpayOrderId, signal) {
  const response = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/grant_paid_order`, {
    method: 'POST',
    headers: supabaseServiceHeaders(serviceKey, {
      'content-type': 'application/json',
    }),
    body: JSON.stringify({ p_razorpay_order_id: razorpayOrderId }),
    signal,
  })
  if (!response.ok) {
    throw new Error(`entitlement grant failed: ${response.status}`)
  }
  const outcome = await response.json()
  if (!['granted', 'already-granted', 'not-paid', 'unknown-order', 'withdrawn', 'buyer-missing'].includes(outcome)) {
    throw new Error('entitlement grant returned an unknown outcome')
  }
  return outcome
}

/** Apply a refund through the service-only RPC and REPORT what it said (#355).
 *
 *  #554 — Razorpay emits `payment.refunded` for PARTIAL refunds as well as
 *  full ones, and the amounts are on the event's payment entity:
 *  `amount_refunded` is the CUMULATIVE paise returned (preferred over summing
 *  refund events — deliveries can be missed), `amount` the paise captured.
 *  The full-vs-partial decision itself lives in `apply_order_refund`, against
 *  the ORDER's own `amount_inr` — the webhook carries the figures, never the
 *  verdict. A full refund revokes as always; a partial one records the refund
 *  and leaves the entitlement and the `paid` status alone.
 *
 *  The RPC's contract is `returns text` — 'revoked' | 'recorded' |
 *  'unknown-order' | 'invalid'. `null` when the body is not a string: that
 *  means PostgREST did not answer as documented, and guessing an outcome
 *  would be inventing a fact. */
async function applyRefund(supabaseUrl, serviceKey, razorpayOrderId, refundedPaise, capturedPaise, signal) {
  // Hardening pass (#554): the RPC path is parsed against the configured base,
  // so a malformed SUPABASE_URL throws here instead of producing a fetch to a
  // made-up host. The event contributes nothing to the URL — only a static
  // path and the JSON body — so no request data reaches the destination.
  const url = new URL('/rest/v1/rpc/apply_order_refund', supabaseUrl)
  const response = await fetch(url, {
    method: 'POST',
    headers: supabaseServiceHeaders(serviceKey, {
      'content-type': 'application/json',
    }),
    body: JSON.stringify({
      p_razorpay_order_id: razorpayOrderId,
      p_amount_refunded_paise: refundedPaise,
      p_amount_captured_paise: capturedPaise,
    }),
    signal,
  })
  if (!response.ok) throw new Error(`refund apply failed: ${response.status}`)
  const body = await response.json().catch(() => null)
  return typeof body === 'string' ? body : null
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST')
    return json(res, 405, { error: 'POST only' })
  }
  const supabaseUrl = process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET
  const missing = [
    ['SUPABASE_URL', supabaseUrl],
    ['SUPABASE_SERVICE_ROLE_KEY', serviceKey],
    ['RAZORPAY_WEBHOOK_SECRET', webhookSecret],
  ].filter(([, v]) => !v).map(([name]) => name)
  if (missing.length > 0) {
    return json(res, 503, { error: `payments are not configured yet — missing env var(s): ${missing.join(', ')}` })
  }

  let raw
  try {
    raw = await readRawBody(req)
  } catch {
    return json(res, 400, { error: 'unreadable body' })
  }
  const signature = req.headers?.['x-razorpay-signature']
  if (typeof signature !== 'string' || !signature) {
    return json(res, 400, { error: 'missing signature' })
  }
  const expected = await hmacHex(raw, webhookSecret)
  if (!timingSafeEqualHex(expected, signature)) {
    return json(res, 400, { error: 'signature did not verify' })
  }

  let event
  try {
    event = JSON.parse(raw)
  } catch {
    // #1359, #1421 — Razorpay retries every non-2xx for 24 hours, then disables
    // the webhook. Bad signatures already returned 400 above.
    // Return 200 and log no body text.
    console.error('[yatraflow] webhook: invalid JSON on signed delivery — manual reconciliation needed')
    return json(res, 200, { ok: true, outcome: 'invalid-json' })
  }
  // Captured payments grant; refunds revoke (M2 — the entitlement must not
  // outlive the money). Every other event is 200-acknowledged so Razorpay
  // stops retrying it.
  //
  // #593 — the event set is the FIRST thing that was broken. Razorpay sends NO
  // `payment.refunded` event (verified against razorpay.com/docs/webhooks on
  // 2026-10-03): its refund events are `refund.created` / `refund.processed` /
  // `refund.failed` / `refund.speed_changed`, and its payment events stop at
  // `payment.captured`. So every real refund delivery matched the gate below
  // and was 200-ACKed as `ignored`, which left the revoke branch unreachable —
  // and `revoke_refunded_entitlement` has no other caller, so refunds have
  // never revoked anything in production.
  //
  // What each real event means for the money (the product decisions #593 asks
  // for, made once here):
  //   refund.processed — the money actually came back. This is the ONE that
  //     decides: the #554 full/partial rule runs on this delivery.
  //   refund.created  — a refund was generated, not yet returned. No money has
  //     moved, so nothing is revoked and nothing is recorded; acked so
  //     Razorpay stops retrying. `refund.processed` follows with the real
  //     figures (or `refund.failed` below).
  //   refund.failed   — the refund did NOT happen. Deliberately a no-op: a
  //     revoke that ran on `refund.created` would otherwise leave the order
  //     `failed` and the entitlement gone while the payment stands, which is
  //     the exact over-revocation M2 exists to prevent.
  //   payment.dispute.lost — a lost chargeback pulls the money back like a
  //     refund, so it revokes on the same rule (M2's premise holds for it too).
  const REFUND_EVENTS = new Set(['refund.processed', 'payment.dispute.lost'])
  const REFUND_AWAITING_MONEY = new Set(['refund.created'])
  const isRefundEvent = REFUND_EVENTS.has(event?.event) || REFUND_AWAITING_MONEY.has(event?.event)
  if (event?.event !== 'payment.captured' && !isRefundEvent) {
    return json(res, 200, { ok: true, ignored: event?.event ?? null })
  }

  if (REFUND_AWAITING_MONEY.has(event?.event)) {
    // Generated, not returned. Deliberately no revoke and no record — the
    // processed event carries the money.
    return json(res, 200, { ok: true, outcome: 'refund-pending' })
  }

  const payment = event?.payload?.payment?.entity
  const orderId = typeof payment?.order_id === 'string' ? payment.order_id.trim() : ''
  const paymentId = typeof payment?.id === 'string' ? payment.id.trim() : ''
  if (!orderId || !paymentId) {
    // #1421 — Razorpay retries every non-2xx for 24 hours, then disables the webhook.
    // Return 200 without calling an RPC, and log for manual reconciliation.
    const loggedPaymentId = paymentId || 'unknown'
    console.error(`[yatraflow] webhook: missing order/payment id: event ${event.event} payment ${loggedPaymentId} — manual reconciliation needed`)
    return json(res, 200, { ok: true, outcome: 'missing-ids' })
  }

  const signal = AbortSignal.timeout(8000)
  if (isRefundEvent) {
    // #554 — `amount_refunded` is the payment entity's cumulative total in paise.
    // We use it instead of `refund.entity.amount` because webhook deliveries
    // can be missed.
    //
    // #1359 — Only `payment.dispute.lost` may fall back to `payment.amount`,
    // and only when `amount_refunded` is absent (undefined or null) or 0.
    // Razorpay omits or zeroes `amount_refunded` on dispute-lost payloads,
    // because a lost chargeback deducts the payment through the dispute entity.
    // Razorpay retries every non-2xx for 24 hours, then disables the webhook.
    // A retry carries the same payload, so return 200 to stop retries.
    // Do not call the RPC; log the event and payment id for manual reconciliation.
    const parsePositivePaise = (value) => (
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
        ? value
        : NaN
    )
    const capturedPaise = parsePositivePaise(payment?.amount)
    const rawRefunded = payment?.amount_refunded
    const parsedRefunded = parsePositivePaise(rawRefunded)
    const isDisputeLost = event.event === 'payment.dispute.lost'
    const canUseDisputeFallback = isDisputeLost
      && (rawRefunded === undefined || rawRefunded === null || rawRefunded === 0)
    const refundedPaise = Number.isFinite(parsedRefunded)
      ? parsedRefunded
      : canUseDisputeFallback
        ? capturedPaise
        : NaN
    if (!Number.isFinite(refundedPaise) || !Number.isFinite(capturedPaise)) {
      console.error(`[yatraflow] webhook: invalid refund amount: event ${event.event} payment ${paymentId} — manual reconciliation needed`)
      return json(res, 200, { ok: true, outcome: 'invalid-amount' })
    }
    try {
      const outcome = await applyRefund(supabaseUrl, serviceKey, orderId, refundedPaise, capturedPaise, signal)
      // Still a 200 for a no-op: an unknown order is a foreign or test event,
      // and a retry storm over something we will never find helps nobody.
      //
      // What changed (#355) is that the response SAYS which it was; #554
      // extends the vocabulary — 'recorded' is the partial-refund outcome,
      // where the sale survives and the refund is on the books.
      return json(res, 200, {
        ok: true,
        outcome: outcome ?? 'unreadable',
      })
    } catch {
      return json(res, 500, { error: 'could not revoke the entitlement' })
    }
  }

  try {
    const mark = await markOrderPaid(serviceKey, orderId, paymentId, signal)
    if (mark.state === 'refunded') {
      return json(res, 200, { ok: true, note: 'order was refunded — nothing to grant' })
    }
    const outcome = await grantEntitlement(supabaseUrl, serviceKey, orderId, signal)
    // #999 item 1: this call moved the row from pending to paid, but the buyer
    // already holds the plan. Usually that is a second capture on another
    // order. Rarely it is a race with the browser verify on this same order.
    // Name it for the operator, who confirms it with the duplicate-capture
    // query. No extra read, and the answer to Razorpay stays 200.
    if (outcome === 'already-granted' && mark.marked) {
      console.error(`[yatraflow] webhook: possible second capture: order ${orderId} payment ${paymentId} is now paid, but the buyer already holds this plan`)
    }
    if (outcome !== 'granted' && outcome !== 'already-granted') {
      return json(res, 200, { ok: true, note: 'no eligible paid local order for this gateway order' })
    }
    return json(res, 200, { ok: true })
  } catch {
    // 500 makes Razorpay retry with backoff — exactly what a transient
    // Supabase failure wants.
    return json(res, 500, { error: 'could not record the payment' })
  }
}

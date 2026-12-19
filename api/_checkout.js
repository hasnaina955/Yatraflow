// ============ POST /api/checkout — create a Razorpay order (M7) ============
import { supabaseServiceHeaders } from './_supabase-headers.js'
import { markOrderPaid, failOrderUnknownToGateway } from './_order-mark.js'
// The browser sends ONLY the publication id; the price is read server-side
// from the published_itineraries row. A tampered request body cannot change
// what is charged. The buyer is the caller's own Supabase JWT `sub` — never
// a client-supplied user id.
//
// Env vars (Vercel):
//   SUPABASE_URL, SUPABASE_ANON_KEY   — verify the buyer's session
//   SUPABASE_SERVICE_ROLE_KEY       — read the linked trip owner and manage orders
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET — gateway credentials (test mode OK)
//
// Mirrors api/i.js conventions: plain JS, strict body validation, bounded
// upstream fetches with AbortSignal, explicit status codes, no app-shell
// fetches. 401 unauthenticated · 403 not allowed to buy · 404 unknown pub ·
// 409 already unlocked · 503 upstream/misconfigured.

// #1095: creator selling is not open yet. Only allowlisted sellers can have a priced guide sold.
const SELLER_NOT_OPEN = 'This plan is not for sale yet.'
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/

function json(res, status, body) {
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.status(status)
  return res.send(JSON.stringify(body))
}

function bearerToken(req) {
  const header = req.headers?.authorization
  if (typeof header !== 'string') return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1] : null
}

/** Resolve the JWT's `sub` against Supabase auth — the token must actually
 *  belong to a live session, not merely decode. Returns the user id or null. */
async function authUserId(supabaseUrl, anonKey, token, signal) {
  const response = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
    headers: { apikey: anonKey, authorization: `Bearer ${token}` },
    signal,
  })
  if (!response.ok) return null
  const user = await response.json()
  return typeof user?.id === 'string' && user.id ? user.id : null
}

/** checkout_offer (spec 3.6): the facts checkout decides from. The database
 *  owns the listing rule, the buyer state and the creator check, so none of
 *  them is re-derived here. The buyer id is passed in, so the read does not
 *  depend on auth.uid(). A read that returns no facts throws, which the caller
 *  reports as a 503 rather than deciding on nothing. */
async function fetchCheckoutOffer(supabaseUrl, serviceKey, buyerId, pubId, signal) {
  const response = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/checkout_offer`, {
    method: 'POST',
    headers: { ...supabaseServiceHeaders(serviceKey), 'content-type': 'application/json' },
    body: JSON.stringify({ p_pub_id: pubId, p_buyer: buyerId }),
    signal,
  })
  if (!response.ok) throw new Error(`checkout offer read failed: ${response.status}`)
  const facts = await response.json()
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) {
    throw new Error('checkout offer returned no facts')
  }
  return facts
}

async function fetchEntitlements(supabaseUrl, serviceKey, userId, pubId, signal) {
  const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/entitlements` +
    `?user_id=eq.${encodeURIComponent(userId)}&pub_id=eq.${encodeURIComponent(pubId)}&select=id&limit=1`
  const response = await fetch(url, {
    headers: supabaseServiceHeaders(serviceKey),
    signal,
  })
  if (!response.ok) throw new Error(`entitlements read failed: ${response.status}`)
  const rows = await response.json()
  if (!Array.isArray(rows)) throw new Error('entitlements read returned no list')
  return rows.length > 0
}

/** Every LIVE order this buyer opened for this publication, newest first —
 *  the state decides the branch (paid ⇒ finish the grant; pending and
 *  gateway-live ⇒ re-serve). Re-served instead of minting a twin Razorpay
 *  order per retry — the abandoned-modal path (dismiss, re-click) would
 *  otherwise pile up orphan rows and gateway orders. Filtering to
 *  pending-only was the live bug: a row stranded 'paid' by a failed grant
 *  vanished from this read, and the next click minted a FRESH order for money
 *  already taken — a double charge.
 *
 *  #594 — this reads ALL of them, not `limit=1`. Several live rows can exist
 *  for one (buyer, pub) — a concurrent mint across two tabs, or a price change
 *  that minted a fresh order while the old one stayed payable — and the
 *  recovery machinery was blind to every row except the newest, so a
 *  captured-but-stranded OLDER order was invisible while the newest pending
 *  row passed its gateway probe: the app opened a payable modal for a plan
 *  whose money had already moved. The structural half (one pending row per
 *  buyer+pub, 20261004) stops new duplicates at the database; this read is what
 *  lets rows that already exist be recovered instead of stranded.
 *
 *  `failed` rows are excluded — that is the terminal, non-payable state, and
 *  several may accumulate honestly (each failed grant, each refund).
 *
 *  #1214 — `created_at` rides along. A young order is never ended on a
 *  not-found answer (see `DEAD_ORDER_MIN_AGE_MS`). */
async function fetchLiveOrders(supabaseUrl, serviceKey, userId, pubId, signal) {
  const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/purchase_orders` +
    `?user_id=eq.${encodeURIComponent(userId)}&pub_id=eq.${encodeURIComponent(pubId)}` +
    `&select=razorpay_order_id,amount_inr,status,created_at&status=in.(pending,paid)&order=created_at.desc`
  const response = await fetch(url, {
    headers: supabaseServiceHeaders(serviceKey),
    signal,
  })
  if (!response.ok) throw new Error(`live order read failed: ${response.status}`)
  const rows = await response.json()
  if (!Array.isArray(rows)) throw new Error('live order read returned no list')
  return rows
}

async function createRazorpayOrder(keyId, keySecret, amountPaise, receipt, signal) {
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes: {} }),
    signal,
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || typeof body?.id !== 'string' || !body.id) {
    throw new Error(`razorpay order failed: ${response.status}`)
  }
  return body.id
}

/** #1214 — the one gateway answer that proves no payment can sit on an order:
 *  Razorpay's not-found error, for an id this key pair has never seen. The
 *  status alone proves nothing: a 400 also carries a bad key and an order
 *  older than 180 days. Status and description must both agree. */
const GATEWAY_ORDER_NOT_FOUND = 'the id provided does not exist'

/** A row younger than this is never ended on a not-found answer. No payment
 *  on an ended row can be recovered. So the row gets time to reach the
 *  gateway. A row from a key change is hours old, so it waits for nothing. */
const DEAD_ORDER_MIN_AGE_MS = 15 * 60 * 1000

function gatewaySaysOrderIsMissing(status, body) {
  if (status !== 400 && status !== 404) return false
  const error = body?.error
  if (error?.code !== 'BAD_REQUEST_ERROR') return false
  return typeof error.description === 'string'
    && error.description.trim().replace(/\.+$/, '').toLowerCase() === GATEWAY_ORDER_NOT_FOUND
}

/** The gateway's own view of the order — the truth our local row can only
 *  mirror. 'created' = still payable; 'paid'/'captured' = money moved;
 *  'attempted' = a payment started but did not complete. */
// #1214 — 'missing' is the answer for an order the gateway has never seen,
// so no payment can exist on it. Every other failed read is 'unknown', where
// the double-charge guard holds.
async function fetchGatewayOrderStatus(keyId, keySecret, razorpayOrderId, signal) {
  const response = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(razorpayOrderId)}`, {
    headers: { authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}` },
    signal,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    return gatewaySaysOrderIsMissing(response.status, body) ? 'missing' : 'unknown'
  }
  const order = await response.json()
  return typeof order?.status === 'string' ? order.status : 'unknown'
}

/** A row with no readable age is never old enough. */
function isOldEnoughToEnd(order) {
  const createdAt = Date.parse(order.created_at ?? '')
  return Number.isFinite(createdAt) && Date.now() - createdAt >= DEAD_ORDER_MIN_AGE_MS
}

/** #1214 — end a dead pending row, and say whether it is ended. A dead row
 *  must leave `pending`: the one-pending-order index refuses the row of the
 *  next order while it stays. Any failure leaves it live, and the caller then
 *  stops with the double-charge guard on. */
async function endDeadOrder(serviceKey, order, signal) {
  const id = order.razorpay_order_id
  try {
    const result = await failOrderUnknownToGateway(serviceKey, id, signal)
    if (result.retired || result.state === 'already-failed') {
      console.warn(`[yatraflow] checkout: order ${id} is unknown to the gateway — its row is now failed`)
      return true
    }
    console.error(`[yatraflow] checkout: order ${id} is unknown to the gateway, but its row reads ${result.state}`)
  } catch (err) {
    console.error(`[yatraflow] checkout: could not end order ${id} that the gateway does not know`, err)
  }
  return false
}

/** #595 — the real payment id behind a captured order, read from the gateway's
 *  payments list for that order. The recovery path marks a stranded row paid,
 *  and `razorpay_payment_id` is a Razorpay PAYMENT id by schema contract — a
 *  future refund tool calls Razorpay's refund API keyed by payment id, so a
 *  sentinel string there turns a refund into a 404 at exactly the wrong
 *  moment. Returns null when the list answers but holds no captured payment:
 *  the mark still proceeds (the money moved — blocking the grant over a missing
 *  id would strand the buyer worse), and the column stays honest. */
async function fetchCapturedPaymentId(keyId, keySecret, razorpayOrderId, signal) {
  try {
    const response = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(razorpayOrderId)}/payments`, {
      headers: { authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}` },
      signal,
    })
    if (!response.ok) return null
    const body = await response.json().catch(() => null)
    const items = Array.isArray(body?.items) ? body.items : []
    const captured = items.find(p => p?.status === 'captured' && typeof p.id === 'string')
    return captured?.id ?? null
  } catch (err) {
    // The probe is best-effort by design: the grant must not hinge on it. The
    // error is NAMED here rather than swallowed silently — the operator learns
    // why the row's payment id will be null.
    console.warn(`[yatraflow] checkout: could not read the payments list for order ${razorpayOrderId}`, err)
    return null
  }
}

/** Grant via the buyer-scoped RPC — the same tail the verify function runs. The
 *  mark itself lives in `_order-mark.js` (#355) because all three payment
 *  functions perform it and it is subtle enough that three copies is three
 *  chances to get the zero-row case wrong. */
async function claimEntitlement(supabaseUrl, anonKey, token, razorpayOrderId, signal) {
  const response = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/claim_paid_order`, {
    method: 'POST',
    headers: { apikey: anonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_razorpay_order_id: razorpayOrderId }),
    signal,
  })
  return response.ok
}

async function createPendingOrder(supabaseUrl, serviceKey, order, signal) {
  const response = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/create_pending_purchase_order`, {
    method: 'POST',
    headers: { ...supabaseServiceHeaders(serviceKey), 'content-type': 'application/json' },
    body: JSON.stringify({
      p_user_id: order.userId,
      p_pub_id: order.pubId,
      p_razorpay_order_id: order.razorpayOrderId,
      p_expected_price_inr: order.price,
    }),
    signal,
  })
  if (response.ok) return { minted: true, reason: 'minted' }
  const errBody = await response.json().catch(() => null)
  if (response.status === 410 || errBody?.code === 'PT410') {
    return { minted: false, reason: 'not-for-sale' }
  }
  // #594 — 409 / 23505 here is the one-live-order index (20261004) refusing a
  // second pending row for this (buyer, pub): the racer lost the mint race,
  // exactly as the guard intends. It is NOT an error to surface — the caller
  // answers 409 "try again", and the retry's own read now finds the winner's
  // row and re-serves it. Any other non-2xx is a real failure and still throws.
  if (response.status === 409 || errBody?.code === '23505') {
    return { minted: false, reason: 'conflict' }
  }
  throw new Error(`order row insert failed: ${response.status}`)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST')
    return json(res, 405, { error: 'POST only' })
  }

  const supabaseUrl = process.env.SUPABASE_URL
  const anonKey = process.env.SUPABASE_ANON_KEY
  const keyId = process.env.RAZORPAY_KEY_ID
  const keySecret = process.env.RAZORPAY_KEY_SECRET
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  // Name the missing variable — "not configured yet" alone sent an operator
  // in circles when a Vercel var silently didn't reach the deployment.
  const missing = [
    ['SUPABASE_URL', supabaseUrl],
    ['SUPABASE_ANON_KEY', anonKey],
    ['RAZORPAY_KEY_ID', keyId],
    ['RAZORPAY_KEY_SECRET', keySecret],
    ['SUPABASE_SERVICE_ROLE_KEY', serviceKey],
  ].filter(([, v]) => !v).map(([name]) => name)
  if (missing.length > 0) {
    return json(res, 503, { error: `payments are not configured yet — missing env var(s): ${missing.join(', ')}` })
  }

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body
  const pubId = body?.pubId
  if (typeof pubId !== 'string' || !ID_RE.test(pubId)) {
    return json(res, 400, { error: 'invalid publication id' })
  }

  const token = bearerToken(req)
  if (!token) return json(res, 401, { error: 'log in to buy' })

  const signal = AbortSignal.timeout(8000)
  let userId
  try {
    userId = await authUserId(supabaseUrl, anonKey, token, signal)
    if (!userId) return json(res, 401, { error: 'session expired — log in again' })
  } catch {
    return json(res, 503, { error: 'could not reach the trip store' })
  }
  // Both reads use the verified buyer. Check the offer first even if
  // one read fails. Read live orders only after both checks pass so a
  // concurrent payment has the same chance to enter the recovery scan.
  const [offerRead, entitlementRead] = await Promise.allSettled([
    fetchCheckoutOffer(supabaseUrl, serviceKey, userId, pubId, signal),
    fetchEntitlements(supabaseUrl, serviceKey, userId, pubId, signal),
  ])
  if (offerRead.status === 'rejected') return json(res, 503, { error: 'could not reach the trip store' })
  const offer = offerRead.value
  // Spec 3.6, steps 2 and 3: the buyer exists and is not disabled, and the
  // publication exists. Both are decided on the facts, not re-read here.
  if (offer.buyer_found !== true || offer.buyer_disabled === true) {
    return json(res, 403, { error: 'this account cannot buy right now' })
  }
  if (offer.publication_found !== true) return json(res, 404, { error: 'no such publication' })

  let recovering = false
  try {
    if (entitlementRead.status === 'rejected') throw entitlementRead.reason
    if (entitlementRead.value) {
      return json(res, 409, { error: 'already unlocked', code: 'already_unlocked' })
    }
    // Every LIVE order for this buyer+publication decides the branch, whatever
    // its price (#996). A price change does not undo a payment that already
    // moved, so filtering out old-price rows could mint a second charge.
    //
    // The gateway is the truth on whether an order is still payable: a local row
    // can stay 'pending' when verify failed after a CAPTURED payment, and
    // Razorpay's modal refuses an already-paid order_id with an opaque "Uh! oh!"
    // screen. If the money already moved, FINISH THE GRANT here — and MEAN it:
    // reporting success without the entitlement landing leaves the buyer
    // stranded AND lets the next click mint a fresh order (charging twice for
    // one payment). A failed grant is a 503 that says exactly what happened and
    // what will NOT happen.
    //
    // The scan runs OLDEST-first (#594): when several orders are live, the one
    // most likely to hold a captured payment is the longest-standing one, and a
    // stranded capture is exactly what must be found before anything is
    // re-served. Recovering the newest and ignoring an older captured row would
    // open a payable modal for money that already moved.
    const liveOrders = await fetchLiveOrders(supabaseUrl, serviceKey, userId, pubId, signal)
    // #996 — probe EVERY live order, whatever its price. A price change does not
    // undo a payment that already moved. Oldest first, as #594 asks: the oldest
    // order is the most likely capture.
    const scan = liveOrders.slice().reverse()
    const payable = [] // orders the gateway says are still payable: { order, gatewayStatus }
    let unsure = null // the first order whose probe gave 'unknown' or a status we do not know
    for (const order of scan) {
      let gatewayStatus = order.status === 'paid'
        ? 'paid' // the row already knows — no gateway probe needed
        : await fetchGatewayOrderStatus(keyId, keySecret, order.razorpay_order_id, signal)
      if (gatewayStatus === 'paid') {
        recovering = true // from here, any throw means money moved and we failed to finish
        // #999 item 1: the scan stops at this paid order, so a later live order
        // gets no probe. If the buyer also paid that order, nothing marks it and
        // the refund tools cannot see it. Name those orders for the operator.
        // This adds no gateway call, so the scan does not get longer.
        const unprobed = scan.slice(scan.indexOf(order) + 1)
        if (unprobed.length > 0) {
          console.error(`[yatraflow] checkout recovery: order ${order.razorpay_order_id} is paid; ${unprobed.length} later live order(s) not probed for user ${userId} pub ${pubId}: ${unprobed.map(o => `${o.razorpay_order_id} (${o.status})`).join(', ')}`)
        }
        if (order.status === 'pending') {
          // A captured payment this flow never confirmed: read its REAL payment
          // id from the gateway and mark the row with that (#595). The column is
          // a Razorpay payment id by schema contract — a refund tool keys on it,
          // so a sentinel there would 404 a refund at the worst moment. Null is
          // the honest fallback when the payments list answers without one: the
          // mark still proceeds (the money moved), the column stays a payment id
          // or nothing.
          const recoveredPaymentId = await fetchCapturedPaymentId(keyId, keySecret, order.razorpay_order_id, signal)
          if (!recoveredPaymentId) {
            console.error(`[yatraflow] checkout recovery: no captured payment id on the gateway for order ${order.razorpay_order_id} — marking paid with a null payment id`)
          }
          const mark = await markOrderPaid(serviceKey, order.razorpay_order_id, recoveredPaymentId, signal)
          // The gateway says paid but the row came back refunded: the two
          // disagree, and the ROW is the one the entitlement was revoked against
          // (#355). Granting here would resurrect access a refund deleted —
          // refuse, and name the disagreement rather than assume either side.
          if (mark.state === 'refunded') {
            return json(res, 409, {
              error: `your earlier payment on order ${order.razorpay_order_id} was refunded — the plan is not unlocked; nothing further will be charged`,
              code: 'order_refunded',
            })
          }
        }
        const granted = await claimEntitlement(supabaseUrl, anonKey, token, order.razorpay_order_id, signal)
        if (!granted) {
          return json(res, 503, {
            error: `your earlier payment is confirmed, but the unlock could not be saved just now — no second payment will be taken; try again in a moment or contact support with order ${order.razorpay_order_id}`,
          })
        }
        return json(res, 409, { error: 'already unlocked — your earlier payment was confirmed just now; reload to see the full plan', code: 'already_unlocked' })
      }
      if (gatewayStatus === 'created' || gatewayStatus === 'attempted') {
        payable.push({ order, gatewayStatus })
        continue
      }
      if (gatewayStatus === 'missing') {
        // #1214 — a dead row is ended, then the scan goes on as if it was
        // never live. A young order, or a row that did not end, is 'unknown'.
        const ended = isOldEnoughToEnd(order) ? await endDeadOrder(serviceKey, order, signal) : false
        if (ended) continue
        gatewayStatus = 'unknown'
      }
      if (!unsure) unsure = { order, gatewayStatus }
    }
    // #996 — an unknown probe means money may have moved, so re-serving or
    // minting could charge twice. A capture found later in the scan already won.
    if (unsure) {
      recovering = true
      if (unsure.gatewayStatus === 'unknown') {
        return json(res, 503, {
          error: 'could not verify your earlier attempt — to make sure you are never charged twice, we stopped here; try again in a moment',
        })
      }
      return json(res, 503, {
        error: 'your earlier attempt is in a state we do not recognise — to make sure you are never charged twice, we stopped here; try again in a moment',
      })
    }
    // Spec 3.6, steps 6 to 8. Recovery above ran whatever the listing state, so
    // money already taken settled. New money goes only to a listed guide, and an
    // open order is not served again on an unlisted one.
    if (offer.listed !== true) {
      return json(res, 404, { error: 'this itinerary is not available' })
    }
    // The price comes from the row, never the request. Unpriced ⇒ nothing to buy.
    const price = offer.price_inr
    if (!Number.isInteger(price) || price < 1) {
      return json(res, 403, { error: 'this itinerary is free — fork it instead' })
    }
    // #1095: YatraFlow is the only seller. A creator not on the allowlist has
    // no sale, so this fails closed on a missing or false field.
    if (offer.seller_approved !== true) {
      return json(res, 403, { error: SELLER_NOT_OPEN, code: 'seller_not_approved' })
    }
    // The creator does not buy their own publication.
    if (offer.buyer_is_creator === true) {
      return json(res, 403, { error: 'this is your own publication' })
    }
    const atPrice = payable.filter(p => p.order.amount_inr === price)
    // #594, #999 item 2: more than one payable order, AT ANY PRICE, means the
    // one-pending-order index has not landed, or these rows are older than it.
    // Re-serving one order leaves the other one payable, so the buyer can pay
    // twice. Minting adds a third order. Refuse, and name the ids for the
    // operator. This is the overpayment case the issue asks to show, not to
    // resolve quietly.
    if (payable.length > 1) {
      console.error(`[yatraflow] checkout: ${payable.length} live pending orders for user ${userId} pub ${pubId}: ${payable.map(p => `${p.order.razorpay_order_id} at ${p.order.amount_inr}`).join(', ')}`)
      return json(res, 409, {
        error: 'more than one unfinished payment exists for this plan — nothing further will be charged. If you were charged twice, contact support and quote your receipts.',
        code: 'open_orders_conflict',
      })
    }
    if (atPrice.length === 1) {
      const order = atPrice[0].order
      // Recheck listing and price after the gateway probes above, because a
      // guide can be withdrawn or repriced while probing Razorpay orders.
      const recheck = await fetchCheckoutOffer(supabaseUrl, serviceKey, userId, pubId, signal)
      if (recheck.buyer_found !== true || recheck.buyer_disabled === true) {
        return json(res, 403, { error: 'this account cannot buy right now' })
      }
      if (recheck.seller_approved !== true) {
        return json(res, 403, { error: SELLER_NOT_OPEN, code: 'seller_not_approved' })
      }
      if (recheck.buyer_is_creator === true) {
        return json(res, 403, { error: 'this is your own publication' })
      }
      if (recheck.publication_found !== true || recheck.listed !== true || !Number.isInteger(recheck.price_inr) || recheck.price_inr < 1) {
        return json(res, 410, { error: 'This guide is no longer for sale' })
      }
      if (recheck.price_inr !== order.amount_inr) {
        console.error(`[yatraflow] checkout: price changed with an open order for user ${userId} pub ${pubId}: ${order.razorpay_order_id} at ${order.amount_inr} -> ${recheck.price_inr}`)
        return json(res, 409, {
          error: 'the price of this plan changed while an earlier payment was still open. No payment on it is complete yet. Contact support before you buy again, so you are not charged twice.',
          code: 'price_changed_open_order',
        })
      }
      // RE-SERVE this same order. `created` is still payable. `attempted` means
      // a try did not finish, and Razorpay keeps such an order payable. That is
      // why the gateway does not treat that status as final. Re-serving cannot
      // charge twice: one order has one payment, no matter how many tries the
      // buyer made. A second order creates a second thing to pay (#355). This
      // also stops the orphan pile: an abandoned try left a pending row behind
      // because the retry minted a fresh order (#595).
      return json(res, 200, { orderId: order.razorpay_order_id, keyId, amountPaise: price * 100, currency: 'INR' })
    }
    const stale = payable.filter(p => p.order.amount_inr !== price)
    if (stale.length > 0) {
      console.error(`[yatraflow] checkout: price changed with an open order for user ${userId} pub ${pubId}: ${stale.map(p => `${p.order.razorpay_order_id} at ${p.order.amount_inr}`).join(', ')}`)
      return json(res, 409, {
        error: 'the price of this plan changed while an earlier payment was still open. No payment on it is complete yet. Contact support before you buy again, so you are not charged twice.',
        code: 'price_changed_open_order',
      })
    }
    const receipt = `r${stable(pubId, 8)}${stable(userId, 4)}`
    const razorpayOrderId = await createRazorpayOrder(keyId, keySecret, price * 100, receipt, signal)
    const minted = await createPendingOrder(supabaseUrl, serviceKey, {
      userId,
      pubId,
      razorpayOrderId,
      price,
    }, signal)
    // If the guide was withdrawn, made private, trashed, or repriced before
    // the insert lock ran, create_pending_purchase_order refuses with PT410.
    // The gateway order created above is never returned to the client, so it
    // cannot be paid in Razorpay Checkout and remains unused at the gateway.
    // #594 — lost the mint race: the index refused a second pending row. The
    // gateway order exists but is unreachable from this buyer (the row is what
    // checkout and verify both resolve by), so it can never be paid through the
    // app. Say so instead of handing back an order_id whose row does not exist —
    // that modal would open, and Razorpay would take the money for nothing.
    if (!minted.minted) {
      if (minted.reason === 'not-for-sale') {
        return json(res, 410, { error: 'This guide is no longer for sale' })
      }
      return json(res, 409, {
        error: 'another attempt at this payment just started — nothing was charged. Open the plan again to continue.',
        code: 'checkout_race',
      })
    }
    return json(res, 200, { orderId: razorpayOrderId, keyId, amountPaise: price * 100, currency: 'INR' })
  } catch {
    // A throw inside the recovery branch means money moved and we failed to
    // finish — say that, not "could not start the payment".
    return json(res, 503, recovering
      ? { error: 'your payment is confirmed but recovery failed just now — no second payment will be taken; try again in a moment' }
      : { error: 'could not start the payment' })
  }
}

function safeParse(s) {
  try { return JSON.parse(s) } catch { return undefined }
}

/** FNV-1a base-36 — mirrors lib/payments.ts receiptFor (kept inline because
 *  api functions must not import client code, which pulls in Capacitor). */
function stable(s, chars) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36).padStart(chars, '0').slice(0, chars)
}

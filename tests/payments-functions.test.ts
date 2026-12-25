import { makeRes } from './helpers/makeRes'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { Readable } from 'node:stream'

// Contract tests for the three payments functions. They are plain JS (the
// api/ convention — no client imports), so these exercise them the same way
// tests/share-preview.test.ts exercises api/_i.js: direct handler invocation
// with stubbed fetch and env.

const fetchMock = vi.fn<typeof fetch>()

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

const ENV = {
  SUPABASE_URL: 'https://database.example.test',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  RAZORPAY_KEY_ID: 'rzp_test_key',
  RAZORPAY_KEY_SECRET: 'rzp_secret',
  RAZORPAY_WEBHOOK_SECRET: 'whsec',
}

async function hmacHex(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(payload))
  return Array.from(new Uint8Array(mac)).map(b => b.toString(16).padStart(2, '0')).join('')
}

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v)
  fetchMock.mockReset()
  fetchMock.mockRejectedValue(new Error('Unexpected fetch'))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('POST /api/checkout', () => {
  async function run(body: unknown, authHeader: string | null = 'Bearer session-token', method = 'POST') {
    const res = makeRes()
    const { default: handler } = await import('../api/_checkout.js')
    const req: Record<string, unknown> = { method, body, headers: {} as Record<string, string> }
    if (authHeader) (req.headers as Record<string, string>).authorization = authHeader
    await handler(req, res)
    return res
  }

  // checkout_offer (spec 3.6): the facts checkout decides from. A listed, priced
  // guide by someone else, read for an ordinary buyer.
  const pubRow = {
    publication_found: true, buyer_found: true, buyer_disabled: false, listed: true,
    price_inr: 500, creator_id: 'creator-1', trip_id: 'trip-1', buyer_is_creator: false, seller_approved: true,
  }

  function stubHappyPath() {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders')) return jsonResponse([])
      if (url === 'https://api.razorpay.com/v1/orders') {
        return jsonResponse({ id: 'order_ABC123', amount: 50000, currency: 'INR' })
      }
      if (url.includes('/rest/v1/rpc/create_pending_purchase_order')) return jsonResponse('minted')
      throw new Error(`unexpected fetch ${url}`)
    })
  }

  it('creates an order from the row price (not the request) and records it pending', async () => {
    stubHappyPath()
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(200)
    const payload = JSON.parse(res.body)
    expect(payload.orderId).toBe('order_ABC123')
    expect(payload.amountPaise).toBe(50_000)
    expect(payload.currency).toBe('INR')
    // The order row insert goes through the locking RPC with the server-read price.
    const insertCall = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/rpc/create_pending_purchase_order'))
    const insertBody = JSON.parse(String((insertCall![1] as RequestInit).body))
    expect(insertBody).toEqual({
      p_user_id: 'buyer-1', p_pub_id: 'kerala-trip_1', p_razorpay_order_id: 'order_ABC123', p_expected_price_inr: 500,
    })
    // The gateway call sends paise and INR.
    const gwCall = fetchMock.mock.calls.find(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')
    expect(JSON.parse(String((gwCall![1] as RequestInit).body))).toEqual({ amount: 50_000, currency: 'INR', receipt: expect.any(String), notes: {} })
  })

  it('verifies the caller JWT and never trusts a client-supplied user id', async () => {
    stubHappyPath()
    await run({ pubId: 'kerala-trip_1', userId: 'spoofed-user' })
    const authCall = fetchMock.mock.calls.find(c => String(c[0]).includes('/auth/v1/user'))
    expect(authCall?.[1]).toMatchObject({
      headers: { authorization: 'Bearer session-token' },
      redirect: 'error',
    })
    const insertCall = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/rpc/create_pending_purchase_order'))
    expect(JSON.parse(String((insertCall![1] as RequestInit).body)).p_user_id).toBe('buyer-1')
  })

  it('uses the configured Supabase auth path for a local deployment', async () => {
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:54321/supabase/')
    stubHappyPath()
    expect((await run({ pubId: 'kerala-trip_1' })).statusCode).toBe(200)
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://127.0.0.1:54321/supabase/auth/v1/user')
  })

  it('checks the offer and access together after auth, before the live order scan', async () => {
    const offer = Promise.withResolvers<Response>()
    const access = Promise.withResolvers<Response>()
    const seen: string[] = []
    fetchMock.mockImplementation(async input => {
      const path = new URL(String(input)).pathname
      seen.push(path)
      if (path === '/auth/v1/user') return jsonResponse({ id: 'buyer-1' })
      if (path.endsWith('/checkout_offer')) return offer.promise
      if (path.endsWith('/entitlements')) return access.promise
      throw new Error('unexpected order read')
    })
    const attempt = run({ pubId: 'kerala-trip_1' })
    await vi.waitFor(() => expect(seen).toHaveLength(3))
    expect(seen).toEqual(['/auth/v1/user', '/rest/v1/rpc/checkout_offer', '/rest/v1/entitlements'])
    expect(new Set(fetchMock.mock.calls.map(([, init]) => init?.signal)).size).toBe(1)
    access.resolve(jsonResponse([{ id: 'e1' }]))
    offer.resolve(jsonResponse({ ...pubRow, buyer_disabled: true }))
    expect((await attempt).statusCode).toBe(403)
    expect(seen).toHaveLength(3)
  })

  it.each(['entitlements', 'purchase_orders'])('refuses a malformed %s response before the gateway', async table => {
    fetchMock.mockImplementation(async input => {
      const path = new URL(String(input)).pathname
      if (path === '/auth/v1/user') return jsonResponse({ id: 'buyer-1' })
      if (path.endsWith('/checkout_offer')) return jsonResponse(pubRow)
      if (path.endsWith('/' + table)) return jsonResponse({ unexpected: true })
      if (path.endsWith('/entitlements')) return jsonResponse([])
      throw new Error('unexpected fetch')
    })
    expect((await run({ pubId: 'kerala-trip_1' })).statusCode).toBe(503)
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('razorpay.com'))).toBe(false)
  })

  it('hands only the winning tab a payable order when concurrent inserts race', async () => {
    let minted: string | undefined
    let issued = 0
    const both = Promise.withResolvers<void>()
    fetchMock.mockImplementation(async (input, init) => {
      const path = new URL(String(input)).pathname
      if (path === '/auth/v1/user') return jsonResponse({ id: 'buyer-1' })
      if (path.endsWith('/checkout_offer')) return jsonResponse(pubRow)
      if (path.endsWith('/entitlements') || path.endsWith('/purchase_orders')) return jsonResponse([])
      if (path === '/v1/orders') {
        const id = 'order_' + ++issued
        if (issued === 2) both.resolve()
        await both.promise
        return jsonResponse({ id })
      }
      if (path.endsWith('/create_pending_purchase_order')) {
        if (minted) return jsonResponse({ code: '23505' }, 409)
        minted = JSON.parse(String(init?.body)).p_razorpay_order_id
        return jsonResponse('minted')
      }
      throw new Error('unexpected fetch')
    })
    const attempts = await Promise.all([run({ pubId: 'kerala-trip_1' }), run({ pubId: 'kerala-trip_1' })])
    expect(attempts.map(r => r.statusCode).sort()).toEqual([200, 409])
    expect(minted).toBeTruthy()
    expect(attempts.flatMap(r => JSON.parse(r.body).orderId ?? [])).toEqual([minted])
  })

  it.each([
    ['GET', 405],
  ])('%s is refused', async (method, status) => {
    const res = await run({}, null, method)
    expect(res.statusCode).toBe(status)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['missing config', () => { delete (process.env as Record<string, string | undefined>).RAZORPAY_KEY_ID }],
    ['empty env value', () => { vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '') }],
  ])('returns 503 when %s', async (_name, breakEnv) => {
    breakEnv()
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(503)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['no body', undefined],
    ['bad pubId type', { pubId: 42 }],
    ['bad pubId shape', { pubId: 'two words' }],
  ])('returns 400 for %s', async (_name, body) => {
    const res = await run(body)
    expect(res.statusCode).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns 401 without a bearer token and 401 for a dead session', async () => {
    expect((await run({ pubId: 'kerala-trip_1' }, null)).statusCode).toBe(401)
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/v1/user')) return new Response('denied', { status: 401 })
      throw new Error('unexpected')
    })
    expect((await run({ pubId: 'kerala-trip_1' })).statusCode).toBe(401)
  })

  it('returns 404 for an unknown publication', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (String(input).includes('/rest/v1/rpc/checkout_offer')) return jsonResponse({ ...pubRow, publication_found: false })
      throw new Error('unexpected')
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(404)
  })

  it.each([
    ['an unpriced publication (spec 3.6, step 7)', { price_inr: null }],
    ['the creator buying their own plan (step 8)', { buyer_is_creator: true }],
    ['a disabled buyer (step 2)', { buyer_disabled: true }],
    ['a buyer with no profile (step 2)', { buyer_found: false }],
  ])('returns 403 for %s', async (_name, patch) => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (String(input).includes('/rest/v1/rpc/checkout_offer')) return jsonResponse({ ...pubRow, ...patch })
      // Steps 4 and 5 run before the price and own checks (spec 3.6): no
      // entitlement and no live order, so they fall through to step 7 or 8.
      if (String(input).includes('/rest/v1/entitlements')) return jsonResponse([])
      if (String(input).includes('status=in.(pending,paid)')) return jsonResponse([])
      throw new Error('unexpected')
    })
    expect((await run({ pubId: 'kerala-trip_1' })).statusCode).toBe(403)
  })

  it.each([
    ['a creator who is not on the seller allowlist', { seller_approved: false }],
    ['an offer with no seller_approved field (fails closed)', { seller_approved: undefined }],
    ['a seller_approved value that is not the boolean true', { seller_approved: 'true' }],
  ])('refuses the order for %s (#1095)', async (_name, patch) => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse({ ...pubRow, ...patch })
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('status=in.(pending,paid)')) return jsonResponse([])
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(403)
    expect(JSON.parse(res.body)).toEqual({ error: 'This plan is not for sale yet.', code: 'seller_not_approved' })
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
  })

  it('refuses a new order on an unlisted guide: private, trashed or unpublished (spec 3.6, step 6)', async () => {
    // publication_is_listed is false for a private trip, a trashed trip and an
    // unpublished guide alike, so one refusal covers all three.
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse({ ...pubRow, listed: false })
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('status=in.(pending,paid)')) return jsonResponse([])
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(404)
    expect(JSON.parse(res.body)).toEqual({ error: 'this itinerary is not available' })
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
  })

  it('does not serve an open order again on an unlisted guide (spec 3.6, step 6)', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse({ ...pubRow, listed: false })
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('status=in.(pending,paid)')) {
        return jsonResponse([{ razorpay_order_id: 'order_OPEN', amount_inr: 500, status: 'pending' }])
      }
      if (url.startsWith('https://api.razorpay.com/v1/orders/order_OPEN')) {
        return jsonResponse({ id: 'order_OPEN', status: 'created' })
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(404)
    expect(res.body).not.toContain('order_OPEN')
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
  })

  it('a captured order on an unlisted guide still recovers: money that moved always settles (spec 3.6, step 5)', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse({ ...pubRow, listed: false })
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('status=in.(pending,paid)')) {
        return jsonResponse([{ razorpay_order_id: 'order_PAID', amount_inr: 500, status: 'paid' }])
      }
      if (url.includes('/rpc/claim_paid_order')) return jsonResponse(true)
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(409)
    expect(JSON.parse(res.body).code).toBe('already_unlocked')
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rpc/claim_paid_order'))).toBe(true)
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
  })

  it('returns 409 when an entitlement already exists', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (String(input).includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (String(input).includes('/rest/v1/entitlements')) return jsonResponse([{ id: 'e1' }])
      throw new Error('unexpected')
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(409)
    expect(JSON.parse(res.body).code).toBe('already_unlocked')
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
  })

  it('returns 503 when the gateway order fails', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (String(input).includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (String(input).includes('/rest/v1/entitlements')) return jsonResponse([])
      if (String(input) === 'https://api.razorpay.com/v1/orders') return new Response('denied', { status: 401 })
      throw new Error('unexpected')
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(503)
  })

  it('re-serves an existing pending order instead of minting another', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      // fetchLatestOrder: the newest row for buyer+pub, any status.
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_EXISTING', amount_inr: 500, status: 'pending' }])
      }
      // The gateway-status check for the pending order (still payable).
      if (url === 'https://api.razorpay.com/v1/orders/order_EXISTING') return jsonResponse({ id: 'order_EXISTING', status: 'created' })
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).orderId).toBe('order_EXISTING')
    // No NEW gateway order, no new row — the orphan-pending guard held.
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders' || String(c[0]).startsWith('https://api.razorpay.com/v1/orders?'))).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
  })

  it('SELF-HEALS a captured-but-ungranted order: marks paid, grants, and tells the buyer to reload', async () => {
    // The live incident: verify failed after a capture, the local row stayed
    // pending, and re-opening checkout hit Razorpay's opaque "Uh! oh!" —
    // because the modal refuses an already-paid order.
    const grantCalls: Array<{ url: string; body: unknown }> = []
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_PAID', amount_inr: 500, status: 'pending' }])
      }
      if (url === 'https://api.razorpay.com/v1/orders/order_PAID') return jsonResponse({ id: 'order_PAID', status: 'paid' })
      if (url.includes('/rest/v1/purchase_orders') && (init.method) === 'PATCH') return jsonResponse([{ id: 'order-row', status: 'paid' }])
      if (url.includes('/rpc/claim_paid_order')) { grantCalls.push({ url, body: JSON.parse(String(init.body)) }); return jsonResponse('ent-uuid') }
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(409)
    const body = JSON.parse(res.body)
    expect(body.code).toBe('already_unlocked')
    expect(body.error).toContain('already unlocked')
    expect(body.error).toContain('reload')
    // The order was marked paid and the claim rode the BUYER's JWT.
    const patch = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'PATCH')
    expect(JSON.parse(String((patch![1] as RequestInit).body)).status).toBe('paid')
    expect(grantCalls).toHaveLength(1)
    expect((grantCalls[0]!.body as Record<string, string>).p_razorpay_order_id).toBe('order_PAID')
  })

  it('SELF-HEAL claim failure is a 503 that promises no second charge — never a fresh order', async () => {
    // The double-charge hole: grant fails after the money moved → the next
    // click must NOT mint a new Razorpay order for an already-paid payment.
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_PAID', amount_inr: 500, status: 'pending' }])
      }
      if (url === 'https://api.razorpay.com/v1/orders/order_PAID') return jsonResponse({ id: 'order_PAID', status: 'paid' })
      if (url.includes('/rest/v1/purchase_orders') && (init.method) === 'PATCH') return jsonResponse([{ id: 'order-row', status: 'paid' }])
      if (url.includes('/rpc/claim_paid_order')) return new Response('RPC refused', { status: 403 })
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(503)
    const body = JSON.parse(res.body)
    expect(body.error).toContain('no second payment will be taken')
    expect(body.error).toContain('order_PAID')
    // NO new gateway order was minted — the double charge cannot happen.
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
  })

  it('refuses to grant a captured order whose local row was refunded (#999)', async () => {
    let claimCalls = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_REFUNDED', amount_inr: 500, status: 'pending' }])
      }
      if (url === 'https://api.razorpay.com/v1/orders/order_REFUNDED/payments') {
        return jsonResponse({ count: 1, items: [{ id: 'pay_REFUNDED', status: 'captured' }] })
      }
      if (url === 'https://api.razorpay.com/v1/orders/order_REFUNDED') return jsonResponse({ id: 'order_REFUNDED', status: 'paid' })
      if (url.includes('/rest/v1/purchase_orders') && init.method === 'PATCH') return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=status')) return jsonResponse([{ status: 'failed' }])
      if (url.includes('/rpc/claim_paid_order')) { claimCalls += 1; return jsonResponse('ent-uuid') }
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(409)
    const body = JSON.parse(res.body)
    expect(body.code).toBe('order_refunded')
    expect(body.error).toContain('refunded')
    expect(body.error).toContain('order_REFUNDED')
    expect(claimCalls).toBe(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
  })

  it('an already-paid local row re-grants directly (no gateway probe) and stays un-minted on failure', async () => {
    // The stranded-row state: markOrderPaid succeeded but the grant failed,
    // so the row is 'paid' with no entitlement. The next click must recover
    // WITHOUT probing the gateway again and WITHOUT minting a fresh order —
    // this is the exact shape of the live stranded order_TdRPJoZWZ1IMcP.
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      // fetchLatestOrder: NO status=eq.pending filter — any status.
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_STRANDED', amount_inr: 500, status: 'paid' }])
      }
      if (url.includes('/rpc/claim_paid_order')) return new Response('RPC refused', { status: 403 })
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(503)
    // No gateway probe for a row that already says paid, no PATCH, no mint.
    expect(fetchMock.mock.calls.filter(c => String(c[0]).startsWith('https://api.razorpay.com/v1/orders/order_'))).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'PATCH')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
  })

  it('RE-SERVES an attempted order instead of minting another — no orphan per retry (#355)', async () => {
    // This pin used to assert the opposite ("mints a fresh order when the
    // pending one is not payable at the gateway (attempted)"), and it was
    // pinning the DEFECT: an order whose payment attempt started and did not
    // complete is still PAYABLE at Razorpay — that is why 'attempted' is not a
    // terminal status — so the old behaviour left a permanent pending row behind
    // on every abandoned attempt, and put a second payable order in front of a
    // buyer who may already have one.
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_ATTEMPTED', amount_inr: 500, status: 'pending' }])
      }
      if (url === 'https://api.razorpay.com/v1/orders/order_ATTEMPTED') return jsonResponse({ id: 'order_ATTEMPTED', status: 'attempted' })
      if (url === 'https://api.razorpay.com/v1/orders') return jsonResponse({ id: 'order_FRESH' })
      if (url.includes('/rest/v1/purchase_orders')) return jsonResponse(null, 201)
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).orderId).toBe('order_ATTEMPTED')
    // The orphan-pile fix, stated as the absences it is: no second gateway order
    // was created and no second row was written.
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
  })

  it('REFUSES an unrecognised gateway status rather than minting or re-serving (#355)', async () => {
    // The set of Razorpay order statuses is not ours to assume. Re-serving a row
    // we cannot vouch for could hand the buyer an order the modal will not
    // accept; minting could double-charge. Both are worse than saying so.
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_WEIRD', amount_inr: 500, status: 'pending' }])
      }
      if (url === 'https://api.razorpay.com/v1/orders/order_WEIRD') return jsonResponse({ id: 'order_WEIRD', status: 'expired' })
      if (url === 'https://api.razorpay.com/v1/orders') return jsonResponse({ id: 'order_FRESH' })
      if (url.includes('/rest/v1/purchase_orders')) return jsonResponse(null, 201)
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(503)
    expect(JSON.parse(res.body).error).toContain('never charged twice')
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
  })

  it('an UNVERIFIABLE earlier attempt is a 503 that never mints — the double-charge window stays shut (M1)', async () => {
    // The gateway probe failed (5xx/auth/network): we cannot know whether the
    // pending order was paid. Minting here would double-charge a buyer whose
    // earlier payment captured. The response must refuse and say so.
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
        return jsonResponse([{ razorpay_order_id: 'order_MAYBEPAID', amount_inr: 500, status: 'pending' }])
      }
      if (url === 'https://api.razorpay.com/v1/orders/order_MAYBEPAID') return new Response('gateway down', { status: 500 })
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run({ pubId: 'kerala-trip_1' })
    expect(res.statusCode).toBe(503)
    expect(JSON.parse(res.body).error).toContain('never charged twice')
    // No fresh gateway order, no new row.
    expect(fetchMock.mock.calls.filter(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toHaveLength(0)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
  })

  const liveRow = (id: string, status: string, amount = 500) => ({
    razorpay_order_id: id, amount_inr: amount, status,
  })
  function stubLiveOrders(rows: unknown[], gateway: Record<string, string>, payments: Record<string, unknown> = {}, failing: string[] = []) {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      const method = (init.method ?? 'GET') as string
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
      if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
      // The recovery tail: mark the captured row paid, then grant through the
      // buyer-scoped RPC. Both are what a real recovery calls, so the stub
      // carries them rather than the test asserting on a 503 short-circuit.
      if (url.includes('/rpc/claim_paid_order')) return jsonResponse('ent-uuid')
      if (url.includes('/rest/v1/purchase_orders') && method === 'PATCH') return jsonResponse([{ id: 'o', razorpay_order_id: 'x', status: 'paid' }])
      if (url.includes('/rest/v1/rpc/create_pending_purchase_order')) return jsonResponse('minted')
      if (url.includes('/rest/v1/purchase_orders') && method === 'GET') return jsonResponse(rows)
      // #595 — the payments-list probe the recovery makes before marking:
      // keyed by order id, answered with the gateway's own items shape.
      if (url.includes('/v1/orders/') && url.endsWith('/payments')) {
        const id = decodeURIComponent(url.split('/v1/orders/')[1]!.replace(/\/payments$/, ''))
        return jsonResponse({ count: 1, items: payments[id] ?? [] })
      }
      // Gateway order STATUS probes come before the create call: the create URL
      // is an exact match, so the prefix branch must not be shadowed by it.
      if (url.includes('api.razorpay.com/v1/orders/')) {
        const id = decodeURIComponent(url.split('/v1/orders/')[1]!)
        if (failing.includes(id)) return jsonResponse({}, 500)
        return jsonResponse({ id, status: gateway[id] ?? 'created' })
      }
      if (url === 'https://api.razorpay.com/v1/orders') return jsonResponse({ id: 'order_NEW', amount: 50000, currency: 'INR' })
      throw new Error(`unexpected fetch ${url}`)
    })
  }

  describe('#594 — every live order is read, oldest capture first', () => {
    it('reads every live row, not just the newest', async () => {
      stubLiveOrders([liveRow('order_OLD', 'pending'), liveRow('order_NEW1', 'pending')], { order_OLD: 'created', order_NEW1: 'created' })
      await run({ pubId: 'kerala-trip_1' })
      const reads = fetchMock.mock.calls.filter(c => String(c[0]).includes('status=in.(pending,paid)'))
      expect(reads.length).toBe(1)
      // The old `limit=1` read shape is gone — no read asks for one row.
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/purchase_orders') && String(c[0]).includes('limit=1') && String(c[0]).includes('created_at'))).toBe(false)
    })
    it('a CAPTURED OLDER order is recovered before the newer pending one is re-served', async () => {
      // The bug's exact shape: newest-first would re-serve order_NEW1 and never
      // notice that order_OLD already took the money.
      stubLiveOrders([liveRow('order_NEW1', 'pending'), liveRow('order_OLD', 'pending')], {
        order_OLD: 'paid', order_NEW1: 'created',
      }, {
        order_OLD: [{ id: 'pay_REAL_554', status: 'captured' }],
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      // Recovered: the grant is finished on the OLD order, and NO fresh modal is
      // handed back (a 200 with orderId would be a second payable thing).
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('already_unlocked')
      expect(JSON.parse(res.body).error).toMatch(/earlier payment was confirmed/)
      expect(JSON.parse(res.body).orderId).toBeUndefined()
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
      // The OLDER row is the one that was probed and recovered — with a
      // newest-only read, order_OLD is never asked about at all.
      const probes = fetchMock.mock.calls.map(c => String(c[0])).filter(u => u.includes('api.razorpay.com/v1/orders/'))
      expect(probes.some(u => u.includes('order_OLD'))).toBe(true)
      // …and once the older capture is found the scan RECOVERS there and stops —
      // the newer row is never re-served, which is the whole point.
      expect(probes.some(u => u.includes('order_NEW1'))).toBe(false)
    })

    it('the mark carries the REAL gateway payment id, never a sentinel (#595)', async () => {
      // `razorpay_payment_id` is a Razorpay PAYMENT id by schema contract — a
      // future refund tool calls the refund API keyed by it, so the sentinel the
      // recovery used to write would 404 a refund at the worst moment.
      stubLiveOrders([liveRow('order_OLD', 'pending')], { order_OLD: 'paid' }, {
        order_OLD: [{ id: 'pay_REAL_554', status: 'captured' }],
      })
      await run({ pubId: 'kerala-trip_1' })
      const patch = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'PATCH')
      expect(patch).toBeTruthy()
      expect(JSON.parse(String((patch![1] as RequestInit).body)).razorpay_payment_id).toBe('pay_REAL_554')
    })

    it('a payments list without a captured entry marks with NULL and still recovers (#595)', async () => {
      // The money moved (the gateway says paid), so the grant must proceed —
      // but the column's contract is "a Razorpay payment id or nothing", so the
      // fallback is null, never an invented string.
      stubLiveOrders([liveRow('order_OLD', 'pending')], { order_OLD: 'paid' }, {
        order_OLD: [],
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('already_unlocked')
      expect(JSON.parse(res.body).error).toMatch(/earlier payment was confirmed/)
      const patch = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'PATCH')
      expect(JSON.parse(String((patch![1] as RequestInit).body)).razorpay_payment_id).toBeNull()
    })
    it('refuses a payable current-price order beside a payable old-price order (#999 item 2)', async () => {
      // Only rows from before the one-pending-order index can have this shape.
      // Re-serving order_NEW1 would leave order_OLDPRICE payable, so the buyer
      // could pay twice. Nothing is re-served or minted, and the log names both.
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
      stubLiveOrders([liveRow('order_NEW1', 'pending'), liveRow('order_OLDPRICE', 'pending', 400)], {
        order_NEW1: 'created', order_OLDPRICE: 'created',
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      const body = JSON.parse(res.body)
      expect(body.code).toBe('open_orders_conflict')
      expect(body.orderId).toBeUndefined()
      expect(errors.mock.calls.some(c => /order_OLDPRICE at 400/.test(String(c[0])) && /order_NEW1 at 500/.test(String(c[0])))).toBe(true)
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
      errors.mockRestore()
    })
    it('two live pending orders at the current price refuse rather than mint or re-serve', async () => {
      // The overpayment case the issue asks to surface: both rows say payable,
      // so handing back either one risks a second capture on a plan whose money
      // may already have moved. Nothing is minted, and the operator gets the ids.
      stubLiveOrders([liveRow('order_A', 'pending'), liveRow('order_B', 'pending')], {
        order_A: 'created', order_B: 'created',
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('open_orders_conflict')
      expect(JSON.parse(res.body).error).toMatch(/more than one unfinished payment/)
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
    })
    it('a lost mint race (the index refuses the row) is a 409, never a dead order id', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input)
        if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
        if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
        if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
        if (url.includes('/rest/v1/purchase_orders') && (init.method ?? 'GET') === 'GET') return jsonResponse([])
        if (url.includes('/rest/v1/rpc/create_pending_purchase_order')) return jsonResponse({ code: '23505', message: 'duplicate key' }, 409)
        if (url === 'https://api.razorpay.com/v1/orders') return jsonResponse({ id: 'order_RACED', amount: 50000, currency: 'INR' })
        throw new Error(`unexpected fetch ${url}`)
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('checkout_race')
      // Never hand back an order_id whose row does not exist — that modal opens
      // and Razorpay takes money for a payment the app can never resolve.
      expect(JSON.parse(res.body).orderId).toBeUndefined()
      expect(JSON.parse(res.body).error).toMatch(/nothing was charged/)
    })
    it('returns "This guide is no longer for sale" and no gateway order when the insert recheck fails (PT410)', async () => {
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input)
        if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
        if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
        if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
        if (url.includes('/rest/v1/purchase_orders') && (init.method ?? 'GET') === 'GET') return jsonResponse([])
        if (url === 'https://api.razorpay.com/v1/orders') return jsonResponse({ id: 'order_WITHDRAWN', amount: 50000, currency: 'INR' })
        if (url.includes('/rest/v1/rpc/create_pending_purchase_order')) {
          return jsonResponse({ code: 'PT410', message: 'This guide is no longer for sale.' }, 400)
        }
        throw new Error(`unexpected fetch ${url}`)
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(410)
      const body = JSON.parse(res.body)
      expect(body.error).toBe('This guide is no longer for sale')
      expect(body.orderId).toBeUndefined()
      expect(res.body).not.toContain('order_WITHDRAWN')
    })
    it('rechecks the listing before reusing an existing pending order', async () => {
      let offerReads = 0
      fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
        if (url.includes('/rest/v1/rpc/checkout_offer')) {
          offerReads += 1
          return jsonResponse(offerReads === 1 ? pubRow : { ...pubRow, listed: false })
        }
        if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
        if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
          return jsonResponse([{ razorpay_order_id: 'order_EXISTING', amount_inr: 500, status: 'pending' }])
        }
        if (url === 'https://api.razorpay.com/v1/orders/order_EXISTING') {
          return jsonResponse({ id: 'order_EXISTING', status: 'created' })
        }
        throw new Error(`unexpected fetch ${url}`)
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(offerReads).toBe(2)
      expect(res.statusCode).toBe(410)
      const body = JSON.parse(res.body)
      expect(body.error).toBe('This guide is no longer for sale')
      expect(body.orderId).toBeUndefined()
      expect(res.body).not.toContain('order_EXISTING')
    })
    it('refuses to reuse an existing order if the seller left the allowlist during the gateway probe (#1095)', async () => {
      let offerReads = 0
      fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
        if (url.includes('/rest/v1/rpc/checkout_offer')) {
          offerReads += 1
          return jsonResponse(offerReads === 1 ? pubRow : { ...pubRow, seller_approved: false })
        }
        if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
        if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
          return jsonResponse([{ razorpay_order_id: 'order_EXISTING', amount_inr: 500, status: 'pending' }])
        }
        if (url === 'https://api.razorpay.com/v1/orders/order_EXISTING') {
          return jsonResponse({ id: 'order_EXISTING', status: 'created' })
        }
        throw new Error(`unexpected fetch ${url}`)
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(offerReads).toBe(2)
      expect(res.statusCode).toBe(403)
      const body = JSON.parse(res.body)
      expect(body.code).toBe('seller_not_approved')
      expect(body.orderId).toBeUndefined()
      expect(res.body).not.toContain('order_EXISTING')
    })
    it('refuses to reuse an existing order if the price dropped during the gateway probe', async () => {
      let offerReads = 0
      fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
        if (url.includes('/rest/v1/rpc/checkout_offer')) {
          offerReads += 1
          return jsonResponse(offerReads === 1 ? pubRow : { ...pubRow, price_inr: 399 })
        }
        if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
        if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
          return jsonResponse([{ razorpay_order_id: 'order_EXISTING', amount_inr: 500, status: 'pending' }])
        }
        if (url === 'https://api.razorpay.com/v1/orders/order_EXISTING') {
          return jsonResponse({ id: 'order_EXISTING', status: 'created' })
        }
        throw new Error(`unexpected fetch ${url}`)
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(offerReads).toBe(2)
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('price_changed_open_order')
      expect(JSON.parse(res.body).orderId).toBeUndefined()
    })
    it('re-serves an existing order at its old lower price if the price rose during the probe (#999 item 5)', async () => {
      let offerReads = 0
      fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
        if (url.includes('/rest/v1/rpc/checkout_offer')) {
          offerReads += 1
          return jsonResponse(offerReads === 1 ? pubRow : { ...pubRow, price_inr: 699 })
        }
        if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
        if (url.includes('/rest/v1/purchase_orders') && url.includes('select=razorpay_order_id')) {
          return jsonResponse([{ razorpay_order_id: 'order_EXISTING', amount_inr: 500, status: 'pending' }])
        }
        if (url === 'https://api.razorpay.com/v1/orders/order_EXISTING') {
          return jsonResponse({ id: 'order_EXISTING', status: 'created' })
        }
        throw new Error(`unexpected fetch ${url}`)
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(offerReads).toBe(2)
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.body)).toMatchObject({
        orderId: 'order_EXISTING',
        amountPaise: 50000,
        currency: 'INR',
        code: 'open_order_old_price',
        pricePaise: 69900,
      })
    })
    it('failed rows are not live: they never enter the scan', async () => {
      stubLiveOrders([], {})
      await run({ pubId: 'kerala-trip_1' })
      // The scan query excludes `failed` server-side.
      const scanUrl = fetchMock.mock.calls.find(c => String(c[0]).includes('status=in.(pending,paid)'))![0] as string
      expect(scanUrl).toContain('status=in.(pending,paid)')
      expect(scanUrl).not.toContain('status=neq.failed')
    })
  })

  describe('#996 — a price change never hides a payment', () => {
    it('recovers a captured old-price order instead of minting a new one', async () => {
      stubLiveOrders([liveRow('order_OLD', 'pending', 300)], { order_OLD: 'paid' }, {
        order_OLD: [{ id: 'pay_OLD', status: 'captured' }],
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('already_unlocked')
      expect(JSON.parse(res.body).error).toMatch(/earlier payment was confirmed/)
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
      const patch = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'PATCH')
      expect(patch).toBeTruthy()
      expect(JSON.parse(String((patch![1] as RequestInit).body)).razorpay_payment_id).toBe('pay_OLD')
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rpc/claim_paid_order'))).toBe(true)
    })

    it('recovers a paid old-price row without probing the gateway for it', async () => {
      stubLiveOrders([liveRow('order_OLDPAID', 'paid', 300)], {}, {})
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('api.razorpay.com/v1/orders/order_OLDPAID'))).toBe(false)
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rpc/claim_paid_order'))).toBe(true)
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('already_unlocked')
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
    })

    it('re-serves a lower old-price open order at its own amount instead of minting (#999 item 5)', async () => {
      stubLiveOrders([liveRow('order_OLD', 'pending', 300)], { order_OLD: 'created' })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.body)).toMatchObject({
        orderId: 'order_OLD',
        amountPaise: 30000,
        currency: 'INR',
        code: 'open_order_old_price',
        pricePaise: 50000,
      })
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toBe(false)
    })

    it('refuses a higher old-price open order so the buyer is not overcharged (#999 item 5)', async () => {
      stubLiveOrders([liveRow('order_HIGH', 'pending', 700)], { order_HIGH: 'created' })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('price_changed_open_order')
      expect(JSON.parse(res.body).error).toMatch(/price of this plan changed/)
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'POST')).toBe(false)
    })

    it('recovers an older capture before probing the newer current-price order', async () => {
      stubLiveOrders([liveRow('order_NEW1', 'pending'), liveRow('order_OLD', 'pending', 300)], {
        order_OLD: 'paid', order_NEW1: 'created',
      }, {
        order_OLD: [{ id: 'pay_OLD', status: 'captured' }],
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('already_unlocked')
      expect(JSON.parse(res.body).error).toMatch(/earlier payment was confirmed/)
      const probes = fetchMock.mock.calls.map(c => String(c[0])).filter(u => u.includes('api.razorpay.com/v1/orders/'))
      expect(probes.some(u => u.includes('order_OLD'))).toBe(true)
      expect(probes.some(u => u.includes('order_NEW1'))).toBe(false)
    })

    it('stops with a 503 when an old-price probe fails', async () => {
      stubLiveOrders([liveRow('order_OLD', 'pending', 300)], { order_OLD: 'created' }, {}, ['order_OLD'])
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(503)
      expect(JSON.parse(res.body).error).toMatch(/could not verify your earlier attempt/)
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
    })

    it('stops with a 503 when an older probe is unknown even if a newer order is payable', async () => {
      stubLiveOrders([liveRow('order_NEW1', 'pending'), liveRow('order_OLD', 'pending', 300)], {
        order_NEW1: 'created',
      }, {}, ['order_OLD'])
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(503)
      expect(JSON.parse(res.body).error).toMatch(/could not verify your earlier attempt/)
      expect(res.body).not.toContain('order_NEW1')
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/rpc/create_pending_purchase_order'))).toBe(false)
    })

    it('recovers a newer capture when an older probe is unknown', async () => {
      stubLiveOrders([liveRow('order_NEW1', 'pending'), liveRow('order_OLD', 'pending', 300)], {
        order_NEW1: 'paid',
      }, {
        order_NEW1: [{ id: 'pay_NEW1', status: 'captured' }],
      }, ['order_OLD'])
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      const body = JSON.parse(res.body)
      expect(body.code).toBe('already_unlocked')
      expect(body.error).toMatch(/earlier payment was confirmed/)
      const patch = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'PATCH')
      expect(patch).toBeTruthy()
      expect(JSON.parse(String((patch![1] as RequestInit).body)).razorpay_payment_id).toBe('pay_NEW1')
      const claim = fetchMock.mock.calls.find(c => String(c[0]).includes('/rpc/claim_paid_order'))
      expect(claim).toBeTruthy()
      expect(JSON.parse(String((claim![1] as RequestInit).body)).p_razorpay_order_id).toBe('order_NEW1')
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
    })

    it('refuses to re-serve the current-price order while an old-price order is payable (#999 item 2)', async () => {
      stubLiveOrders([liveRow('order_NEW1', 'pending'), liveRow('order_OLD', 'pending', 300)], {
        order_NEW1: 'created', order_OLD: 'created',
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('open_orders_conflict')
      expect(JSON.parse(res.body).orderId).toBeUndefined()
      expect(fetchMock.mock.calls.some(c => String(c[0]) === 'https://api.razorpay.com/v1/orders')).toBe(false)
    })

    it('names the later live orders it did not probe when it recovers a paid order (#999 item 1)', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
      stubLiveOrders([liveRow('order_NEW1', 'pending'), liveRow('order_OLD', 'pending', 300)], {
        order_OLD: 'paid', order_NEW1: 'created',
      }, {
        order_OLD: [{ id: 'pay_OLD', status: 'captured' }],
      })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(409)
      expect(JSON.parse(res.body).code).toBe('already_unlocked')
      expect(errors.mock.calls.some(c => /order order_OLD is paid; 1 later live order\(s\) not probed/.test(String(c[0])) && /order_NEW1 \(pending\)/.test(String(c[0])))).toBe(true)
      // Still no probe of the newer order: the log costs no gateway call.
      expect(fetchMock.mock.calls.some(c => String(c[0]).includes('api.razorpay.com/v1/orders/order_NEW1'))).toBe(false)
      errors.mockRestore()
    })
  })

  describe('#1214 — an order the gateway has never seen is dead', () => {
    // Razorpay's documented answer for an id that this key pair did not
    // create: status 400, this code and this description. A row from before a
    // test/live key change gets it on every checkout. The same 400 also
    // carries a bad key and an order older than 180 days. So the description
    // is the test, and the status alone proves nothing.
    const NOT_FOUND = {
      error: { code: 'BAD_REQUEST_ERROR', description: 'The id provided does not exist' },
    }
    const TWO_DAYS_AGO = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
    const deadRow = (createdAt: string = TWO_DAYS_AGO, amount = 500) => ({
      razorpay_order_id: 'order_DEAD', amount_inr: amount, status: 'pending', created_at: createdAt,
    })

    type Wire = {
      rows?: unknown[]
      answer?: () => Response
      end?: () => Response
      readBack?: () => Response
    }
    /** `answer` is what the gateway says about the dead order. `end` is the
     *  answer to the write that ends the row. `readBack` answers the read
     *  that follows a write which matched nothing. */
    function stubDeadOrder(wire: Wire = {}) {
      const rows = wire.rows ?? [deadRow()]
      const answer = wire.answer ?? (() => jsonResponse(NOT_FOUND, 400))
      const end = wire.end ?? (() => jsonResponse([{ id: 'dead', status: 'failed' }]))
      const readBack = wire.readBack ?? (() => jsonResponse([{ status: 'failed' }]))
      fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input)
        const method = (init.method ?? 'GET') as string
        if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
        if (url.includes('/rest/v1/rpc/checkout_offer')) return jsonResponse(pubRow)
        if (url.includes('/rest/v1/entitlements')) return jsonResponse([])
        if (url.includes('/rest/v1/purchase_orders') && method === 'PATCH') return end()
        if (url.includes('/rest/v1/purchase_orders') && url.includes('select=status')) return readBack()
        if (url.includes('/rest/v1/purchase_orders') && method === 'GET') return jsonResponse(rows)
        if (url.includes('/rpc/claim_paid_order')) return jsonResponse('ent-uuid')
        if (url.includes('/rest/v1/rpc/create_pending_purchase_order')) return jsonResponse('minted')
        if (url === 'https://api.razorpay.com/v1/orders/order_DEAD') return answer()
        // Every other live order is still payable at the gateway.
        if (url.includes('api.razorpay.com/v1/orders/')) return jsonResponse({ id: 'order_NEW1', status: 'created' })
        if (url === 'https://api.razorpay.com/v1/orders') return jsonResponse({ id: 'order_FRESH', amount: 50000, currency: 'INR' })
        throw new Error(`unexpected fetch ${method} ${url}`)
      })
    }

    const sent = () => fetchMock.mock.calls.map(c => ({ url: String(c[0]), init: c[1] as RequestInit | undefined }))
    const mints = () => sent().filter(c => c.url === 'https://api.razorpay.com/v1/orders')
    const endWrites = () => sent().filter(c => c.url.includes('/rest/v1/purchase_orders') && c.init?.method === 'PATCH')
    const claims = () => sent().filter(c => c.url.includes('/rpc/claim_paid_order'))
    const rowInserts = () => sent().filter(c => c.url.includes('/rest/v1/rpc/create_pending_purchase_order'))

    /** Checkout stopped under the double-charge guard: no new gateway order
     *  and no new row. */
    function stopped(res: Awaited<ReturnType<typeof run>>) {
      expect(res.statusCode).toBe(503)
      expect(JSON.parse(res.body).error).toMatch(/could not verify your earlier attempt/)
      expect(mints()).toHaveLength(0)
      expect(rowInserts()).toHaveLength(0)
    }

    it.each([400, 404])('the not-found answer with status %s ends the dead row, and checkout mints a fresh order', async status => {
      stubDeadOrder({ answer: () => jsonResponse(NOT_FOUND, status) })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.body).orderId).toBe('order_FRESH')
      // The age of each row rides along on the live read.
      expect(sent().some(c => c.url.includes('select=razorpay_order_id,amount_inr,status,created_at'))).toBe(true)
      // One write ends the row: `failed`, filtered on the id and on pending.
      expect(endWrites()).toHaveLength(1)
      expect(endWrites()[0]!.url).toContain('razorpay_order_id=eq.order_DEAD')
      expect(endWrites()[0]!.url).toContain('status=eq.pending')
      expect(JSON.parse(String(endWrites()[0]!.init?.body))).toEqual({ status: 'failed' })
      // The row of the fresh order is written only after the dead row ended.
      // The one-pending-order index refuses it before that.
      const endedAt = sent().findIndex(c => c.init?.method === 'PATCH')
      const insertedAt = sent().findIndex(c => c.url.includes('/rest/v1/rpc/create_pending_purchase_order'))
      expect(endedAt).toBeGreaterThanOrEqual(0)
      expect(endedAt).toBeLessThan(insertedAt)
      // The dead order is never marked paid, never claimed, and never served.
      expect(claims()).toHaveLength(0)
      expect(sent().some(c => c.url.includes('/v1/orders/order_DEAD/payments'))).toBe(false)
      expect(res.body).not.toContain('order_DEAD')
      expect(mints()).toHaveLength(1)
    })

    it('a second request finds the row already ended, and mints too', async () => {
      // Two requests race on one dead row. The second write matches nothing,
      // the row reads `failed`, and that is the same dead end.
      stubDeadOrder({ end: () => jsonResponse([]) })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.body).orderId).toBe('order_FRESH')
      expect(sent().some(c => c.url.includes('select=status'))).toBe(true)
    })

    it.each([
      ['a 400 for a bad key', () => jsonResponse({ error: { code: 'BAD_REQUEST_ERROR', description: 'The API key provided is invalid.' } }, 400)],
      ['a 400 for an order older than 180 days', () => jsonResponse({ error: { code: 'BAD_REQUEST_ERROR', description: 'Order older than 180 days, please use reports.' } }, 400)],
      ['a 400 with another error code', () => jsonResponse({ error: { code: 'SERVER_ERROR', description: 'The id provided does not exist' } }, 400)],
      ['a 400 whose body is not JSON', () => new Response('<html>Bad Request</html>', { status: 400 })],
      ['a 404 whose body is not the Razorpay error', () => new Response('Not Found', { status: 404 })],
      ['a 429', () => jsonResponse({}, 429)],
      ['a 500', () => jsonResponse({}, 500)],
      ['a 200 with no status in the body', () => jsonResponse({ id: 'order_DEAD' })],
    ])('%s stays unknown: checkout stops, writes nothing and mints nothing', async (_name, answer) => {
      stubDeadOrder({ answer })
      stopped(await run({ pubId: 'kerala-trip_1' }))
      expect(endWrites()).toHaveLength(0)
      expect(claims()).toHaveLength(0)
    })

    it('a dropped probe stays unknown: checkout stops, writes nothing and mints nothing', async () => {
      stubDeadOrder({ answer: () => { throw new Error('ECONNRESET') } })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(503)
      expect(endWrites()).toHaveLength(0)
      expect(mints()).toHaveLength(0)
      expect(rowInserts()).toHaveLength(0)
    })

    it.each([
      ['a row created a moment ago', deadRow(new Date().toISOString())],
      ['a row with no age at all', { razorpay_order_id: 'order_DEAD', amount_inr: 500, status: 'pending' }],
    ])('%s is never ended on this answer', async (_name, row) => {
      stubDeadOrder({ rows: [row] })
      stopped(await run({ pubId: 'kerala-trip_1' }))
      expect(endWrites()).toHaveLength(0)
    })

    it.each([
      ['the end write answers 500', { end: () => jsonResponse({}, 500) }],
      ['the end write matches nothing and the row is still pending', { end: () => jsonResponse([]), readBack: () => jsonResponse([{ status: 'pending' }]) }],
      ['the end write matches nothing and the row is now paid', { end: () => jsonResponse([]), readBack: () => jsonResponse([{ status: 'paid' }]) }],
      ['the end write matches nothing and the read-back fails', { end: () => jsonResponse([]), readBack: () => new Response('nope', { status: 500 }) }],
    ])('%s: checkout stops, mints nothing and claims nothing', async (_name, wire: Wire) => {
      stubDeadOrder(wire)
      stopped(await run({ pubId: 'kerala-trip_1' }))
      expect(claims()).toHaveLength(0)
    })

    it('a dead old-price order does not block the payable order at the current price', async () => {
      stubDeadOrder({ rows: [
        { razorpay_order_id: 'order_NEW1', amount_inr: 500, status: 'pending', created_at: new Date().toISOString() },
        deadRow(TWO_DAYS_AGO, 300),
      ] })
      const res = await run({ pubId: 'kerala-trip_1' })
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.body).orderId).toBe('order_NEW1')
      expect(endWrites()).toHaveLength(1)
      expect(mints()).toHaveLength(0)
    })
  })
})

describe('POST /api/payments-verify', () => {
  async function run(body: unknown, authHeader: string | null = 'Bearer session-token') {
    const res = makeRes()
    const { default: handler } = await import('../api/_payments-verify.js')
    const req: Record<string, unknown> = { method: 'POST', body, headers: {} as Record<string, string> }
    if (authHeader) (req.headers as Record<string, string>).authorization = authHeader
    await handler(req, res)
    return res
  }

  const goodCallback = {
    razorpay_order_id: 'order_ABC123',
    razorpay_payment_id: 'pay_XYZ789',
    razorpay_signature: '', // filled per-test
  }

  function stubGrantPath(ok = true) {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      // #355 — the mark asks for `return=representation` now, so a successful
      // PATCH answers with the updated ROWS. A bare `null` (the old
      // `return=minimal` contract) means "matched no rows", which is a different
      // thing from success — see the empty-representation test below.
      if (url.includes('/rest/v1/purchase_orders') && url.includes('status=eq.pending')) {
        return jsonResponse(ok ? [{ id: 'order-row', status: 'paid' }] : null, ok ? 200 : 500)
      }
      if (url.includes('/rest/v1/rpc/claim_paid_order')) return jsonResponse('ent-uuid')
      throw new Error(`unexpected fetch ${url}`)
    })
  }

  it('marks the order paid and claims via the buyer-scoped RPC on a genuine signature', async () => {
    goodCallback.razorpay_signature = await hmacHex(`${goodCallback.razorpay_order_id}|${goodCallback.razorpay_payment_id}`, ENV.RAZORPAY_KEY_SECRET)
    stubGrantPath()
    const res = await run(goodCallback)
    // The session lookup runs too — it is part of the happy path.
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/auth/v1/user'))).toHaveLength(1)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true })
    const patch = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/purchase_orders') && (c[1] as RequestInit | undefined)?.method === 'PATCH')
    expect(JSON.parse(String((patch![1] as RequestInit).body))).toMatchObject({ status: 'paid', razorpay_payment_id: 'pay_XYZ789' })
    const rpc = fetchMock.mock.calls.find(c => String(c[0]).includes('/rpc/claim_paid_order'))
    // The claim rides the BUYER's JWT (the RPC's auth.uid() guard depends on it).
    expect((rpc![1] as RequestInit).headers).toMatchObject({ authorization: 'Bearer session-token' })
    expect(JSON.parse(String((rpc![1] as RequestInit).body))).toEqual({ p_razorpay_order_id: 'order_ABC123' })
  })

  it('refuses a forged signature before touching the order', async () => {
    goodCallback.razorpay_signature = 'f'.repeat(64)
    const res = await run(goodCallback)
    expect(res.statusCode).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a signature from the wrong secret', async () => {
    goodCallback.razorpay_signature = await hmacHex(`${goodCallback.razorpay_order_id}|${goodCallback.razorpay_payment_id}`, 'not-the-secret')
    const res = await run(goodCallback)
    expect(res.statusCode).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['missing signature', { razorpay_order_id: 'order_ABC123', razorpay_payment_id: 'pay_XYZ789' }],
    ['oversized payment id', { razorpay_order_id: 'order_ABC123', razorpay_payment_id: 'x'.repeat(65), razorpay_signature: 'a'.repeat(64) }],
  ])('returns 400 for %s without fetching', async (_name, body) => {
    const res = await run(body)
    expect(res.statusCode).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('requires a session (after the signature check)', async () => {
    goodCallback.razorpay_signature = await hmacHex(`${goodCallback.razorpay_order_id}|${goodCallback.razorpay_payment_id}`, ENV.RAZORPAY_KEY_SECRET)
    const res = await run(goodCallback, null)
    expect(res.statusCode).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('REFUSES to grant when the mark reports the order was refunded (#355)', async () => {
    // The one zero-row outcome that must not fall through: the money came back,
    // the entitlement was deleted with it, and granting here would resurrect
    // access a refund took away.
    goodCallback.razorpay_signature = await hmacHex(`${goodCallback.razorpay_order_id}|${goodCallback.razorpay_payment_id}`, ENV.RAZORPAY_KEY_SECRET)
    let claimCalls = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      // The PATCH matched nothing — the row is no longer `pending`.
      if (url.includes('/rest/v1/purchase_orders') && url.includes('status=eq.pending')) return jsonResponse([])
      // …and the read-back says why: `failed`, i.e. refunded.
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=status')) return jsonResponse([{ status: 'failed' }])
      if (url.includes('/rpc/claim_paid_order')) { claimCalls++; return jsonResponse('ent-uuid') }
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run(goodCallback)
    expect(res.statusCode).toBe(409)
    expect(JSON.parse(res.body).error).toContain('refunded')
    // The claim was never attempted: the refusal is the decision, not a hope.
    expect(claimCalls).toBe(0)
  })

  it('still grants when the mark matched nothing because the row was ALREADY paid (#355)', async () => {
    // The race the old `return=minimal` PATCH could not see: the webhook marked
    // it between the read and the write, so zero rows match. Nothing may claim to
    // have marked it, and the grant must STILL happen — refusing here would
    // strand a buyer whose money moved, which is the exact failure this path
    // exists to repair.
    goodCallback.razorpay_signature = await hmacHex(`${goodCallback.razorpay_order_id}|${goodCallback.razorpay_payment_id}`, ENV.RAZORPAY_KEY_SECRET)
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/auth/v1/user')) return jsonResponse({ id: 'buyer-1' })
      if (url.includes('/rest/v1/purchase_orders') && url.includes('status=eq.pending')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=status')) return jsonResponse([{ status: 'paid' }])
      if (url.includes('/rpc/claim_paid_order')) return jsonResponse('ent-uuid')
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run(goodCallback)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true })
  })

  // #594 — several LIVE orders can exist for one (buyer, pub) until the
  // one-live-order index (20261004) lands: a concurrent mint across two tabs, or
  // a price change that minted a fresh order while the old one stayed payable.
  // The recovery machinery was blind to every row but the newest, so a captured
  // but stranded OLDER order was invisible while the newest pending row passed
  // its gateway probe — and the app opened a payable modal for a plan whose
  // money had already moved.
})

describe('POST /api/payments-webhook', () => {
  function makeReq(raw: string, signature: string | null) {
    const headers: Record<string, string | string[]> = {}
    if (signature !== null) headers['x-razorpay-signature'] = signature
    const stream = new Readable()
    stream.push(raw)
    stream.push(null)
    return { method: 'POST', headers, on: stream.on.bind(stream) } as never
  }

  async function run(raw: string, signature: string | null) {
    const res = makeRes()
    const { default: handler } = await import('../api/payments-webhook.js')
    await handler(makeReq(raw, signature), res)
    return res
  }

  const event = {
    event: 'payment.captured',
    payload: { payment: { entity: { order_id: 'order_ABC123', id: 'pay_XYZ789' } } },
  }

  function stubGrantPath(outcome = 'granted') {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/rest/v1/purchase_orders') && url.includes('status=eq.pending')) return jsonResponse([{ id: 'order-row', status: 'paid' }], 200)
      if (url.includes('/rest/v1/rpc/grant_paid_order')) return jsonResponse(outcome)
      throw new Error(`unexpected fetch ${url}`)
    })
  }

  it('grants the entitlement on a valid captured-payment event', async () => {
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    stubGrantPath()
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(200)
    const grant = fetchMock.mock.calls.find(c => String(c[0]).includes('/rest/v1/rpc/grant_paid_order'))
    const grantHeaders = (grant![1] as RequestInit).headers as Record<string, string>
    expect(grantHeaders.authorization).toBe('Bearer service-key') // service_role, no caller JWT
    expect(JSON.parse(String((grant![1] as RequestInit).body))).toEqual({ p_razorpay_order_id: 'order_ABC123' })
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/entitlements'))).toBe(false)
  })

  it.each([
    ['a tampered body', () => { const e = JSON.parse(JSON.stringify(event)); e.payload.payment.entity.order_id = 'order_OTHER'; return [JSON.stringify(e), null] as const }],
    ['a missing signature', () => [JSON.stringify(event), null] as const],
    ['a signature from the wrong secret', () => [JSON.stringify(event), 'wrong'] as const],
  ])('refuses %s', async (_name, make) => {
    const [raw, sig] = make()
    const signature = sig === 'wrong' ? await hmacHex('not-the-body', ENV.RAZORPAY_WEBHOOK_SECRET) : sig
    const res = await run(raw as string, signature as string | null)
    expect(res.statusCode).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('acks a non-captured, non-refund event without touching the database', async () => {
    // #593 — this used to use `refund.processed`, the ONE REAL refund event,
    // pinned as "ignored". That assertion is what let the dead event gate read
    // as intended behaviour: the suite proved only that the handler processed
    // the invented `payment.refunded` name and ignored the real one.
    const other = { event: 'refund.speed_changed', payload: {} }
    const sig = await hmacHex(JSON.stringify(other), ENV.RAZORPAY_WEBHOOK_SECRET)
    const res = await run(JSON.stringify(other), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true, ignored: 'refund.speed_changed' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not grant when a refund wins after mark-paid completes', async () => {
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    stubGrantPath('not-paid')
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).note).toBeTruthy()
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/entitlements'))).toBe(false)
  })

  it('returns 200 with a note for a captured event with no local order', async () => {
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    stubGrantPath('unknown-order')
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).note).toBeTruthy()
  })

  it.each(['already-granted', 'withdrawn', 'buyer-missing'])('handles the locked grant outcome %s', async outcome => {
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    stubGrantPath(outcome)
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(200)
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/entitlements'))).toBe(false)
    if (outcome !== 'already-granted') expect(JSON.parse(res.body).note).toBeTruthy()
  })

  it('logs a possible second capture when this event marked the row but the buyer already holds the plan (#999 item 1)', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    stubGrantPath('already-granted')
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true })
    expect(errors.mock.calls.some(c => /possible second capture: order order_ABC123 payment pay_XYZ789/.test(String(c[0])))).toBe(true)
    errors.mockRestore()
  })

  it('does not log a second capture for a retry that found the row already paid (#999 item 1)', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/rest/v1/purchase_orders') && url.includes('status=eq.pending')) return jsonResponse([])
      if (url.includes('/rest/v1/purchase_orders') && url.includes('select=status')) return jsonResponse([{ status: 'paid' }])
      if (url.includes('/rest/v1/rpc/grant_paid_order')) return jsonResponse('already-granted')
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(200)
    expect(errors.mock.calls.some(c => /possible second capture/.test(String(c[0])))).toBe(false)
    errors.mockRestore()
  })

  it.each([404, 500])('retries when the atomic grant RPC answers %s', async status => {
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('status=eq.pending')) return jsonResponse([{ status: 'paid' }])
      return jsonResponse({ error: 'unavailable' }, status)
    })
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(500)
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('/rest/v1/entitlements'))).toBe(false)
  })

  it.each([null, {}, 'unexpected'])('retries an unreadable atomic grant outcome %j', async outcome => {
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).includes('status=eq.pending')) return jsonResponse([{ status: 'paid' }])
      return jsonResponse(outcome)
    })
    expect((await run(JSON.stringify(event), sig)).statusCode).toBe(500)
  })

  it('returns 500 so Razorpay retries when the grant fails', async () => {
    const sig = await hmacHex(JSON.stringify(event), ENV.RAZORPAY_WEBHOOK_SECRET)
    fetchMock.mockImplementation(async () => new Response('down', { status: 500 }))
    const res = await run(JSON.stringify(event), sig)
    expect(res.statusCode).toBe(500)
  })

  it('routes a REAL refund.processed through apply_order_refund with the event amounts (#593, #554)', async () => {
    // #593 — `payment.refunded` is not an event Razorpay sends; the real one is
    // `refund.processed`, carrying both halves: the refund entity and the
    // payment entity's cumulative `amount_refunded`. #554 — the webhook carries
    // the figures; the full-vs-partial decision lives in the RPC, against the
    // ORDER's own amount.
    const refund = {
      event: 'refund.processed',
      payload: {
        refund: { entity: { id: 'rfnd_1', amount: 50000, currency: 'INR', status: 'processed' } },
        payment: { entity: { order_id: 'order_ABC123', id: 'pay_XYZ789', amount: 50000, amount_refunded: 50000 } },
      },
    }
    const sig = await hmacHex(JSON.stringify(refund), ENV.RAZORPAY_WEBHOOK_SECRET)
    const refundCalls: Array<{ url: string; body: unknown }> = []
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      if (url.includes('/rpc/apply_order_refund')) {
        refundCalls.push({ url, body: JSON.parse(String(init.body)) })
        return jsonResponse('revoked')
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    const res = await run(JSON.stringify(refund), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, outcome: 'revoked' })
    expect(refundCalls).toHaveLength(1)
    expect(refundCalls[0]!.body).toEqual({
      p_razorpay_order_id: 'order_ABC123',
      p_amount_refunded_paise: 50000,
      p_amount_captured_paise: 50000,
    })
    // Nothing was granted and no order row was touched.
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rest/v1/entitlements?on_conflict'))).toHaveLength(0)
  })

  it('refund.created is acked as pending — no revoke, no record, until the money moves (#593)', async () => {
    // The product decision #593 asks for: a generated refund has NOT returned
    // money yet. Revoking here would leave the order `failed` and the
    // entitlement gone if the refund then failed — the over-revocation M2
    // exists to prevent. `refund.processed` carries the real figures.
    const other = {
      event: 'refund.created',
      payload: {
        refund: { entity: { id: 'rfnd_1', amount: 50000, currency: 'INR', status: 'pending' } },
        payment: { entity: { order_id: 'order_ABC123', id: 'pay_XYZ789', amount: 50000, amount_refunded: 0 } },
      },
    }
    const sig = await hmacHex(JSON.stringify(other), ENV.RAZORPAY_WEBHOOK_SECRET)
    const res = await run(JSON.stringify(other), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true, outcome: 'refund-pending' })
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rpc/'))).toHaveLength(0)
  })

  it('refund.failed is a no-op — the money did not come back (#593)', async () => {
    const other = {
      event: 'refund.failed',
      payload: {
        refund: { entity: { id: 'rfnd_1', amount: 50000, currency: 'INR', status: 'failed' } },
        payment: { entity: { order_id: 'order_ABC123', id: 'pay_XYZ789', amount: 50000, amount_refunded: 0 } },
      },
    }
    const sig = await hmacHex(JSON.stringify(other), ENV.RAZORPAY_WEBHOOK_SECRET)
    const res = await run(JSON.stringify(other), sig)
    expect(res.statusCode).toBe(200)
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/rpc/'))).toHaveLength(0)
  })

  it('a lost dispute revokes on the refund rule — M2 holds for chargebacks too (#593)', async () => {
    const dispute = {
      event: 'payment.dispute.lost',
      payload: { payment: { entity: { order_id: 'order_ABC123', id: 'pay_XYZ789', amount: 50000 } } },
    }
    const sig = await hmacHex(JSON.stringify(dispute), ENV.RAZORPAY_WEBHOOK_SECRET)
    const refundCalls: Array<{ body: unknown }> = []
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      refundCalls.push({ body: JSON.parse(String(init.body)) })
      return jsonResponse('revoked')
    })
    const res = await run(JSON.stringify(dispute), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, outcome: 'revoked' })
    // No cumulative figure on a dispute payload — the payment's own amount is
    // the whole thing, and it is fully returned.
    expect(refundCalls[0]!.body).toMatchObject({ p_amount_refunded_paise: 50000, p_amount_captured_paise: 50000 })
  })

  it('reports a REAL revoke and a foreign refund differently, both as 200 (#355, #554)', async () => {
    // The whole point of the RPC's outcome string: `unknown-order` means no
    // local order carries that id, so the delivery was a foreign or test
    // event. Both used to answer `{ revoked: true }`, which made the two
    // indistinguishable in a log.
    const refund = {
      event: 'refund.processed',
      payload: {
        refund: { entity: { id: 'rfnd_1', amount: 50000, currency: 'INR', status: 'processed' } },
        payment: { entity: { order_id: 'order_NOTOURS', id: 'pay_XYZ789', amount: 50000, amount_refunded: 50000 } },
      },
    }
    const sig = await hmacHex(JSON.stringify(refund), ENV.RAZORPAY_WEBHOOK_SECRET)
    fetchMock.mockImplementation(async () => jsonResponse('unknown-order'))
    const res = await run(JSON.stringify(refund), sig)
    // Still a 200 — a retry storm over an order we will never find helps nobody.
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, outcome: 'unknown-order' })
  })

  it('says it could NOT tell when the refund RPC answers off-contract (#355, #554)', async () => {
    // The RPC is `returns text`, so this is PostgREST not answering as
    // documented. Reporting it as "unknown order" would invent a fact, and
    // reporting it as revoked would be worse.
    const refund = {
      event: 'refund.processed',
      payload: {
        refund: { entity: { id: 'rfnd_1', amount: 50000, currency: 'INR', status: 'processed' } },
        payment: { entity: { order_id: 'order_ABC123', id: 'pay_XYZ789', amount: 50000, amount_refunded: 50000 } },
      },
    }
    const sig = await hmacHex(JSON.stringify(refund), ENV.RAZORPAY_WEBHOOK_SECRET)
    fetchMock.mockImplementation(async () => new Response('not json at all', { status: 200 }))
    const res = await run(JSON.stringify(refund), sig)
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, outcome: 'unreadable' })
  })
})

describe('the mark-paid write is verifiable (#355)', () => {
  const calls: Array<{ url: string; init: RequestInit }> = []
  async function mark(responder: (url: string) => Response) {
    calls.length = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      calls.push({ url: String(input), init })
      return responder(String(input))
    })
    const { markOrderPaid } = await import('../api/_order-mark.js')
    // The host comes from the stubbed env (`ENV.SUPABASE_URL`), which is what the
    // helper reads — the module looks its destination up rather than accepting it.
    return markOrderPaid('service-key', 'order_ABC123', 'pay_XYZ789', undefined)
  }

  const PATCH = (rows: unknown) => new Response(JSON.stringify(rows), { status: 200 })

  it('asks for the updated rows — the header that makes a zero-row match visible', () => {
    // This is the load-bearing request-side half, and it is pinned separately
    // from the response handling because no stubbed body can detect it: a mock
    // decides what comes back regardless of what the header asked for. Reverting
    // to `return=minimal` restores the exact blind spot the issue is about — an
    // empty body and a successful update are both just a 200.
    return mark(() => PATCH([{ id: 'order-row', status: 'paid' }])).then(() => {
      const patch = calls.find(c => c.init.method === 'PATCH')
      expect(patch, 'the mark is no longer a PATCH').toBeTruthy()
      expect((patch!.init.headers as Record<string, string>).prefer).toContain('return=representation')
    })
  })

  it('reports `marked` only when the representation carries the row', async () => {
    const result = await mark(() => PATCH([{ id: 'order-row', status: 'paid' }]))
    expect(result).toEqual({ marked: true, state: 'marked' })
  })

  it('never reports `marked` from a body with no rows, even on a 200', async () => {
    // The semantics of `marked`, stated: an empty body is not evidence that THIS
    // call moved anything — so it stays false and the state comes from the
    // read-back instead. A body that cannot be read as rows at all (`''`) is the
    // `return=minimal` shape, and must not be mistaken for a successful mark.
    const result = await mark(url => (url.includes('status=eq.pending') ? new Response('', { status: 200 }) : PATCH([{ status: 'paid' }])))
    expect(result).toEqual({ marked: false, state: 'already-paid' })
  })

  it('reads the row back when the PATCH matched nothing — it never assumes', async () => {
    // The defect this file exists for: with `return=minimal` this case answered
    // 2xx and every caller reported success. The empty array is the fact; the
    // follow-up read is what turns it into a state.
    const seen: string[] = []
    const result = await mark(url => {
      seen.push(url)
      if (url.includes('status=eq.pending')) return PATCH([])
      return PATCH([{ status: 'failed' }])
    })
    expect(result).toEqual({ marked: false, state: 'refunded' })
    // It really did ask, rather than inferring from the empty response.
    expect(seen.some(u => u.includes('select=status'))).toBe(true)
  })

  it('names every state the row can be in, and none of them is "marked"', async () => {
    // A map, not a chain of ifs: if the read cannot be classified the test fails
    // here rather than the caller silently treating an unknown as a no-op.
    const cases: Array<[string, string]> = [
      ['paid', 'already-paid'],
      ['failed', 'refunded'],
      ['pending', 'still-pending'],
      ['', 'missing'],
    ]
    for (const [status, expected] of cases) {
      const rows = status ? [{ status }] : []
      const result = await mark(url => (url.includes('status=eq.pending') ? PATCH([]) : PATCH(rows)))
      expect(result, `row status ${status || '(absent)'}`).toEqual({ marked: false, state: expected })
    }
  })

  it('throws rather than reporting a state it could not read', async () => {
    // "We could not tell" must never render as a state: every caller now acts on
    // the difference, so an unreadable read has to be loud.
    await expect(mark(url => (url.includes('status=eq.pending')
      ? PATCH([])
      : new Response('nope', { status: 500 })))).rejects.toThrow('order state read failed')
  })
})

describe('ending an order the gateway has never seen is verifiable too (#1214)', () => {
  const calls: Array<{ url: string; init: RequestInit }> = []
  async function end(responder: (url: string) => Response) {
    calls.length = 0
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      calls.push({ url: String(input), init })
      return responder(String(input))
    })
    const { failOrderUnknownToGateway } = await import('../api/_order-mark.js')
    return failOrderUnknownToGateway('service-key', 'order_ABC123', undefined)
  }

  const PATCH = (rows: unknown) => new Response(JSON.stringify(rows), { status: 200 })

  it('writes `failed` on the pending row, and asks for the updated rows', async () => {
    await end(() => PATCH([{ id: 'order-row', status: 'failed' }]))
    const patch = calls.find(c => c.init.method === 'PATCH')!
    expect(patch.url).toContain('razorpay_order_id=eq.order_ABC123')
    expect(patch.url).toContain('status=eq.pending')
    expect((patch.init.headers as Record<string, string>).prefer).toContain('return=representation')
    expect(JSON.parse(String(patch.init.body))).toEqual({ status: 'failed' })
    // The write is all: no read follows a row that moved.
    expect(calls).toHaveLength(1)
  })

  it('reports `retired` only when the representation carries the row', async () => {
    expect(await end(() => PATCH([{ id: 'order-row', status: 'failed' }]))).toEqual({ retired: true, state: 'retired' })
  })

  it('never reports `retired` from a body with no rows, even on a 200', async () => {
    const result = await end(url => (url.includes('status=eq.pending') ? new Response('', { status: 200 }) : PATCH([{ status: 'paid' }])))
    expect(result).toEqual({ retired: false, state: 'already-paid' })
  })

  it.each([
    ['failed', 'already-failed'],
    ['paid', 'already-paid'],
    ['pending', 'still-pending'],
    ['', 'missing'],
  ])('reads the row back when the write matched nothing: %s is %s', async (status, expected) => {
    const rows = status ? [{ status }] : []
    const result = await end(url => (url.includes('status=eq.pending') ? PATCH([]) : PATCH(rows)))
    expect(result, `row status ${status || '(absent)'}`).toEqual({ retired: false, state: expected })
    expect(calls.some(c => c.url.includes('select=status'))).toBe(true)
  })

  it('throws rather than reporting a state it could not read', async () => {
    await expect(end(url => (url.includes('status=eq.pending')
      ? PATCH([])
      : new Response('nope', { status: 500 })))).rejects.toThrow('order state read failed')
  })

  it('throws when the write itself fails', async () => {
    await expect(end(() => new Response('nope', { status: 500 }))).rejects.toThrow('order end failed')
  })
})

describe('20261127c SQL pins: lock, clock, recheck, revoke', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261127c_gate_091_paid_access_fixes.sql', import.meta.url), 'utf8')
    .replace(/\r\n/g, '\n')

  it('guards pending purchase_orders inserts with a BEFORE INSERT trigger that locks trip then publication, rechecks, and stamps clock_timestamp()', () => {
    const start = sql.indexOf('create or replace function public.guard_pending_purchase_order(')
    const end = sql.indexOf('$$;', start)
    expect(start).toBeGreaterThan(-1)
    const fn = sql.slice(start, end)
    const tripRead = fn.indexOf('select p.trip_id into v_trip_id')
    const tripLock = fn.search(/select t\.\* into v_trip\s+from public\.trips t\s+where t\.id = v_trip_id\s+for no key update;/)
    const pubLock = fn.search(/select p\.\* into v_pub\s+from public\.published_itineraries p\s+where p\.id = new\.pub_id\s+for no key update;/)
    const recheck = fn.indexOf('v_pub.trip_id is distinct from v_trip.id')
    const clockAt = fn.indexOf('new.created_at := clock_timestamp();')

    expect(tripRead).toBeGreaterThan(-1)
    expect(tripLock).toBeGreaterThan(tripRead)
    expect(pubLock).toBeGreaterThan(tripLock)
    expect(recheck).toBeGreaterThan(pubLock)
    expect(clockAt).toBeGreaterThan(recheck)
    expect(fn).not.toMatch(/\bnow\s*\(/)
    expect(fn).toContain('v_pub.unpublished_at is not null')
    expect(fn).toContain("v_trip.visibility is distinct from 'public'")
    expect(fn).toContain('v_trip.deleted_at is not null')
    expect(fn).toContain('v_pub.creator_id is distinct from v_trip.owner_id')
    expect(fn).toContain('v_pub.premium_price_inr is distinct from new.amount_inr')
    expect(fn).toContain('v_pub.premium_price_inr is distinct from new.price_snapshot_inr')
    expect(fn).toContain("using errcode = 'PT410'")
    expect(sql).toContain('revoke all on function public.guard_pending_purchase_order() from public, anon, authenticated;')
    expect(sql).toMatch(
      /create trigger purchase_orders_pending_guard\s+before insert on public\.purchase_orders\s+for each row\s+when \(new\.status = 'pending'\)\s+execute function public\.guard_pending_purchase_order\(\);/,
    )
  })

  it('keeps create_pending_purchase_order service_role-only and relies on the pending insert trigger without duplicate locks', () => {
    const start = sql.indexOf('create or replace function public.create_pending_purchase_order(')
    const end = sql.indexOf('$$;', start)
    expect(start).toBeGreaterThan(-1)
    const fn = sql.slice(start, end)
    expect(fn).toContain('insert into public.purchase_orders')
    expect(fn).toContain("'pending'")
    expect(fn).not.toMatch(/for\s+(no\s+key\s+)?update/i)
    expect(fn).not.toMatch(/\bnow\s*\(/)
    expect(sql).toContain('revoke all on function public.create_pending_purchase_order(uuid, text, text, integer) from public, anon, authenticated;')
    expect(sql).toContain('grant execute on function public.create_pending_purchase_order(uuid, text, text, integer) to service_role;')
  })

  it('stamps first withdrawal with clock_timestamp(), ignores client values, and keeps the first stamp on retries', () => {
    const start = sql.indexOf('create or replace function public.guard_publication_unpublished_at(')
    const end = sql.indexOf('$$;', start)
    expect(start).toBeGreaterThan(-1)
    const fn = sql.slice(start, end)
    expect(fn).toContain('if new.unpublished_at is not null then')
    expect(fn).toContain('if old.unpublished_at is null then')
    expect(fn).toContain('clock_timestamp()')
    expect(fn).toContain('new.unpublished_at := old.unpublished_at;')
    expect(fn).not.toMatch(/\bnow\s*\(/)
    expect(sql).toContain('create trigger publication_unpublished_at_guard')
    expect(sql).toContain('before update on public.published_itineraries')
    expect(sql).toContain('revoke all on function public.guard_publication_unpublished_at() from public, anon, authenticated;')
  })

  it('gates published_itineraries SELECT through can_read_publication and revokes PUBLIC execute', () => {
    expect(sql).toContain('revoke all on function public.can_read_publication(text) from public, anon, authenticated;')
    expect(sql).toContain('grant execute on function public.can_read_publication(text) to anon, authenticated;')
    expect(sql).toContain('drop policy if exists "published read" on public.published_itineraries;')
    expect(sql).toContain('for select using (public.can_read_publication(id));')
    expect(sql).not.toMatch(/for\s+select\s+using\s*\(\s*true\s*\)/i)
  })
})

describe('20261201 seller allowlist SQL pins (#1095)', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261201_yatraflow_only_seller.sql', import.meta.url), 'utf8')
    .replace(/\r\n/g, '\n')

  it('rechecks seller approval inside the pending order guard', () => {
    const start = sql.indexOf('create or replace function public.guard_pending_purchase_order(')
    const end = sql.indexOf('$$;', start)
    expect(start).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(start)
    expect(sql.slice(start, end)).toContain('or not public.seller_is_approved(v_pub.creator_id)')
  })

  it('creates an allowlist no client can write, and seeds nothing', () => {
    expect(sql).toContain('create table if not exists public.approved_sellers')
    expect(sql).toContain('alter table public.approved_sellers enable row level security;')
    expect(sql).toContain('revoke all on public.approved_sellers from public, anon, authenticated;')
    expect(sql).toContain('grant select on public.approved_sellers to authenticated;')
    expect(sql).toContain('drop policy if exists "admin read" on public.approved_sellers;')
    expect(sql).toContain('using (public.is_admin());')
    expect(sql).not.toMatch(/^insert into public\.approved_sellers/mi)
  })

  it('returns seller_approved from checkout_offer and keeps it service-role only', () => {
    expect(sql).toContain("'seller_approved', public.seller_is_approved(p.creator_id)")
    expect(sql).toContain('revoke all on function public.checkout_offer(text, uuid) from public, anon, authenticated;')
    expect(sql).toContain('grant execute on function public.checkout_offer(text, uuid) to service_role;')
  })

  it('guards a new or higher price with a BEFORE INSERT OR UPDATE trigger that fails closed', () => {
    expect(sql).toContain('before insert or update on public.published_itineraries')
    expect(sql).toContain('and not public.seller_is_approved(new.creator_id) then')
    expect(sql).toContain('new.premium_price_inr is distinct from old.premium_price_inr')
    expect(sql).toContain("tg_op = 'INSERT'")
    expect(sql).not.toMatch(/^\s*(update|delete)\s+/mi)
  })
})

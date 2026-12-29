// #554 — the webhook's refund branch carries the amounts, never the verdict.
// These tests drive the real handler with signed payloads: a PARTIAL refund
// must reach apply_order_refund with the cumulative figures (the RPC decides
// full-vs-partial against the order's own amount), a malformed event without
// amounts must answer 200 with no RPC call and an error log (non-2xx makes
// Razorpay retry for 24 hours and disable the webhook), and the outcome string
// maps through to the response verbatim.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import crypto from 'node:crypto'

const { fetchCalls } = vi.hoisted(() => ({
  fetchCalls: [] as Array<{ url: string; body: Record<string, unknown> }>,
}))

const SECRET = 'whsec_test_554'
const SUPABASE_URL = 'https://sup-backend.test'

process.env.SUPABASE_URL = SUPABASE_URL
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-554'
process.env.RAZORPAY_WEBHOOK_SECRET = SECRET

vi.stubGlobal('fetch', async (url: string | URL, init?: { body?: string }) => {
  const body = JSON.parse(init?.body ?? '{}') as Record<string, number | string>
  // The mock mirrors the RPC's CONTRACT (not its logic): the outcome string by
  // the full-vs-partial boundary, so both mappings are exercisable.
  const outcome = (body.p_amount_refunded_paise as number) >= (body.p_amount_captured_paise as number)
    ? 'revoked'
    : 'recorded'
  fetchCalls.push({ url: String(url), body })
  return new Response(JSON.stringify(outcome), { status: 200 })
})

// The webhook is plain JS outside src/ — import after the env vars are set.
const handler = (await import('../api/payments-webhook.js')).default as
  (req: unknown, res: unknown) => Promise<unknown>

function signedBody(event: unknown): { raw: string; signature: string } {
  const raw = JSON.stringify(event)
  const signature = crypto.createHmac('sha256', SECRET).update(raw).digest('hex')
  return { raw, signature }
}

function fakeReq(raw: string, signature: string): EventEmitter {
  const req = new EventEmitter() as EventEmitter & { method: string; headers: Record<string, string>; destroy: () => void }
  req.method = 'POST'
  req.headers = { 'x-razorpay-signature': signature }
  req.destroy = () => {}
  process.nextTick(() => {
    req.emit('data', Buffer.from(raw))
    req.emit('end')
  })
  return req
}

function fakeRes(): { statusCode: number; body: string; setHeader: () => void; status: (c: number) => unknown; send: (b: string) => unknown } {
  const res = {
    statusCode: 0,
    body: '',
    setHeader: () => {},
    status(c: number) { res.statusCode = c; return res },
    send(b: string) { res.body = b; return res },
  }
  return res
}

function refundEvent(amount: number, amountRefunded: number): Record<string, unknown> {
  // #593 — the REAL event name and shape (razorpay.com/docs/webhooks/refunds):
  // a `refund.processed` delivery carries both the refund entity and the
  // payment entity's cumulative `amount_refunded`. The old test drove an
  // invented `payment.refunded` name, which is why the dead gate stayed green.
  return {
    event: 'refund.processed',
    payload: {
      refund: { entity: { id: 'rfnd_1', amount: amountRefunded, currency: 'INR', status: 'processed' } },
      payment: { entity: { id: 'pay_1', order_id: 'order_1', amount, amount_refunded: amountRefunded } },
    },
  }
}

async function post(event: unknown): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const { raw, signature } = signedBody(event)
  fetchCalls.length = 0
  const res = fakeRes()
  await handler(fakeReq(raw, signature), res)
  return { statusCode: res.statusCode, body: JSON.parse(res.body) }
}

beforeAll(async () => {
  // Warm the dynamic import so the env vars above are read before first use.
  expect(handler).toBeTypeOf('function')
})

describe('#554 — the refund webhook carries the amounts, never the verdict', () => {
  it('a PARTIAL refund reaches apply_order_refund with the cumulative figures', async () => {
    const r = await post(refundEvent(50000, 5000))
    expect(r.statusCode).toBe(200)
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0]!.url).toContain('/rpc/apply_order_refund')
    expect(fetchCalls[0]!.body).toEqual({
      p_razorpay_order_id: 'order_1',
      p_amount_refunded_paise: 5000,
      p_amount_captured_paise: 50000,
    })
    expect(r.body).toEqual({ ok: true, outcome: 'recorded' })
  })

  it('a FULL refund reaches the same RPC and reports the revoke', async () => {
    const r = await post(refundEvent(50000, 50000))
    expect(r.statusCode).toBe(200)
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0]!.url).toContain('/rpc/apply_order_refund')
    expect(fetchCalls[0]!.body.p_amount_refunded_paise).toBe(50000)
    expect(r.body).toEqual({ ok: true, outcome: 'revoked' })
  })

  it('a refund event without readable amounts answers 200, skips the RPC, and logs for reconciliation', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const event = {
        event: 'refund.processed',
        payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1' } } },
      }
      const r = await post(event)
      expect(r.statusCode).toBe(200)
      expect(r.body).toEqual({ ok: true, outcome: 'invalid-amount' })
      expect(fetchCalls).toHaveLength(0)
      expect(log).toHaveBeenCalledTimes(1)
      const msg = String(log.mock.calls[0]?.[0] ?? '')
      expect(msg).toContain('[yatraflow] webhook:')
      expect(msg).toContain('refund.processed')
      expect(msg).toContain('pay_1')
    } finally {
      log.mockRestore()
    }
  })

  it.each([
    ['missing amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000 }],
    ['null amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: null }],
    ['empty amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: '' }],
    ['zero amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: 0 }],
    ['negative amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: -100 }],
    ['non-numeric amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: 'abc' }],
    ['boolean amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: true }],
    ['numeric string amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: '50000' }],
    ['fraction amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: 500.5 }],
    ['unsafe integer amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: 1e22 }],
    ['array amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: [50000] }],
    ['object amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: {} }],
    ['object with non-callable toString amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: { toString: 0 } }],
    ['missing amount with valid amount_refunded', { id: 'pay_1', order_id: 'order_1', amount_refunded: 5000 }],
    ['zero amount with valid amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 0, amount_refunded: 5000 }],
    ['numeric string amount with valid amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: '50000', amount_refunded: 5000 }],
    ['fraction amount with valid amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 50000.5, amount_refunded: 5000 }],
    ['unsafe integer amount with valid amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: 1e22, amount_refunded: 5000 }],
    ['array amount with valid amount_refunded', { id: 'pay_1', order_id: 'order_1', amount: [50000], amount_refunded: 5000 }],
    ['object with non-callable toString amount', { id: 'pay_1', order_id: 'order_1', amount: { toString: 0 }, amount_refunded: 5000 }],
  ])('a refund.processed event with %s answers 200 without revoking and logs the error (#1359)', async (_label, paymentEntity) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const event = {
        event: 'refund.processed',
        payload: { payment: { entity: paymentEntity } },
      }
      const r = await post(event)
      expect(r.statusCode).toBe(200)
      expect(r.body).toEqual({ ok: true, outcome: 'invalid-amount' })
      expect(fetchCalls).toHaveLength(0)
      expect(log).toHaveBeenCalledTimes(1)
      const msg = String(log.mock.calls[0]?.[0] ?? '')
      expect(msg).toContain('[yatraflow] webhook:')
      expect(msg).toContain('refund.processed')
      expect(msg).toContain('pay_1')
    } finally {
      log.mockRestore()
    }
  })

  it('a payment.dispute.lost event without amount_refunded still revokes using the captured amount (#593, #1359)', async () => {
    const event = {
      event: 'payment.dispute.lost',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 50000 } } },
    }
    const r = await post(event)
    expect(r.statusCode).toBe(200)
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0]!.body).toEqual({
      p_razorpay_order_id: 'order_1',
      p_amount_refunded_paise: 50000,
      p_amount_captured_paise: 50000,
    })
    expect(r.body).toEqual({ ok: true, outcome: 'revoked' })
  })

  it('a payment.dispute.lost event with amount_refunded 0 still revokes using the captured amount (#1359)', async () => {
    const event = {
      event: 'payment.dispute.lost',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: 0 } } },
    }
    const r = await post(event)
    expect(r.statusCode).toBe(200)
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0]!.body).toEqual({
      p_razorpay_order_id: 'order_1',
      p_amount_refunded_paise: 50000,
      p_amount_captured_paise: 50000,
    })
    expect(r.body).toEqual({ ok: true, outcome: 'revoked' })
  })

  it('a payment.dispute.lost event with amount_refunded null still revokes using the captured amount (#1359)', async () => {
    const event = {
      event: 'payment.dispute.lost',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: null } } },
    }
    const r = await post(event)
    expect(r.statusCode).toBe(200)
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0]!.body).toEqual({
      p_razorpay_order_id: 'order_1',
      p_amount_refunded_paise: 50000,
      p_amount_captured_paise: 50000,
    })
    expect(r.body).toEqual({ ok: true, outcome: 'revoked' })
  })

  it.each([
    ['empty string', ''],
    ['string zero', '0'],
    ['numeric string', '50000'],
    ['non-numeric string', 'abc'],
    ['boolean', true],
    ['negative number', -100],
    ['fraction', 500.5],
    ['unsafe integer', 1e22],
    ['array', [50000]],
    ['object', {}],
    ['object with non-callable toString', { toString: 0 }],
  ])('a payment.dispute.lost event with %s amount_refunded answers 200 without revoking and logs (#1359)', async (_label, badRefunded) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const event = {
        event: 'payment.dispute.lost',
        payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 50000, amount_refunded: badRefunded } } },
      }
      const r = await post(event)
      expect(r.statusCode).toBe(200)
      expect(r.body).toEqual({ ok: true, outcome: 'invalid-amount' })
      expect(fetchCalls).toHaveLength(0)
      expect(log).toHaveBeenCalledTimes(1)
      const msg = String(log.mock.calls[0]?.[0] ?? '')
      expect(msg).toContain('[yatraflow] webhook:')
      expect(msg).toContain('payment.dispute.lost')
      expect(msg).toContain('pay_1')
    } finally {
      log.mockRestore()
    }
  })

  it('a payment.dispute.lost event without captured amount answers 200 without revoking and logs the error (#1359)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const event = {
        event: 'payment.dispute.lost',
        payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1' } } },
      }
      const r = await post(event)
      expect(r.statusCode).toBe(200)
      expect(r.body).toEqual({ ok: true, outcome: 'invalid-amount' })
      expect(fetchCalls).toHaveLength(0)
      expect(log).toHaveBeenCalledTimes(1)
      const msg = String(log.mock.calls[0]?.[0] ?? '')
      expect(msg).toContain('[yatraflow] webhook:')
      expect(msg).toContain('payment.dispute.lost')
      expect(msg).toContain('pay_1')
    } finally {
      log.mockRestore()
    }
  })
})

describe('#1421 — missing order/payment ids answer 200 and log for reconciliation', () => {
  it.each([
    ['payment.captured', 'missing order_id', { payment: { entity: { id: 'pay_1', amount: 50000 } } }, 'pay_1'],
    ['payment.captured', 'missing payment id', { payment: { entity: { order_id: 'order_1', amount: 50000 } } }, 'unknown'],
    ['payment.captured', 'missing payment entity', {}, 'unknown'],
    ['refund.processed', 'missing order_id', { payment: { entity: { id: 'pay_1', amount: 50000, amount_refunded: 50000 } } }, 'pay_1'],
    ['refund.processed', 'missing payment id', { payment: { entity: { order_id: 'order_1', amount: 50000, amount_refunded: 50000 } } }, 'unknown'],
    ['refund.processed', 'missing payment entity', {}, 'unknown'],
    ['payment.dispute.lost', 'missing order_id', { payment: { entity: { id: 'pay_1', amount: 50000 } } }, 'pay_1'],
    ['payment.dispute.lost', 'missing payment id', { payment: { entity: { order_id: 'order_1', amount: 50000 } } }, 'unknown'],
    ['payment.dispute.lost', 'missing payment entity', {}, 'unknown'],
    ['payment.captured', 'blank order_id', { payment: { entity: { order_id: '   ', id: 'pay_1', amount: 50000 } } }, 'pay_1'],
    ['payment.captured', 'blank payment id', { payment: { entity: { order_id: 'order_1', id: ' \t ', amount: 50000 } } }, 'unknown'],
    ['refund.processed', 'blank order_id', { payment: { entity: { order_id: '\t\n', id: 'pay_1', amount: 50000, amount_refunded: 50000 } } }, 'pay_1'],
    ['refund.processed', 'blank payment id', { payment: { entity: { order_id: 'order_1', id: '   ', amount: 50000, amount_refunded: 50000 } } }, 'unknown'],
  ])('%s with %s answers 200, calls no RPC, and logs the error', async (eventName, _case, payload, expectedPaymentId) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const r = await post({ event: eventName, payload })
      expect(r.statusCode).toBe(200)
      expect(r.body).toEqual({ ok: true, outcome: 'missing-ids' })
      expect(fetchCalls).toHaveLength(0)
      expect(log).toHaveBeenCalledTimes(1)
      const msg = String(log.mock.calls[0]?.[0] ?? '')
      expect(msg).toContain('[yatraflow] webhook:')
      expect(msg).toContain(eventName)
      expect(msg).toContain(expectedPaymentId)
      expect(msg).toContain('manual reconciliation')
    } finally {
      log.mockRestore()
    }
  })

  it('a valid-signature invalid JSON body answers 200, calls no RPC, and logs no body text (#1359, #1421)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const raw = '{secret-customer-text'
      const signature = crypto.createHmac('sha256', SECRET).update(raw).digest('hex')
      fetchCalls.length = 0
      const res = fakeRes()
      await handler(fakeReq(raw, signature), res)
      expect(res.statusCode).toBe(200)
      expect(JSON.parse(res.body)).toEqual({ ok: true, outcome: 'invalid-json' })
      expect(fetchCalls).toHaveLength(0)
      expect(log).toHaveBeenCalledTimes(1)
      const msg = String(log.mock.calls[0]?.[0] ?? '')
      expect(msg).toContain('[yatraflow] webhook:')
      expect(msg).not.toContain('secret-customer-text')
      expect(msg).not.toContain(raw)
    } finally {
      log.mockRestore()
    }
  })

  it('a bad or missing signature on invalid JSON stays 400', async () => {
    const raw = '{not json'
    fetchCalls.length = 0
    const missing = fakeRes()
    await handler(fakeReq(raw, ''), missing)
    expect(missing.statusCode).toBe(400)
    const bad = fakeRes()
    await handler(fakeReq(raw, '0'.repeat(64)), bad)
    expect(bad.statusCode).toBe(400)
    expect(fetchCalls).toHaveLength(0)
  })
})

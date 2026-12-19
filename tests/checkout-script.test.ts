import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getSession = vi.hoisted(() => vi.fn())
vi.mock('../src/lib/supabase', () => ({ supabase: { auth: { getSession } } }))
vi.mock('../src/components/ui', () => ({ toast: vi.fn() }))

type Script = { src: string; onload?: () => void; onerror?: () => void; remove: ReturnType<typeof vi.fn> }
const scripts: Script[] = []
const fetchMock = vi.fn<typeof fetch>()
const order = { orderId: 'order_OK', keyId: 'key', amountPaise: 50000 }
const input = { pubId: 'pub_1', title: 'Goa', onUnlocked: vi.fn() }
const open = vi.fn()

function installGateway() {
  window.Razorpay = class {
    constructor(readonly options: Record<string, unknown>) {}
    open() {
      open(this.options.order_id)
      const modal = this.options.modal as { ondismiss: () => void }
      modal.ondismiss()
    }
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.clearAllMocks()
  scripts.length = 0
  vi.stubGlobal('window', {})
  vi.stubGlobal('document', {
    createElement: () => ({ remove: vi.fn() }),
    head: { appendChild: (script: Script) => scripts.push(script) },
  })
  vi.stubGlobal('fetch', fetchMock)
  getSession.mockResolvedValue({ data: { session: { access_token: 'mock' } } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Razorpay script on a purchase click', () => {
  it('does not contact the gateway on import or when logged out', async () => {
    const { purchaseUnlock } = await import('../src/lib/unlock')
    getSession.mockResolvedValueOnce({ data: { session: null } })
    expect(await purchaseUnlock(input)).toBe('logged-out')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(scripts).toHaveLength(0)
  })

  it('starts one script during checkout and opens only after approval', async () => {
    const { purchaseUnlock, loadRazorpay } = await import('../src/lib/unlock')
    const checkout = Promise.withResolvers<Response>()
    fetchMock.mockReturnValueOnce(checkout.promise)
    const attempt = purchaseUnlock(input)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledWith('/api/checkout', expect.anything())
    expect(scripts).toHaveLength(1)
    expect(scripts[0].src).toBe('https://checkout.razorpay.com/v1/checkout.js')
    const shared = loadRazorpay()
    expect(scripts).toHaveLength(1)
    installGateway()
    scripts[0].onload!()
    expect(await shared).toBe(true)
    expect(open).not.toHaveBeenCalled()
    checkout.resolve(Response.json(order))
    expect(await attempt).toBe('cancelled')
    expect(open).toHaveBeenCalledExactlyOnceWith('order_OK')
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([403, 503])('returns a %i without waiting for the script or opening a modal', async status => {
    const { purchaseUnlock } = await import('../src/lib/unlock')
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'refused' }, { status }))
    expect(await purchaseUnlock(input)).toBe('failed')
    expect(input.onUnlocked).toHaveBeenCalledTimes(0)
    installGateway()
    scripts[0].onload!()
    await vi.advanceTimersByTimeAsync(0)
    expect(open).not.toHaveBeenCalled()
  })

  it.each([
    ['coded already_unlocked', { error: 'already unlocked', code: 'already_unlocked' }],
    ['legacy already unlocked', { error: 'already unlocked' }],
  ])('treats 409 %s as already unlocked without opening a modal', async (_label, body) => {
    const { purchaseUnlock } = await import('../src/lib/unlock')
    fetchMock.mockResolvedValueOnce(Response.json(body, { status: 409 }))
    expect(await purchaseUnlock(input)).toBe('already')
    expect(input.onUnlocked).toHaveBeenCalledTimes(1)
    installGateway()
    scripts[0].onload!()
    await vi.advanceTimersByTimeAsync(0)
    expect(open).not.toHaveBeenCalled()
  })

  it.each([
    ['order_refunded', { error: 'refunded', code: 'order_refunded' }],
    ['open_orders_conflict', { error: 'more than one open order', code: 'open_orders_conflict' }],
    ['price_changed_open_order', { error: 'price changed', code: 'price_changed_open_order' }],
    ['checkout_race', { error: 'race lost', code: 'checkout_race' }],
    ['unknown code', { error: 'conflict', code: 'something_else' }],
    ['legacy refused', { error: 'refused' }],
  ])('treats non-unlock 409 (%s) as failed without unlocking or opening a modal', async (_label, body) => {
    const { purchaseUnlock } = await import('../src/lib/unlock')
    const { toast } = await import('../src/components/ui')
    fetchMock.mockResolvedValueOnce(Response.json(body, { status: 409 }))
    expect(await purchaseUnlock(input)).toBe('failed')
    expect(input.onUnlocked).toHaveBeenCalledTimes(0)
    expect(toast).toHaveBeenCalledWith(body.error, 'err')
    installGateway()
    scripts[0].onload!()
    await vi.advanceTimersByTimeAsync(0)
    expect(open).not.toHaveBeenCalled()
  })

  it('shows a price notice before opening a re-served lower old-price order (#999 item 5)', async () => {
    const { purchaseUnlock } = await import('../src/lib/unlock')
    const { toast } = await import('../src/components/ui')
    const oldOrder = { orderId: 'order_OLD', keyId: 'rzp_test', amountPaise: 30000, code: 'open_order_old_price', pricePaise: 50000 }
    fetchMock.mockResolvedValueOnce(Response.json(oldOrder, { status: 200 }))
    const attempt = purchaseUnlock(input)
    await vi.waitFor(() => { expect(scripts).toHaveLength(1) })
    installGateway()
    scripts[0].onload!()
    expect(await attempt).toBe('cancelled')
    expect(toast).toHaveBeenCalledWith('Your earlier order is still open at ₹300. You pay ₹300.')
    expect(open).toHaveBeenCalledExactlyOnceWith('order_OLD')
  })

  it.each(['blocked', 'timeout', 'missing global'])('lets the buyer retry a script failure (%s)', async failure => {
    const { purchaseUnlock } = await import('../src/lib/unlock')
    fetchMock.mockResolvedValueOnce(Response.json(order)).mockResolvedValueOnce(Response.json(order))
    const attempt = purchaseUnlock(input)
    await vi.advanceTimersByTimeAsync(0)
    if (failure === 'blocked') scripts[0].onerror!()
    if (failure === 'missing global') scripts[0].onload!()
    if (failure === 'timeout') await vi.advanceTimersByTimeAsync(10_000)
    expect(await attempt).toBe('failed')
    expect(scripts[0].remove).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
    const retry = purchaseUnlock(input)
    await vi.advanceTimersByTimeAsync(0)
    expect(scripts).toHaveLength(2)
    installGateway()
    scripts[1].onload!()
    expect(await retry).toBe('cancelled')
    expect(open).toHaveBeenCalledExactlyOnceWith('order_OK')
  })
})

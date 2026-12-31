// Account-wide Routes quota helper tests (`reserveSharedQuota` in quota.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ rpc: vi.fn(), configured: true }))

vi.mock('../src/lib/supabase', () => ({
  get isSupabaseConfigured() {
    return h.configured
  },
  supabase: {
    rpc: (...args: unknown[]) => h.rpc(...args),
  },
}))

import { quotaResetForTests, reserveSharedQuota } from '../src/lib/providers/quota'

function answer(result: { data: unknown; error: unknown }) {
  const then = (ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(ok, fail)
  const abortSignal = vi.fn()
  const builder = { abortSignal, then }
  abortSignal.mockReturnValue(builder)
  return builder
}

beforeEach(() => {
  h.rpc.mockReset()
  h.configured = true
  quotaResetForTests()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('reserveSharedQuota', () => {
  it('grants a unit when the RPC answers true, for the routes SKU', async () => {
    h.rpc.mockReturnValue(answer({ data: true, error: null }))
    await expect(reserveSharedQuota('routes')).resolves.toBe(true)
    expect(h.rpc).toHaveBeenCalledWith('consume_provider_quota', { p_sku: 'routes' })
  })

  it('denies when the RPC answers false, which means the cap is used up', async () => {
    h.rpc.mockReturnValue(answer({ data: false, error: null }))
    await expect(reserveSharedQuota('routes')).resolves.toBe(false)
  })

  it('fails closed on an RPC error', async () => {
    h.rpc.mockReturnValue(answer({ data: null, error: { message: 'boom' } }))
    await expect(reserveSharedQuota('routes')).resolves.toBe(false)
  })

  it('fails closed when the call itself throws', async () => {
    h.rpc.mockImplementation(() => { throw new Error('offline') })
    await expect(reserveSharedQuota('routes')).resolves.toBe(false)
  })

  it('fails closed on an answer that is not the boolean true', async () => {
    h.rpc.mockReturnValue(answer({ data: 'true', error: null }))
    await expect(reserveSharedQuota('routes')).resolves.toBe(false)
    h.rpc.mockReturnValue(answer({ data: null, error: null }))
    await expect(reserveSharedQuota('routes')).resolves.toBe(false)
  })

  it('fails closed without a configured client, and does not call the RPC', async () => {
    h.configured = false
    await expect(reserveSharedQuota('routes')).resolves.toBe(false)
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('fails closed on an aborted signal, and does not call the RPC', async () => {
    const ac = new AbortController()
    ac.abort()
    await expect(reserveSharedQuota('routes', ac.signal)).resolves.toBe(false)
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('passes the caller signal on to the RPC request', async () => {
    const builder = answer({ data: true, error: null })
    h.rpc.mockReturnValue(builder)
    const ac = new AbortController()
    await expect(reserveSharedQuota('routes', ac.signal)).resolves.toBe(true)
    expect(builder.abortSignal).toHaveBeenCalledWith(ac.signal)
  })

  it('leaves SKUs outside the shared set alone: no RPC, and true', async () => {
    await expect(reserveSharedQuota('autocomplete')).resolves.toBe(true)
    expect(h.rpc).not.toHaveBeenCalled()
  })
})

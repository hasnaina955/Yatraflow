import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authUserId } from '../api/_payment-helpers.js'

const answer = (status: number, body: unknown = {}) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

describe('authUserId (#1360)', () => {
  beforeEach(() => vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co'))
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
  const call = () => authUserId('anon', 'token', AbortSignal.timeout(8000))

  it('returns the user id', async () => {
    answer(200, { id: 'user-1' })
    await expect(call()).resolves.toBe('user-1')
  })

  it.each([401, 403])('returns null for %i', async (status) => {
    answer(status)
    await expect(call()).resolves.toBeNull()
  })

  it.each([429, 500, 503])('throws for %i so the caller answers 503', async (status) => {
    answer(status)
    await expect(call()).rejects.toThrow(String(status))
  })
})

import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { buildRequest } from '../api/google-maps.js'

const user = { id: '8914303d-004d-47a3-86f3-bcbc2c3d11cf', email_confirmed_at: '2026-01-01T00:00:00Z' }
const otherUser = { id: '9914303d-004d-47a3-86f3-bcbc2c3d11ce', email_confirmed_at: '2026-01-01T00:00:00Z' }
const atomicReserve = 'https://db.example/rest/v1/rpc/reserve_google_maps_quota'
const atomicRelease = 'https://db.example/rest/v1/rpc/release_google_maps_quota'
const quota = 'https://db.example/rest/v1/rpc/consume_provider_quota'
const daily = 'https://db.example/rest/v1/rpc/consume_google_maps_user_quota'
const auth = 'https://db.example/auth/v1/user'
const googleSearch = 'https://places.googleapis.com/v1/places:searchText'
const request = { method: 'POST', headers: { authorization: 'Bearer user-token' }, body: {
  op: 'text', request: { textQuery: 'Pune restaurants' },
} }

function response() {
  const res = Object.assign(new EventEmitter(), {
    writableEnded: false,
    destroyed: false,
    setHeader: vi.fn(),
    status: vi.fn(),
    json: vi.fn(),
  })
  res.status.mockReturnValue(res)
  res.json.mockImplementation(() => {
    res.writableEnded = true
    return res
  })
  return res
}

function env() {
  vi.stubEnv('GOOGLE_MAPS_DAILY_USER_LIMIT', undefined)
  vi.stubEnv('GOOGLE_MAPS_SERVER_KEY', 'server-test-key')
  vi.stubEnv('SUPABASE_URL', 'https://db.example')
  vi.stubEnv('SUPABASE_ANON_KEY', 'anon-test-key')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test-key')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Google Maps free-tier proxy', () => {
  it.each(['http://db.example', 'https://db.example/nested', 'https://db.example/?key=value', 'https://name@db.example', 'not a URL'])(
    'refuses an invalid backend before sending any credentials (%s)', async backend => {
      env()
      vi.stubEnv('SUPABASE_URL', backend)
      const fetch = vi.fn()
      vi.stubGlobal('fetch', fetch)
      const res = response()
      await handler(request, res)
      expect(res.status).toHaveBeenCalledWith(503)
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it.each([['TimeoutError', 504], ['NetworkError', 502]] as const)(
    'handles an upstream %s without a retry or a quota refund', async (name, expected) => {
      env()
      const fetch = vi.fn()
        .mockResolvedValueOnce(Response.json(user))
        .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
        .mockRejectedValueOnce(new DOMException('Provider connection failed', name))
      vi.stubGlobal('fetch', fetch)
      const res = response()
      await handler(request, res)
      expect(res.status).toHaveBeenCalledWith(expected)
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, atomicReserve, googleSearch])
      expect(fetch.mock.calls.map(([, init]) => init.redirect)).toEqual(['error', 'error', 'error'])
    },
  )

  it('fixes Text Search to Pro even with a malicious client field mask', () => {
    const out = buildRequest('text', {
      textQuery: 'cafes', mask: '*', sku: 'maps_autocomplete',
      searchAlongRouteParameters: { polyline: { encodedPolyline: 'abcd' } },
      routingParameters: { travelMode: 'TRANSIT' }, maxResultCount: 999,
    })
    if (!out) throw new Error('Expected a Text Search request')
    expect(out.sku).toBe('maps_text_pro')
    expect(out.mask).not.toMatch(/\*|openingHours|rating|routingSummaries|photos/i)
    expect(out.body).toEqual({
      textQuery: 'cafes', languageCode: 'en', regionCode: 'IN', maxResultCount: 10,
      searchAlongRouteParameters: { polyline: { encodedPolyline: 'abcd' } },
    })
  })

  it('rejects unknown operations and bad IDs, coordinates or route waypoints', () => {
    expect(buildRequest('photos', { placeId: 'p1' })).toBeNull()
    expect(buildRequest('detail', { placeId: '../../places' })).toBeNull()
    expect(buildRequest('nearby', { locationRestriction: { circle: { center: { latitude: 99, longitude: 15 }, radius: 1000 } } })).toBeNull()
    const point = { location: { latLng: { latitude: 18, longitude: 76 } } }
    expect(buildRequest('route', { origin: point, destination: point, intermediates: Array(11).fill(point) })).toBeNull()
    const route = buildRequest('route', { origin: point, destination: point, travelMode: 'TWO_WHEELER', routingPreference: 'TRAFFIC_AWARE' })
    expect(route?.body).toMatchObject({ travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' })
  })

  it.each([['shared_limit', () => Response.json({ status: 'shared_limit' }), 429], ['unavailable', () => Response.json({}, { status: 500 }), 503]] as const)(
    'does not contact Google when atomic quota is %s', async (_why, quotaResponse, status) => {
      env()
      const fetch = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(quotaResponse())
      vi.stubGlobal('fetch', fetch)
      const res = response()
      await handler(request, res)
      expect(res.status).toHaveBeenCalledWith(status)
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, atomicReserve])
    },
  )

  it('authenticates, reserves atomically for the right SKU, then calls Google', async () => {
    env()
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
      .mockResolvedValueOnce(Response.json({ places: [] }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await handler(request, res)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, atomicReserve, googleSearch])
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      p_user_id: user.id, p_limit: 60, p_sku: 'maps_text_pro',
    })
    expect(fetch.mock.calls[1][1].headers.apikey).toBe('sb_secret_test-key')
    expect(fetch.mock.calls[2][1].headers['X-Goog-Api-Key']).toBe('server-test-key')
    expect(res.json).toHaveBeenCalledWith({ places: [] })
  })

  it('keeps quota and provider destinations fixed when the request contains URL fields', async () => {
    env()
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
      .mockResolvedValueOnce(Response.json({ places: [] }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    const url = 'https://example.invalid/other'
    const input = { textQuery: url, url, backend: url, procedure: 'release_google_maps_quota' }
    await handler({ ...request, body: { op: 'text', url, request: input } }, res)
    expect(res.status).toHaveBeenCalledWith(200)
    expect(fetch.mock.calls.map(([target]) => target)).toEqual([auth, atomicReserve, googleSearch])
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
      textQuery: url, languageCode: 'en', regionCode: 'IN', maxResultCount: 8,
    })
    expect(fetch.mock.calls[2][1].headers).not.toHaveProperty('apikey')
  })

  it('rejects a user over the daily limit atomically without touching shared quota', async () => {
    env()
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(Response.json({ status: 'daily_limit' }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await handler(request, res)
    expect(res.status).toHaveBeenCalledWith(429)
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'MAPS_USER_DAILY_LIMIT' }))
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, atomicReserve])
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      p_user_id: user.id, p_limit: 60, p_sku: 'maps_text_pro',
    })
  })

  it.each([['80', 80], ['800', 60], ['invalid', 60]] as const)(
    'limits the opt-in daily cap (%s) without weakening the shared cap', async (limit, expected) => {
      env()
      vi.stubEnv('GOOGLE_MAPS_DAILY_USER_LIMIT', limit)
      const fetch = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(Response.json({ status: 'shared_limit' }))
      vi.stubGlobal('fetch', fetch)
      const res = response()
      await handler(request, res)
      expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
        p_user_id: user.id, p_limit: expected, p_sku: 'maps_text_pro',
      })
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, atomicReserve])
      expect(res.status).toHaveBeenCalledWith(429)
    },
  )

  it('falls back to legacy two-RPC quota checks when atomic RPC is not yet migrated (404)', async () => {
    env()
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ code: 'PGRST202' }, { status: 404 }))
      .mockResolvedValueOnce(Response.json(true))
      .mockResolvedValueOnce(Response.json(true))
      .mockResolvedValueOnce(Response.json({ places: [] }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await handler(request, res)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, atomicReserve, daily, quota, googleSearch])
    expect(fetch.mock.calls.every(([, init]) => init.redirect === 'error')).toBe(true)
    expect(res.status).toHaveBeenCalledWith(200)
  })

  it('cancels before quota reservation and upstream dispatch when client disconnects during auth', async () => {
    env()
    let releaseAuth!: (res: Response) => void
    let authSignal: AbortSignal | undefined
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      if (url === auth) {
        authSignal = init?.signal as AbortSignal
        return new Promise<Response>(resolve => { releaseAuth = resolve })
      }
      throw new Error(`Unexpected fetch to ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    const req = Object.assign(new EventEmitter(), request)
    const res = response()
    const pending = handler(req, res)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    res.emit('close')
    expect(authSignal?.aborted).toBe(true)
    releaseAuth(Response.json(user))
    await pending
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth])
    expect(res.status).toHaveBeenCalledWith(499)
  })

  it('releases atomic reservation and skips Google if client disconnects before upstream dispatch', async () => {
    env()
    let releaseReserve!: (res: Response) => void
    const fetch = vi.fn((url: string, _init?: RequestInit) => {
      if (url === auth) return Promise.resolve(Response.json(user))
      if (url === atomicReserve) return new Promise<Response>(resolve => { releaseReserve = resolve })
      if (url === atomicRelease) return Promise.resolve(new Response(null, { status: 204 }))
      throw new Error(`Unexpected fetch to ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    const ac = new AbortController()
    const res = response()
    const pending = handler({ ...request, signal: ac.signal }, res)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(atomicReserve, expect.anything()))
    ac.abort()
    expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(false)
    releaseReserve(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
    await pending
    expect(fetch).toHaveBeenCalledWith(atomicRelease, expect.objectContaining({ redirect: 'error' }))
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, atomicReserve, atomicRelease])
    expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toEqual({
      p_user_id: user.id,
      p_sku: 'maps_text_pro',
      p_day: '2026-12-14',
      p_month: '2026-12-01',
      p_release_daily: true,
      p_release_shared: true,
    })
    expect(fetch).not.toHaveBeenCalledWith(googleSearch, expect.anything())
    expect(res.status).toHaveBeenCalledWith(499)
  })

  it('deduplicates concurrent in-flight requests by authenticated owner and query', async () => {
    env()
    let releaseGoogle!: (res: Response) => void
    const fetch = vi.fn((url: string) => {
      if (url === auth) return Promise.resolve(Response.json(user))
      if (url === atomicReserve) return Promise.resolve(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
      if (url === googleSearch) return new Promise<Response>(resolve => { releaseGoogle = resolve })
      throw new Error(`Unexpected fetch to ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    const res1 = response()
    const res2 = response()
    const p1 = handler(request, res1)
    const p2 = handler(request, res2)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(googleSearch, expect.anything()))
    releaseGoogle(Response.json({ places: [{ id: 'p1' }] }))
    await Promise.all([p1, p2])
    expect(fetch.mock.calls.filter(([url]) => url === atomicReserve)).toHaveLength(1)
    expect(fetch.mock.calls.filter(([url]) => url === googleSearch)).toHaveLength(1)
    expect(res1.json).toHaveBeenCalledWith({ places: [{ id: 'p1' }] })
    expect(res2.json).toHaveBeenCalledWith({ places: [{ id: 'p1' }] })
  })

  it('keeps an in-flight call alive when one subscriber disconnects while another stays connected', async () => {
    env()
    let releaseGoogle!: (res: Response) => void
    let upstreamSignal: AbortSignal | undefined
    const fetch = vi.fn((url: string, init?: RequestInit) => {
      if (url === auth) return Promise.resolve(Response.json(user))
      if (url === atomicReserve) return Promise.resolve(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
      if (url === googleSearch) {
        upstreamSignal = init?.signal as AbortSignal
        return new Promise<Response>(resolve => { releaseGoogle = resolve })
      }
      throw new Error(`Unexpected fetch to ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    const ac1 = new AbortController()
    const res1 = response()
    const res2 = response()
    const p1 = handler({ ...request, signal: ac1.signal }, res1)
    const p2 = handler(request, res2)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(googleSearch, expect.anything()))
    ac1.abort()
    await p1
    expect(upstreamSignal?.aborted).toBe(false)
    releaseGoogle(Response.json({ places: [{ id: 'shared' }] }))
    await p2
    expect(res1.status).toHaveBeenCalledWith(499)
    expect(res2.status).toHaveBeenCalledWith(200)
    expect(res2.json).toHaveBeenCalledWith({ places: [{ id: 'shared' }] })
  })

  it('does not deduplicate concurrent requests across different authenticated owners', async () => {
    env()
    let authCalls = 0
    const fetch = vi.fn((url: string) => {
      if (url === auth) return Promise.resolve(Response.json(++authCalls === 1 ? user : otherUser))
      if (url === atomicReserve) return Promise.resolve(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
      if (url === googleSearch) return Promise.resolve(Response.json({ places: [] }))
      throw new Error(`Unexpected fetch to ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    await Promise.all([handler(request, response()), handler(request, response())])
    expect(fetch.mock.calls.filter(([url]) => url === googleSearch)).toHaveLength(2)
  })

  it.each([
    ['2', 2000, '2'],
    ['3600', 5000, '5'],
    ['0.45', 450, '1'],
    ['0', 250, '1'],
    ['1'.repeat(1000), 1000, '1'],
    [null, 1000, '1'],
  ] as const)(
    'distinguishes upstream HTTP 429 (Retry-After: %s) from 502 connectivity failures with bounded delay',
    async (retryHeader, expectedMs, expectedHeader) => {
      env()
      const headers = retryHeader ? { 'Retry-After': retryHeader } : undefined
      const fetch = vi.fn()
        .mockResolvedValueOnce(Response.json(user))
        .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
        .mockResolvedValueOnce(new Response('{}', { status: 429, headers }))
      vi.stubGlobal('fetch', fetch)
      const res = response()
      await handler(request, res)
      expect(res.status).toHaveBeenCalledWith(429)
      expect(res.setHeader).toHaveBeenCalledWith('Retry-After', expectedHeader)
      expect(res.json).toHaveBeenCalledWith({
        code: 'MAPS_UPSTREAM_RATE_LIMIT',
        error: 'Map provider rate limited',
        retryAfterMs: expectedMs,
      })
    },
  )

  it('maps non-429 upstream failures to 502 instead of 429', async () => {
    env()
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-14', month: '2026-12-01' }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await handler(request, res)
    expect(res.status).toHaveBeenCalledWith(502)
    expect(res.json).toHaveBeenCalledWith({ error: 'Map provider unavailable' })
  })

  it('rejects missing or invalid authentication before reserving anything', async () => {
    env()
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    for (const headers of [{}, request.headers]) {
      const res = response()
      await handler({ ...request, headers }, res)
      expect(res.status).toHaveBeenCalledWith(401)
    }
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth])
  })

  it.each([
    ['anonymous', { ...user, is_anonymous: true }],
    ['unconfirmed', { id: user.id }],
  ] as const)('rejects an %s account before reserving anything', async (_why, authUser) => {
    env()
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(authUser))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await handler(request, res)
    expect(res.status).toHaveBeenCalledWith(403)
    expect(res.json).toHaveBeenCalledWith({ code: 'MAPS_ACCOUNT_UNVERIFIED', error: 'Confirm your account to use Google Maps' })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth])
  })
})

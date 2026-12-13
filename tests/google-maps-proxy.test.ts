import { afterEach, describe, expect, it, vi } from 'vitest'
import handler, { buildRequest } from '../api/google-maps.js'

const user = { id: '8914303d-004d-47a3-86f3-bcbc2c3d11cf', email_confirmed_at: '2026-01-01T00:00:00Z' }
const quota = 'https://db.example/rest/v1/rpc/consume_provider_quota'
const daily = 'https://db.example/rest/v1/rpc/consume_google_maps_user_quota'
const auth = 'https://db.example/auth/v1/user'
const request = { method: 'POST', headers: { authorization: 'Bearer user-token' }, body: {
  op: 'text', request: { textQuery: 'Pune restaurants' },
} }

function response() {
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() }
  res.status.mockReturnValue(res)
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

  it.each([['reached', () => Response.json(false), 429], ['unavailable', () => Response.json(false, { status: 500 }), 503]] as const)(
    'does not contact Google when quota is %s', async (_why, quotaResponse, status) => {
      env()
      const fetch = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(Response.json(true)).mockResolvedValueOnce(quotaResponse())
      vi.stubGlobal('fetch', fetch)
      const res = response()
      await handler(request, res)
      expect(res.status).toHaveBeenCalledWith(status)
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, daily, quota])
    },
  )

  it('authenticates, reserves exactly one correct SKU, then calls Google', async () => {
    env()
    const google = 'https://places.googleapis.com/v1/places:searchText'
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(Response.json(true)).mockResolvedValueOnce(Response.json(true)).mockResolvedValueOnce(Response.json({ places: [] }))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await handler(request, res)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, daily, quota, google])
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ p_sku: 'maps_text_pro' })
    expect(fetch.mock.calls[1][1].headers.apikey).toBe('sb_secret_test-key')
    expect(fetch.mock.calls[3][1].headers['X-Goog-Api-Key']).toBe('server-test-key')
    expect(res.json).toHaveBeenCalledWith({ places: [] })
  })

  it('rejects a user over the daily limit before the shared quota', async () => {
    env()
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(user)).mockResolvedValueOnce(Response.json(false))
    vi.stubGlobal('fetch', fetch)
    const res = response()
    await handler(request, res)
    expect(res.status).toHaveBeenCalledWith(429)
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'MAPS_USER_DAILY_LIMIT' }))
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, daily])
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ p_user_id: user.id, p_limit: 60 })
  })

  it.each([['80', 80], ['800', 60], ['invalid', 60]] as const)(
    'limits the opt-in daily cap (%s) without weakening the shared cap', async (limit, expected) => {
      env()
      vi.stubEnv('GOOGLE_MAPS_DAILY_USER_LIMIT', limit)
      const fetch = vi.fn().mockResolvedValueOnce(Response.json(user))
        .mockResolvedValueOnce(Response.json(true)).mockResolvedValueOnce(Response.json(false))
      vi.stubGlobal('fetch', fetch)
      const res = response()
      await handler(request, res)
      expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ p_user_id: user.id, p_limit: expected })
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([auth, daily, quota])
      expect(res.status).toHaveBeenCalledWith(429)
    },
  )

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

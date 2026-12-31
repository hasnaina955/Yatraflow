import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodePolyline } from '../src/lib/providers/polyline'
import handler, { buildOlaRequest, splitOlaOverviewPolyline } from '../api/ola-routes.js'
import { olaRoute } from '../src/lib/providers/olaRoutes'

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'user-token' } } }) } },
}))

const user = { id: '8914303d-004d-47a3-86f3-bcbc2c3d11cf', email_confirmed_at: '2026-01-01T00:00:00Z' }
const unverifiedUser = { id: '8914303d-004d-47a3-86f3-bcbc2c3d11cf', email_confirmed_at: null, phone_confirmed_at: null }
const atomicReserve = 'https://db.example/rest/v1/rpc/reserve_google_maps_quota'
const atomicRelease = 'https://db.example/rest/v1/rpc/release_google_maps_quota'
const auth = 'https://db.example/auth/v1/user'

const A = { lat: 19.076, lng: 72.8777 }
const B = { lat: 18.9894, lng: 73.1175 }
const C = { lat: 18.7544, lng: 73.4063 }
const D = { lat: 18.5204, lng: 73.8568 }

function makeReq(overrides: Record<string, unknown> = {}) {
  const body = { origin: A, destination: C, waypoints: [B] }
  return {
    method: 'POST',
    headers: { authorization: 'Bearer user-token', 'content-length': String(Buffer.byteLength(JSON.stringify(body))) },
    body,
    ...overrides,
  }
}

function makeRes() {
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

function stubEnv() {
  vi.stubEnv('GOOGLE_MAPS_DAILY_USER_LIMIT', undefined)
  vi.stubEnv('OLA_MAPS_API_KEY', 'ola-secret-test-key')
  vi.stubEnv('SUPABASE_URL', 'https://db.example')
  vi.stubEnv('SUPABASE_ANON_KEY', 'anon-test-key')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_test-key')
}

function olaResponse(
  coords: [number, number][],
  legs: { distance: number; duration: number; end: { lat: number; lng: number } }[],
) {
  return {
    status: 'SUCCESS',
    routes: [{
      summary: '',
      copyrights: 'OLA Map data ©2024',
      overview_polyline: encodePolyline(coords),
      legs: legs.map(l => ({
        distance: l.distance,
        duration: l.duration,
        start_location: { lat: coords[0][1], lng: coords[0][0] },
        end_location: l.end,
        steps: [],
      })),
    }],
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('buildOlaRequest', () => {
  it('builds a POST target for /routing/v1/directions (never /directions/basic)', () => {
    const req = buildOlaRequest({ origin: A, destination: D, waypoints: [B, C] }, 'ola-secret-test-key')
    expect(req).not.toBeNull()
    const u = new URL(req!.url)
    expect(u.origin).toBe('https://api.olamaps.io')
    expect(u.pathname).toBe('/routing/v1/directions')
    expect(u.pathname).not.toContain('basic')
    expect(u.searchParams.get('origin')).toBe(`${A.lat},${A.lng}`)
    expect(u.searchParams.get('destination')).toBe(`${D.lat},${D.lng}`)
    expect(u.searchParams.get('waypoints')).toBe(`${B.lat},${B.lng}|${C.lat},${C.lng}`)
    expect(u.searchParams.get('overview')).toBe('full')
    expect(u.searchParams.get('api_key')).toBe('ola-secret-test-key')
  })

  it('rejects malformed, out-of-range, Null-Island coordinates, and >10 waypoints', () => {
    expect(buildOlaRequest({ origin: { lat: 0, lng: 0 }, destination: B }, 'k')).toBeNull()
    expect(buildOlaRequest({ origin: { lat: 91, lng: 72 }, destination: B }, 'k')).toBeNull()
    expect(buildOlaRequest({ origin: { lat: 19, lng: 181 }, destination: B }, 'k')).toBeNull()
    expect(buildOlaRequest({ origin: { lat: '19' as unknown as number, lng: 72 }, destination: B }, 'k')).toBeNull()
    expect(buildOlaRequest({ origin: A, destination: B, waypoints: Array(11).fill(C) }, 'k')).toBeNull()
    expect(buildOlaRequest({ origin: A, destination: B, waypoints: 'bad' as unknown as [] }, 'k')).toBeNull()
  })
})

describe('splitOlaOverviewPolyline', () => {
  it('splits forward-only along a normal multi-leg route', () => {
    const line: [number, number][] = [
      [A.lng, A.lat], [72.95, 19.04], [B.lng, B.lat],
      [73.25, 18.88], [C.lng, C.lat],
      [73.60, 18.65], [D.lng, D.lat],
    ]
    const slices = splitOlaOverviewPolyline(line, [
      { end_location: B }, { end_location: C }, { end_location: D },
    ])
    expect(slices).not.toBeNull()
    expect(slices).toHaveLength(3)
    expect(slices![0]).toEqual([[A.lng, A.lat], [72.95, 19.04], [B.lng, B.lat]])
    expect(slices![1]).toEqual([[B.lng, B.lat], [73.25, 18.88], [C.lng, C.lat]])
    expect(slices![2]).toEqual([[C.lng, C.lat], [73.60, 18.65], [D.lng, D.lat]])
  })

  it('handles a loop A -> B -> A without collapsing leg 1 onto index 0', () => {
    const line: [number, number][] = [
      [A.lng, A.lat], [72.95, 19.04], [B.lng, B.lat], [73.01, 19.02], [A.lng, A.lat],
    ]
    const slices = splitOlaOverviewPolyline(line, [
      { end_location: B }, { end_location: A },
    ])
    expect(slices).not.toBeNull()
    expect(slices).toHaveLength(2)
    expect(slices![0]).toEqual([[A.lng, A.lat], [72.95, 19.04], [B.lng, B.lat]])
    expect(slices![1]).toEqual([[B.lng, B.lat], [73.01, 19.02], [A.lng, A.lat]])
  })

  it('handles a waypoint passed twice (A -> B -> C -> B -> A) by choosing each forward visit', () => {
    const line: [number, number][] = [
      [A.lng, A.lat],
      [72.95, 19.04],
      [B.lng, B.lat],
      [73.25, 18.88],
      [C.lng, C.lat],
      [73.24, 18.89],
      [B.lng, B.lat],
      [72.94, 19.05],
      [A.lng, A.lat],
    ]
    const slices = splitOlaOverviewPolyline(line, [
      { end_location: B },
      { end_location: C },
      { end_location: B },
      { end_location: A },
    ])
    expect(slices).not.toBeNull()
    expect(slices).toHaveLength(4)
    expect(slices![0].length).toBe(3)
    expect(slices![1].length).toBe(3)
    expect(slices![2].length).toBe(3)
    expect(slices![3].length).toBe(3)
    expect(slices![0][2]).toEqual([B.lng, B.lat])
    expect(slices![1][2]).toEqual([C.lng, C.lat])
    expect(slices![2][2]).toEqual([B.lng, B.lat])
    expect(slices![3][2]).toEqual([A.lng, A.lat])
  })

  it('ignores an earlier overpass ~100m from the waypoint in favour of the real vertex', () => {
    // 0.0009 deg lat ≈ 100m north of B
    const overpass: [number, number] = [B.lng, B.lat + 0.0009]
    const line: [number, number][] = [
      [A.lng, A.lat], overpass, [73.25, 18.88], [B.lng, B.lat], [C.lng, C.lat],
    ]
    const slices = splitOlaOverviewPolyline(line, [
      { end_location: B }, { end_location: C },
    ])
    expect(slices).not.toBeNull()
    expect(slices![0]).toHaveLength(4)
    expect(slices![0][3]).toEqual([B.lng, B.lat])
    expect(slices![1]).toEqual([[B.lng, B.lat], [C.lng, C.lat]])
  })

  it('returns null when a leg end_location is >150m from the polyline', () => {
    const line: [number, number][] = [[A.lng, A.lat], [C.lng, C.lat]]
    const farPoint = { lat: B.lat, lng: B.lng + 0.02 }
    expect(splitOlaOverviewPolyline(line, [{ end_location: farPoint }])).toBeNull()
  })
})

describe('api/ola-routes handler', () => {
  it('rejects a parsed body without a trustworthy byte count before auth', async () => {
    stubEnv()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const body = JSON.parse(' '.repeat(60000) + JSON.stringify(makeReq().body))
    for (const length of [undefined, 'NaN', '0', '1e3']) {
      const res = makeRes()
      await handler(makeReq({ body, headers: { authorization: 'Bearer user-token', 'content-length': length } }), res)
      expect(res.status).toHaveBeenCalledWith(400)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('accepts the app JSON POST with the byte count supplied by Fetch over HTTP', async () => {
    stubEnv()
    vi.stubEnv('VITE_OLA_ROUTES', 'on')
    vi.stubGlobal('location', { protocol: 'http:' })
    const send = globalThis.fetch
    const upstream = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-31', month: '2026-12-01' }))
      .mockResolvedValueOnce(Response.json(olaResponse([[A.lng, A.lat], [B.lng, B.lat]], [
        { distance: 36580, duration: 3021, end: B },
      ])))
    const server = createServer(async (req, res) => {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const reply = makeRes()
      await handler(Object.assign(req, { body: JSON.parse(raw) }), reply)
      res.writeHead(reply.status.mock.calls[0][0], { Connection: 'close' })
      res.end(JSON.stringify(reply.json.mock.calls[0][0]))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Missing test port')
      vi.stubGlobal('fetch', (url: string, init: RequestInit) => url === '/api/ola-routes'
        ? send(`http://127.0.0.1:${address.port}${url}`, init) : upstream(url, init))
      expect((await olaRoute(A, B)).legs[0].km).toBeCloseTo(36.58)
    } finally {
      server.close()
      server.closeAllConnections()
    }
  })

  it('rejects non-POST requests and unauthenticated or unverified callers', async () => {
    stubEnv()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)

    const getRes = makeRes()
    await handler(makeReq({ method: 'GET' }), getRes)
    expect(getRes.status).toHaveBeenCalledWith(405)

    const noAuthRes = makeRes()
    await handler(makeReq({ headers: {} }), noAuthRes)
    expect(noAuthRes.status).toHaveBeenCalledWith(401)
    expect(fetch).not.toHaveBeenCalled()

    fetch.mockResolvedValueOnce(Response.json(unverifiedUser))
    const unvRes = makeRes()
    await handler(makeReq(), unvRes)
    expect(unvRes.status).toHaveBeenCalledWith(403)
    expect(unvRes.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'MAPS_ACCOUNT_UNVERIFIED' }))
  })

  it('reserves quota with sku ola_routes, returns only per-leg km/min/coords, and leaks no key or URL', async () => {
    stubEnv()
    const line: [number, number][] = [[A.lng, A.lat], [B.lng, B.lat], [C.lng, C.lat]]
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-31', month: '2026-12-01' }))
      .mockResolvedValueOnce(Response.json(olaResponse(line, [
        { distance: 36580, duration: 3021, end: B },
        { distance: 50093, duration: 1800, end: C },
      ])))
    vi.stubGlobal('fetch', fetch)

    const res = makeRes()
    await handler(makeReq(), res)

    expect(res.status).toHaveBeenCalledWith(200)
    const reserveCall = fetch.mock.calls.find(([url]) => url === atomicReserve)
    expect(JSON.parse(reserveCall![1].body)).toEqual({
      p_user_id: user.id,
      p_limit: 60,
      p_sku: 'ola_routes',
    })
    const upstreamCall = fetch.mock.calls[2]
    expect(upstreamCall[1].method).toBe('POST')
    expect(upstreamCall[1].redirect).toBe('error')

    const payload = res.json.mock.calls[0][0]
    expect(Object.keys(payload)).toEqual(['legs'])
    expect(payload.legs).toHaveLength(2)
    expect(payload.legs[0].km).toBeCloseTo(36.58, 3)
    expect(payload.legs[0].min).toBeCloseTo(3021 / 60, 3)
    expect(payload.legs[0].coords).toEqual([[A.lng, A.lat], [B.lng, B.lat]])
    const serialized = JSON.stringify(payload)
    expect(serialized).not.toContain('ola-secret-test-key')
    expect(serialized).not.toContain('olamaps.io')
    expect(serialized).not.toContain('copyrights')
  })

  it('returns MAPS_USER_DAILY_LIMIT on daily quota refusal without calling Ola', async () => {
    stubEnv()
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ status: 'daily_limit' }))
    vi.stubGlobal('fetch', fetch)

    const res = makeRes()
    await handler(makeReq(), res)
    expect(res.status).toHaveBeenCalledWith(429)
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      code: 'MAPS_USER_DAILY_LIMIT',
      resetAt: expect.any(Number),
    }))
    expect(fetch.mock.calls.map(([u]) => u)).toEqual([auth, atomicReserve])
  })

  it('does not leak the key or upstream URL on upstream failure, and does not refund after dispatch', async () => {
    stubEnv()
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(Response.json({ status: 'granted', day: '2026-12-31', month: '2026-12-01' }))
      .mockRejectedValueOnce(new Error('failed https://api.olamaps.io/routing/v1/directions?api_key=ola-secret-test-key'))
    vi.stubGlobal('fetch', fetch)

    const res = makeRes()
    await handler(makeReq(), res)
    expect(res.status).toHaveBeenCalledWith(502)
    const serialized = JSON.stringify(res.json.mock.calls[0][0])
    expect(serialized).not.toContain('ola-secret-test-key')
    expect(serialized).not.toContain('olamaps.io')
    expect(fetch.mock.calls.map(([u]) => u)).not.toContain(atomicRelease)
  })
})

describe('route integrity and admission', () => {
  const points = [A, B, C, D].map(p => [p.lng, p.lat] as [number, number])
  const [a, b, c, d] = points
  const end = (p: typeof A) => ({ end_location: p, distance: 1000 })

  it('keeps the final loop and refuses a tail that misses the destination', () => {
    const line = [a, b, c, b]
    expect(splitOlaOverviewPolyline(line, [end(B)])).toEqual([line])
    expect(splitOlaOverviewPolyline([a, b, c], [end(B)])).toBeNull()
  })

  it('prefers the exact waypoint over an earlier pass 11 metres away', () => {
    const near = [B.lng, B.lat + 0.0001]
    expect(splitOlaOverviewPolyline([a, near, c, b, d], [end(B), end(D)]))
      .toEqual([[a, near, c, b], [b, d]])
  })

  it('refuses a collapsed positive leg and a missing intermediate snap', () => {
    expect(splitOlaOverviewPolyline([a, b], [end(B), end(B)])).toBeNull()
    expect(splitOlaOverviewPolyline([a, b, b], [end(B), end(B)])).toBeNull()
    expect(splitOlaOverviewPolyline([a, c, d], [end(B), end(D)])).toBeNull()
  })

  it('cuts sparse straight sections at the projected waypoint', () => {
    const line = [[77, 10], [77.02, 10]]
    expect(splitOlaOverviewPolyline(line, [end({ lat: 10, lng: 77.01 }), end({ lat: 10, lng: 77.02 })]))
      .toEqual([[[77, 10], [77.01, 10]], [[77.01, 10], [77.02, 10]]])
  })

  it('requires the atomic reservation before dispatch', async () => {
    stubEnv()
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(user))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValue(Response.json(true))
    vi.stubGlobal('fetch', fetch)
    const res = makeRes()
    await handler(makeReq(), res)
    expect(res.status).toHaveBeenCalledWith(503)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('rejects extra keys and over-limit UTF-8 payloads before auth in both forms', async () => {
    stubEnv()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const body = makeReq().body
    const oversized = makeRes()
    await handler(makeReq({ headers: { ...makeReq().headers, 'content-length': '60001' } }), oversized)
    expect(oversized.status).toHaveBeenCalledWith(400)
    const padded = makeRes()
    await handler(makeReq({ body: ' '.repeat(60000) + JSON.stringify(body) }), padded)
    expect(padded.status).toHaveBeenCalledWith(400)
    for (const value of [{ ...body, unknown: true }, { ...body, origin: { ...A, extra: true } },
      { ...body, waypoints: null }, { ...body, padding: 'x'.repeat(60001) },
      { ...body, padding: '₹'.repeat(21000) }]) {
      for (const payload of [value, JSON.stringify(value)]) {
        const res = makeRes()
        await handler(makeReq({ body: payload }), res)
        expect(res.status).toHaveBeenCalledWith(400)
      }
    }
    expect(fetch).not.toHaveBeenCalled()
  })
})

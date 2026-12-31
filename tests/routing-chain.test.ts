// Exercise the Ola routing facade under mocks, independent of the app's map policy.
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'ola-test-token', user: { id: 'ola-test-user' } } },
      }),
    },
  },
}))

// ============ The routing layer's chain request + session leg cache ============
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routePath, clearRouteCacheForTests, routeCacheSizeForTests } from '../src/lib/routing'
import { resetOlaRoutesTransportForTests } from '../src/lib/providers/olaRoutes'
import { getAssumptions } from '../src/lib/engine'
import { echoShape, round5, type LatLngPoint } from './helpers/googleRoutesEcho'

const A = { lat: 10.0, lng: 77.0 }
const B = { lat: 10.1, lng: 77.1 }
const C = { lat: 10.2, lng: 77.2 }
const D = { lat: 10.3, lng: 77.3 }
const E = { lat: 10.4, lng: 77.4 }
const F = { lat: 10.5, lng: 77.5 }

const asm = getAssumptions({ transportMode: 'car' })

interface OlaReqBody {
  origin: LatLngPoint
  destination: LatLngPoint
  waypoints?: LatLngPoint[]
}

const pointsOf = (body: OlaReqBody): LatLngPoint[] => [
  body.origin,
  ...(body.waypoints ?? []),
  body.destination,
]

let requests: OlaReqBody[] = []

const legShape = (a: LatLngPoint, b: LatLngPoint) => round5(echoShape([a, b]))

function olaAnswer(pts: LatLngPoint[], legCount = pts.length - 1): Response {
  const legs = Array.from({ length: legCount }, (_, i) => ({
    km: 10 + i,
    min: 15 + i,
    coords: echoShape([pts[i] ?? pts[0], pts[i + 1] ?? pts[pts.length - 1]]),
  }))
  return Response.json({ legs })
}

function stubOla(handler: (pts: LatLngPoint[]) => Response | Promise<Response> = pts => olaAnswer(pts)): void {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url !== '/api/ola-routes') throw new Error('unexpected fetch: ' + url)
    const body = JSON.parse(String(init?.body ?? '{}')) as OlaReqBody
    requests.push(body)
    return handler(pointsOf(body))
  }))
}

const same = (pts: LatLngPoint[], want: LatLngPoint[]): boolean =>
  pts.length === want.length && pts.every((p, i) => p.lat === want[i].lat && p.lng === want[i].lng)

beforeEach(() => {
  clearRouteCacheForTests()
  resetOlaRoutesTransportForTests()
  requests = []
  vi.stubEnv('VITE_OLA_ROUTES', 'on')
  vi.stubGlobal('location', { protocol: 'https:' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  resetOlaRoutesTransportForTests()
  clearRouteCacheForTests()
})

describe('routePath as one chain request', () => {
  it('measures a whole corridor in ONE Ola request and splits per-leg geometry', async () => {
    stubOla()
    const legs = await routePath([A, B, C], asm)
    expect(legs.length).toBe(2)
    expect(legs.every(l => l.source === 'ola')).toBe(true)
    expect(round5(legs[0].geometry)).toEqual(legShape(A, B))
    expect(round5(legs[1].geometry)).toEqual(legShape(B, C))
    expect(requests.length).toBe(1)
    expect(same(pointsOf(requests[0]), [A, B, C])).toBe(true)
  })

  it('chunks a long corridor (over 12 waypoints) into sub-requests', async () => {
    stubOla()
    const pts = Array.from({ length: 40 }, (_, i) => ({ lat: 10 + i * 0.01, lng: 77 + i * 0.01 }))
    const legs = await routePath(pts, asm)
    expect(legs.length).toBe(39)
    expect(legs.every(l => l.source === 'ola')).toBe(true)
    expect(requests.length).toBe(4)
  })

  it('does not split a proxy refusal into per-leg requests', async () => {
    stubOla(pts => same(pts, [A, B, C]) ? olaAnswer(pts, 1) : olaAnswer(pts))
    const legs = await routePath([A, B, C], asm)
    expect(legs.length).toBe(2)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
    expect(legs.transportFailed).toBe(true)
    expect(requests.length).toBe(1)
  })

  it('degrades unmeasured legs to the engine estimate — never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    const legs = await routePath([A, B, C], asm)
    expect(legs.length).toBe(2)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
  })
})

describe('the session leg cache', () => {
  it('a measured span is not re-fetched on the next routePath over the same legs', async () => {
    stubOla()
    await routePath([A, B, C], asm)
    expect(requests.length).toBe(1)
    await routePath([A, B, C], asm)
    expect(requests.length).toBe(1)
    expect(routeCacheSizeForTests()).toBe(2)
    await routePath([C, D], asm)
    expect(requests.length).toBe(2)
    expect(same(pointsOf(requests[1]), [C, D])).toBe(true)
  })

  it.each([
    { name: 'cached B→C between missing AB and CD', points: [A, B, C, D], cached: [1], span: [A, B, C, D] },
    { name: 'a hole at the start with only B→C cached', points: [A, B, C], cached: [1], span: [A, B] },
    { name: 'multiple cached holes (BC and DE)', points: [A, B, C, D, E, F], cached: [1, 3], span: [A, B, C, D, E, F] },
    { name: 'a nonzero span start with a cached hole', points: [A, B, C, D, E], cached: [0, 2], span: [B, C, D, E] },
    { name: 'a fully cold cache', points: [A, B, C, D], cached: [], span: [A, B, C, D] },
  ])('assigns and caches each span leg correctly: $name', async ({ points, cached, span }) => {
    stubOla()
    for (const i of cached) await routePath(points.slice(i, i + 2), asm)
    expect(routeCacheSizeForTests()).toBe(cached.length)
    requests.length = 0

    const legs = await routePath(points, asm)
    expect(legs.length).toBe(points.length - 1)
    expect(legs.every(l => l.source === 'ola')).toBe(true)
    expect(requests.length).toBe(1)
    expect(same(pointsOf(requests[0]), span)).toBe(true)
    for (let i = 0; i < points.length - 1; i++) {
      const geometry = legShape(points[i], points[i + 1])
      expect.soft(round5(legs[i].geometry)).toEqual(geometry)
      const hit = await routePath([points[i], points[i + 1]], asm)
      expect.soft(round5(hit[0].geometry)).toEqual(geometry)
    }
    expect(requests.length).toBe(1)
    expect(routeCacheSizeForTests()).toBe(points.length - 1)
  })

  it('estimate legs are never cached — a failed leg can recover', async () => {
    let down = true
    stubOla(pts => {
      if (down) throw new TypeError('Failed to fetch')
      return olaAnswer(pts)
    })
    const first = await routePath([A, B], asm)
    expect(first[0].source).toBe('estimate')
    expect(routeCacheSizeForTests()).toBe(0)
    down = false
    const second = await routePath([A, B], asm)
    expect(second[0].source).toBe('ola')
    expect(routeCacheSizeForTests()).toBe(1)
  })

  it('cache entries are keyed by transport mode', async () => {
    stubOla()
    await routePath([A, B], asm)
    await routePath([A, B], getAssumptions({ transportMode: 'motorcycle' }))
    expect(requests.length).toBe(2)
    expect(routeCacheSizeForTests()).toBe(2)
  })
})

describe('abort propagation', () => {
  it('an aborted signal stops the in-flight chain request', async () => {
    const ac = new AbortController()
    let sawSignal: AbortSignal | null = null
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      sawSignal = init?.signal ?? null
      await new Promise(r => setTimeout(r, 30))
      throw new Error('should not matter — caller aborts first')
    }))
    const p = routePath([A, B, C], asm, ac.signal)
    ac.abort()
    const legs = await p
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
    await new Promise(r => setTimeout(r, 5))
    expect(sawSignal).not.toBeNull()
    expect(sawSignal!.aborted).toBe(true)
  })
})

describe('coordinate boundary guard (untyped Supabase rows)', () => {
  it('batches the valid spans on both sides of one invalid pin and reuses them', async () => {
    stubOla()
    const points = Array.from({ length: 26 }, (_, i) => ({ lat: 20, lng: 75 + i / 100 }))
    points[12] = { lat: 0, lng: 0 }
    const legs = await routePath(points, asm)
    expect(requests.map(req => pointsOf(req).length)).toEqual([12, 12, 2])
    expect(legs.map((leg, i) => leg.source === 'estimate' ? i : -1).filter(i => i >= 0)).toEqual([11, 12])
    expect(legs.failure?.reason).toBe('validation')
    await routePath(points, asm)
    expect(requests).toHaveLength(3)
  })

  it('a non-numeric coordinate never reaches a request', async () => {
    stubOla()
    const bad = { lat: '12.9', lng: '77.6' } as unknown as { lat: number; lng: number }
    const legs = await routePath([A, bad, C], asm)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
    expect(requests.length).toBe(0)
  })

  it('an out-of-range coordinate (raw Supabase lat < -90) never reaches a request', async () => {
    stubOla()
    const bad = { lat: -999.5, lng: 77.0 }
    const legs = await routePath([A, bad, C], asm)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
    expect(requests.length).toBe(0)
  })

  it('boundary values stay legal (-90/±180 pass through and are requested)', async () => {
    stubOla()
    const edge = { lat: -90, lng: 180 }
    const legs = await routePath([A, edge, C], asm)
    expect(legs.filter(l => l.source === 'ola').length).toBe(2)
    expect(requests.length).toBe(1)
    expect(pointsOf(requests[0])[1]).toEqual(edge)
  })
})

describe('chain geometry is cut at each waypoint', () => {
  it('each leg starts where the one before it ends, and keeps its interior points', async () => {
    stubOla()
    const pts = [A, B, C, D, E]
    const legs = await routePath(pts, asm)
    expect(legs.length).toBe(4)
    legs.forEach((leg, i) => {
      const g = round5(leg.geometry)
      expect(g.length).toBe(3)
      expect(g[0]).toEqual(round5([[pts[i].lng, pts[i].lat]])[0])
      expect(g[2]).toEqual(round5([[pts[i + 1].lng, pts[i + 1].lat]])[0])
      if (i > 0) expect(g[0]).toEqual(round5(legs[i - 1].geometry)[2])
    })
  })
})

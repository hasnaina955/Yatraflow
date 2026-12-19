// Exercise the provider under mocks, independent of the app's map policy.
vi.mock('../src/lib/appRoadPolicy', () => ({ appRoadMeasurementEnabled: () => true }))

// The account-wide Routes quota asks Supabase before each Google request. These
// tests drive the Google path, so the shared counter always grants here. The
// fail-closed cases are covered in tests/shared-routes-quota.test.ts.
vi.mock('../src/lib/supabase', () => {
  const granted = () => {
    const b: {
      abortSignal: () => unknown
      then: (ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => Promise<unknown>
    } = {
      abortSignal: () => b,
      then: (ok, fail) => Promise.resolve({ data: true, error: null }).then(ok, fail),
    }
    return b
  }
  return { isSupabaseConfigured: true, supabase: { rpc: () => granted() } }
})

// ============ The routing layer's chain request + session leg cache ============
// #polylines (Sep 2026): routePath used to fire N−1 SEQUENTIAL per-leg fetches
// and cache nothing, so the map's road lines took ~30 serial round-trips to
// finish drawing and re-fetched everything on every mount/chip flip. The pins:
// one chain request per span, per-leg geometry split back out, chunking past
// 12 waypoints, cache hits skip fetches, estimate legs stay uncached, and an
// aborted caller stops paying the fetch budget.
//
// #791: Google Routes is the only road source. These tests drive it with a
// stubbed key; the public OSRM demo fallback is gone, and no test may reach it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routePath, clearRouteCacheForTests, routeCacheSizeForTests } from '../src/lib/routing'
import { getAssumptions } from '../src/lib/engine'
import { quotaResetForTests } from '../src/lib/providers/quota'
import {
  GOOGLE_ROUTES_URL, echoShape, googleAnswer, round5, routesBodyOf, waypointsOf,
  type LatLngPoint, type RoutesBody,
} from './helpers/googleRoutesEcho'

const A = { lat: 10.0, lng: 77.0 }
const B = { lat: 10.1, lng: 77.1 }
const C = { lat: 10.2, lng: 77.2 }
const D = { lat: 10.3, lng: 77.3 }
const E = { lat: 10.4, lng: 77.4 }
const F = { lat: 10.5, lng: 77.5 }

const asm = getAssumptions({ transportMode: 'car' })

/** Every request body, oldest first. A request to any other host fails the test. */
let requests: RoutesBody[] = []

type Handler = (points: LatLngPoint[]) => Response | Promise<Response>

/** Stub fetch with a computeRoutes handler. Only the Google host may be called. */
function stubGoogle(handler: Handler = pts => googleAnswer(pts)): void {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url !== GOOGLE_ROUTES_URL) throw new Error('unexpected fetch: ' + url)
    const body = routesBodyOf(init)
    requests.push(body)
    return handler(waypointsOf(body))
  }))
}

const same = (pts: LatLngPoint[], want: LatLngPoint[]): boolean =>
  pts.length === want.length && pts.every((p, i) => p.lat === want[i].lat && p.lng === want[i].lng)

/** The leg geometry the echo draws for a → b. */
const legShape = (a: LatLngPoint, b: LatLngPoint) => round5(echoShape([a, b]))

beforeEach(() => {
  clearRouteCacheForTests()
  quotaResetForTests()
  requests = []
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key')
  vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'off')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  quotaResetForTests()
  clearRouteCacheForTests()
})

describe('routePath as one chain request', () => {
  it('measures a whole corridor in ONE Google request and splits per-leg geometry', async () => {
    stubGoogle()
    const legs = await routePath([A, B, C], asm)
    expect(legs.length).toBe(2)
    expect(legs.every(l => l.source === 'google')).toBe(true)
    // each leg carries its own slice, not the concatenated whole
    expect(round5(legs[0].geometry)).toEqual(legShape(A, B))
    expect(round5(legs[1].geometry)).toEqual(legShape(B, C))
    expect(requests.length).toBe(1)
    expect(same(waypointsOf(requests[0]), [A, B, C])).toBe(true)
  })

  it('chunks a long corridor (over 12 waypoints) into sub-requests', async () => {
    stubGoogle()
    const pts = Array.from({ length: 40 }, (_, i) => ({ lat: 10 + i * 0.01, lng: 77 + i * 0.01 }))
    const legs = await routePath(pts, asm)
    expect(legs.length).toBe(39)
    expect(legs.every(l => l.source === 'google')).toBe(true)
    // 40 waypoints = ceil(39 / 11) chunk requests, not 39
    expect(requests.length).toBe(4)
  })

  it('falls back to per-leg measurement when the chain answer cannot be split', async () => {
    // the chain request (3 waypoints) answers one leg too few; per-leg requests succeed
    stubGoogle(pts => same(pts, [A, B, C]) ? googleAnswer(pts, 1) : googleAnswer(pts))
    const legs = await routePath([A, B, C], asm)
    expect(legs.length).toBe(2)
    expect(legs.every(l => l.source === 'google')).toBe(true)
    expect(requests.length).toBe(3) // 1 refused chain + 2 per-leg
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
    stubGoogle()
    await routePath([A, B, C], asm)
    expect(requests.length).toBe(1)
    await routePath([A, B, C], asm)
    expect(requests.length).toBe(1) // zero new fetches
    expect(routeCacheSizeForTests()).toBe(2)
    // a partial overlap still fetches only the unknown leg's span
    await routePath([C, D], asm)
    expect(requests.length).toBe(2)
    expect(same(waypointsOf(requests[1]), [C, D])).toBe(true)
  })

  it.each([
    { name: 'cached B→C between missing AB and CD', points: [A, B, C, D], cached: [1], span: [A, B, C, D] },
    { name: 'a hole at the start with only B→C cached', points: [A, B, C], cached: [1], span: [A, B] },
    { name: 'multiple cached holes (BC and DE)', points: [A, B, C, D, E, F], cached: [1, 3], span: [A, B, C, D, E, F] },
    { name: 'a nonzero span start with a cached hole', points: [A, B, C, D, E], cached: [0, 2], span: [B, C, D, E] },
    { name: 'a fully cold cache', points: [A, B, C, D], cached: [], span: [A, B, C, D] },
  ])('assigns and caches each span leg correctly: $name', async ({ points, cached, span }) => {
    stubGoogle()
    for (const i of cached) await routePath(points.slice(i, i + 2), asm)
    expect(routeCacheSizeForTests()).toBe(cached.length)
    requests.length = 0

    const legs = await routePath(points, asm)
    expect(legs.length).toBe(points.length - 1)
    expect(legs.every(l => l.source === 'google')).toBe(true)
    expect(requests.length).toBe(1)
    expect(same(waypointsOf(requests[0]), span)).toBe(true)
    for (let i = 0; i < points.length - 1; i++) {
      const geometry = legShape(points[i], points[i + 1])
      // Soft assertions expose BOTH wrong returned legs and poisoned cache keys.
      expect.soft(round5(legs[i].geometry)).toEqual(geometry)
      const hit = await routePath([points[i], points[i + 1]], asm)
      expect.soft(round5(hit[0].geometry)).toEqual(geometry)
    }
    // Each pair above must be served from its own cache key, without fetching.
    expect(requests.length).toBe(1)
    expect(routeCacheSizeForTests()).toBe(points.length - 1)
  })

  it('estimate legs are never cached — a failed leg can recover', async () => {
    let down = true
    stubGoogle(pts => {
      if (down) throw new TypeError('Failed to fetch')
      return googleAnswer(pts)
    })
    const first = await routePath([A, B], asm)
    expect(first[0].source).toBe('estimate')
    expect(routeCacheSizeForTests()).toBe(0)
    down = false
    const second = await routePath([A, B], asm)
    expect(second[0].source).toBe('google')
    expect(routeCacheSizeForTests()).toBe(1)
  })

  it('cache entries are keyed by transport mode', async () => {
    stubGoogle()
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
    // aborted fetches reject → the span degrades to estimates; the caller's
    // cancelled-flag decides whether they're ever used
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
    // the shared request is cancelled one macrotask after its LAST subscriber
    // leaves (the grace lets a StrictMode replay adopt it), so wait past that
    await new Promise(r => setTimeout(r, 5))
    expect(sawSignal).not.toBeNull()
    expect(sawSignal!.aborted).toBe(true)
  })
})

describe('coordinate boundary guard (untyped Supabase rows)', () => {
  // Stop coordinates hydrate from Supabase as untyped JSON — a poisoned row
  // must never reach a request. The guard refuses the measurement and the span
  // degrades to estimates, exactly like a network failure.
  it('a non-numeric coordinate never reaches a request', async () => {
    stubGoogle()
    // Simulate a poisoned hydration row: numbers typed as LatLng, runtime strings.
    const bad = { lat: '12.9', lng: '77.6' } as unknown as { lat: number; lng: number }
    const legs = await routePath([A, bad, C], asm)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
    expect(requests.length).toBe(0)
  })

  it('an out-of-range coordinate (raw Supabase lat < -90) never reaches a request', async () => {
    stubGoogle()
    const bad = { lat: -999.5, lng: 77.0 }
    const legs = await routePath([A, bad, C], asm)
    expect(legs.every(l => l.source === 'estimate')).toBe(true)
    expect(requests.length).toBe(0)
  })

  it('boundary values stay legal (-90/±180 pass through and are requested)', async () => {
    stubGoogle()
    const edge = { lat: -90, lng: 180 }
    const legs = await routePath([A, edge, C], asm)
    expect(legs.filter(l => l.source === 'google').length).toBe(2)
    expect(requests.length).toBe(1)
    expect(waypointsOf(requests[0])[1]).toEqual(edge)
  })
})

describe('chain geometry is cut at each waypoint', () => {
  it('each leg starts where the one before it ends, and keeps its interior points', async () => {
    stubGoogle()
    const pts = [A, B, C, D, E]
    const legs = await routePath(pts, asm)
    expect(legs.length).toBe(4)
    legs.forEach((leg, i) => {
      const g = round5(leg.geometry)
      expect(g.length).toBe(3) // a, midpoint, b: more than a chord
      expect(g[0]).toEqual(round5([[pts[i].lng, pts[i].lat]])[0])
      expect(g[2]).toEqual(round5([[pts[i + 1].lng, pts[i + 1].lat]])[0])
      if (i > 0) expect(g[0]).toEqual(round5(legs[i - 1].geometry)[2])
    })
  })

  it('a chain answer that skips a waypoint falls back to per-leg measurement, never to chords', async () => {
    // The chain polyline misses B by kilometres: the waypoint assertion refuses it.
    stubGoogle(pts => same(pts, [A, B, C])
      ? new Response(JSON.stringify({ routes: [{
        distanceMeters: 20_000, duration: '1200s',
        polyline: { encodedPolyline: googleShapeWithout(B, [A, B, C]) },
        legs: [{ distanceMeters: 10_000, duration: '600s' }, { distanceMeters: 10_000, duration: '600s' }],
      }] }), { status: 200 })
      : googleAnswer(pts))
    const legs = await routePath([A, B, C], asm)
    expect(legs.length).toBe(2)
    expect(legs.every(l => l.source === 'google')).toBe(true)
    expect(legs.every(l => l.geometry.length === 3)).toBe(true) // no two-point chord
    expect(requests.length).toBe(3) // 1 refused chain + 2 per-leg
  })
})

/** A polyline from the first to the last point that stays far from `skip`. */
function googleShapeWithout(skip: LatLngPoint, pts: LatLngPoint[]): string {
  return googleAnswerPolyline([pts[0], { lat: skip.lat + 0.5, lng: skip.lng - 0.5 }, pts[pts.length - 1]])
}

function googleAnswerPolyline(pts: LatLngPoint[]): string {
  return encodePolylineFor(pts.map(p => [p.lng, p.lat] as [number, number]))
}

import { encodePolyline as encodePolylineFor } from '../src/lib/providers/polyline'

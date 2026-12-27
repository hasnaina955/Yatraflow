// #1381 — sparse overview polylines, per-leg polylines, partial-batch
// retention, structured failure reasons, and honest dashed rendering.
vi.mock('../src/lib/appRoadPolicy', () => ({ appRoadMeasurementEnabled: () => true }))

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
  return {
    isSupabaseConfigured: true,
    supabase: {
      rpc: () => granted(),
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok', user: { id: 'u1' } } } }) },
    },
  }
})

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAssumptions } from '../src/lib/engine'
import { encodePolyline } from '../src/lib/providers/polyline'
import { resetGoogleMapsTransportForTests } from '../src/lib/providers/googleMapsTransport'
import { quotaResetForTests } from '../src/lib/providers/quota'
import { googleRoute, QuotaExhaustedError } from '../src/lib/providers/routes'
import { classifyRoadFailure, clearRouteCacheForTests, peekMeasuredLegs, routeCacheSizeForTests, routePath } from '../src/lib/routing'
import {
  mapRoadSegmentsFromLegs,
  measureRoadChain,
  roadFailureLabel,
  type RoadChain,
} from '../src/lib/tripRoad'

const asm = getAssumptions({ transportMode: 'car' })
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

// Exact reproduction points from #1381.
const A = { lat: 26.000, lng: 91.800 }
const B = { lat: 26.003, lng: 91.800 }
const C = { lat: 26.006, lng: 91.800 }

beforeEach(() => {
  clearRouteCacheForTests()
  quotaResetForTests()
  resetGoogleMapsTransportForTests()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  clearRouteCacheForTests()
  quotaResetForTests()
  resetGoogleMapsTransportForTests()
})

describe('#1381 sparse and per-leg corridor polylines', () => {
  it('accepts a sparse A–C overview polyline when collinear B lies on the segment', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    const fetchMock = vi.fn(async () => Response.json({
      routes: [{
        distanceMeters: 668,
        duration: '120s',
        polyline: { encodedPolyline: encodePolyline([[A.lng, A.lat], [C.lng, C.lat]]) },
        legs: [
          { distanceMeters: 334, duration: '60s' },
          { distanceMeters: 334, duration: '60s' },
        ],
      }],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const legs = await routePath([A, B, C], asm)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(legs).toHaveLength(2)
    expect(legs.every(l => l.source === 'google')).toBe(true)
    expect(legs[0].geometry[0][1]).toBeCloseTo(A.lat, 5)
    expect(legs[0].geometry[legs[0].geometry.length - 1][1]).toBeCloseTo(B.lat, 5)
    expect(legs[1].geometry[0][1]).toBeCloseTo(B.lat, 5)
    expect(legs[1].geometry[legs[1].geometry.length - 1][1]).toBeCloseTo(C.lat, 5)
  })

  it('prefers validated per-leg polylines even when the overview polyline is sparse or empty', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      routes: [{
        distanceMeters: 668,
        duration: '120s',
        polyline: { encodedPolyline: '' },
        legs: [
          {
            distanceMeters: 334,
            duration: '60s',
            polyline: { encodedPolyline: encodePolyline([[A.lng, A.lat], [91.8005, 26.0015], [B.lng, B.lat]]) },
          },
          {
            distanceMeters: 334,
            duration: '60s',
            polyline: { encodedPolyline: encodePolyline([[B.lng, B.lat], [91.8004, 26.0045], [C.lng, C.lat]]) },
          },
        ],
      }],
    })))

    const r = await googleRoute(A, C, 'car', [B])
    expect('legs' in r).toBe(true)
    if (!('legs' in r)) return
    expect(r.legs[0].coords).toHaveLength(3)
    expect(r.legs[1].coords).toHaveLength(3)
  })

  it('handles an out-and-back loop A -> B -> C -> B -> A monotonically', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key')
    const line = [[A.lng, A.lat], [B.lng, B.lat], [C.lng, C.lat], [B.lng, B.lat], [A.lng, A.lat]] as [number, number][]
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      routes: [{
        distanceMeters: 1336,
        duration: '240s',
        polyline: { encodedPolyline: encodePolyline(line) },
        legs: [
          { distanceMeters: 334, duration: '60s' },
          { distanceMeters: 334, duration: '60s' },
          { distanceMeters: 334, duration: '60s' },
          { distanceMeters: 334, duration: '60s' },
        ],
      }],
    })))

    const r = await googleRoute(A, A, 'car', [B, C, B])
    expect('legs' in r).toBe(true)
    if (!('legs' in r)) return
    expect(r.legs).toHaveLength(4)
    expect(r.legs[0].coords[r.legs[0].coords.length - 1][1]).toBeCloseTo(B.lat, 5)
    expect(r.legs[1].coords[r.legs[1].coords.length - 1][1]).toBeCloseTo(C.lat, 5)
    expect(r.legs[2].coords[r.legs[2].coords.length - 1][1]).toBeCloseTo(B.lat, 5)
    expect(r.legs[3].coords[r.legs[3].coords.length - 1][1]).toBeCloseTo(A.lat, 5)
  })

  it('still rejects a waypoint more than 150m away from every segment', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key')
    const offRoadB = { lat: 26.003, lng: 91.81 } // ~1 km east of segment A–C
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      routes: [{
        distanceMeters: 668,
        duration: '120s',
        polyline: { encodedPolyline: encodePolyline([[A.lng, A.lat], [C.lng, C.lat]]) },
        legs: [
          { distanceMeters: 334, duration: '60s' },
          { distanceMeters: 334, duration: '60s' },
        ],
      }],
    })))

    await expect(googleRoute(A, C, 'car', [offRoadB])).rejects.toThrow(/off the returned polyline/)
  })

  it('rejects a degenerate split when a non-zero leg collapses onto one point', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      routes: [{
        distanceMeters: 668,
        duration: '120s',
        polyline: { encodedPolyline: encodePolyline([[A.lng, A.lat], [C.lng, C.lat]]) },
        legs: [
          { distanceMeters: 334, duration: '60s' },
          { distanceMeters: 334, duration: '60s' },
          { distanceMeters: 334, duration: '60s' },
        ],
      }],
    })))

    // Duplicate B inside one corridor request with non-zero reported distance.
    await expect(googleRoute(A, C, 'car', [B, B])).rejects.toThrow(/degenerate/)
  })
})

describe('#1381 partial batch retention and failure classification', () => {
  const pts22 = Array.from({ length: 22 }, (_, i) => ({ lat: 26 + i * 0.01, lng: 91.8 + i * 0.01 }))

  it.each([
    { status: 403, reason: 'auth' },
    { status: 429, reason: 'rate_limit', body: { code: 'MAPS_UPSTREAM_RATE_LIMIT', retryAfterMs: 1200 } },
    { status: 503, reason: 'unavailable' },
  ])('keeps valid batch 1 legs when batch 2 returns HTTP $status', async ({ status, reason, body }) => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls++
      if (calls === 1) {
        const req = JSON.parse(String(init?.body ?? '{}')).request as {
          origin: { location: { latLng: { latitude: number; longitude: number } } }
          intermediates?: Array<{ location: { latLng: { latitude: number; longitude: number } } }>
          destination: { location: { latLng: { latitude: number; longitude: number } } }
        }
        const chunk = [
          req.origin.location.latLng,
          ...(req.intermediates ?? []).map(i => i.location.latLng),
          req.destination.location.latLng,
        ].map(p => [p.longitude, p.latitude] as [number, number])
        return Response.json({
          routes: [{
            distanceMeters: 11_000,
            duration: '1100s',
            polyline: { encodedPolyline: encodePolyline(chunk) },
            legs: Array.from({ length: chunk.length - 1 }, () => ({ distanceMeters: 1000, duration: '100s' })),
          }],
        })
      }
      return Response.json(body ?? { error: 'failed' }, { status })
    }))

    const sleep = vi.fn(async () => {})
    const outcome = await measureRoadChain(pts22, asm, { sleep })
    expect(calls).toBe(2) // batch 1 (12 pts) + batch 2 (11 pts), no per-leg burst
    expect(sleep).not.toHaveBeenCalled()
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.failure?.reason).toBe(reason)
    expect(outcome.legs).toHaveLength(21)
    expect(outcome.legs.slice(0, 11).every(l => l.source === 'google')).toBe(true)
    expect(outcome.legs.slice(11).every(l => l.source === 'estimate')).toBe(true)
    expect(routeCacheSizeForTests()).toBe(11)
    expect(peekMeasuredLegs(pts22, asm.mode).slice(0, 11).every(Boolean)).toBe(true)
    expect(peekMeasuredLegs(pts22, asm.mode).slice(11).every(x => x === undefined)).toBe(true)

    const chain: RoadChain = {
      points: pts22,
      ptDay: pts22.map((_, i) => (i === 0 ? null : Math.floor((i - 1) / 5))),
      outboundCount: 22,
      hasDestTail: false,
    }
    const segs = mapRoadSegmentsFromLegs(chain, outcome.legs)
    expect(segs).not.toBeNull()
    expect(segs?.estimatedLegCount).toBe(10)
    expect(segs?.measured).toHaveLength(1)
    expect(segs?.estimated).toHaveLength(1)
    expect(segs?.measured[0].length).toBe(12)
    expect(segs?.estimated[0].length).toBe(11)
  })

  it('reports no failure once a split measures every leg', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key')
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      // The corridor request has no per-leg data. Each single leg is good.
      const body = JSON.parse(String(init?.body ?? '{}')) as { intermediates?: unknown[]; origin: { location: { latLng: { latitude: number; longitude: number } } }; destination: { location: { latLng: { latitude: number; longitude: number } } } }
      const ends = [body.origin, body.destination].map(p => [p.location.latLng.longitude, p.location.latLng.latitude] as [number, number])
      return Response.json({ routes: [{ distanceMeters: 334, duration: '60s', polyline: { encodedPolyline: encodePolyline(ends) } }] })
    }))
    const legs = await routePath([A, B, C], asm)
    expect(legs.every(l => l.source === 'google')).toBe(true)
    expect(legs.failure).toBeUndefined()
  })

  it('drops the first failure after a good second try', async () => {
    const good = [{ source: 'google' as const, distanceKm: 1, durationMinutes: 2, geometry: [[A.lng, A.lat], [B.lng, B.lat]] as [number, number][] }]
    const bad = Object.assign([{ ...good[0], source: 'estimate' as const }], { failure: { reason: 'validation' as const } })
    const measure = vi.fn().mockResolvedValueOnce(bad).mockResolvedValueOnce(good)
    expect(await measureRoadChain([A, B], asm, { measure, sleep: async () => {} })).toEqual({ ok: true, legs: good })
  })

  it('calls only the per-user limit a daily limit', () => {
    expect(classifyRoadFailure(new QuotaExhaustedError('routes')).reason).toBe('shared_quota')
    expect(classifyRoadFailure(new QuotaExhaustedError('routes', { code: 'MAPS_SHARED_QUOTA_LIMIT' })).reason).toBe('shared_quota')
    expect(classifyRoadFailure(new QuotaExhaustedError('routes', { code: 'MAPS_USER_DAILY_LIMIT', resetAt: 5 }))).toEqual({ reason: 'daily_quota', status: 429, resetAt: 5 })
  })

  it('formats daily quota reset time and other failure labels safely', () => {
    const resetAt = Date.UTC(2026, 11, 27, 0, 0)
    expect(roadFailureLabel({ reason: 'daily_quota', status: 429, resetAt })).toBe('Daily Maps limit reached. Resets at 00:00 UTC.')
    expect(roadFailureLabel({ reason: 'shared_quota' })).toContain('Shared Maps quota')
    expect(roadFailureLabel({ reason: 'rate_limit' })).toContain('rate-limiting')
    expect(roadFailureLabel({ reason: 'auth', status: 403 })).toContain('refused')
    expect(roadFailureLabel({ reason: 'validation' })).toContain('could not be verified')
    expect(roadFailureLabel({ reason: 'unavailable', status: 503 })).toContain('unavailable')
    expect(roadFailureLabel({ reason: 'network' })).toContain('Could not reach')
    expect(roadFailureLabel({ reason: 'disabled' })).toContain('paused')
    expect(roadFailureLabel(undefined)).toBe('Distance and drive time will appear after a retry.')
  })

  it('wires standalone Map retry and partial dashed rendering independently of travelDayNeed', () => {
    const mapTab = read('../src/pages/trip/MapTab.tsx')
    const tripMap = read('../src/components/TripMap.tsx')
    expect(mapTab).toContain('mainRouteSegments={roadSegments}')
    expect(mapTab).toContain('roadFailureLabel(road?.failure)')
    expect(mapTab).toContain('partialCount > 0')
    expect(tripMap).toContain('yf-main-measured-')
    expect(tripMap).toContain('yf-main-estimated-')
  })
})

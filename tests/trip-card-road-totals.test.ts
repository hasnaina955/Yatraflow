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

// ============ Trip cards read the same road as the workspace ============
// My Trips (cards, Up next, Memories) and the Home rows called computeTotals(trip)
// with no road legs, so their km, drive time and per-person budget came from the
// straight-line estimate while the open trip showed the measured road. The two
// disagreed for the same trip. cardTotals reads the legs the workspace measured
// from the session route cache (no fetch), so both sides give one answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildRoadChain, cardTotals, correctionsFromLegs, measureRoadChain } from '../src/lib/tripRoad'
import { clearRouteCacheForTests, peekMeasuredLegs } from '../src/lib/routing'
import { computeTotals, getAssumptions } from '../src/lib/engine'
import { seedData } from '../src/data/seed'
import type { Trip } from '../src/data/types'
import { encodePolyline } from '../src/lib/providers/polyline'
import { quotaResetForTests } from '../src/lib/providers/quota'
import { routesBodyOf, waypointsOf } from './helpers/googleRoutesEcho'

const readSrc = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** computeRoutes answer for the asked waypoints: 50 km and 90 min per leg. Google is the only road source (#791). */
function echoGoogle(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const points = waypointsOf(routesBodyOf(init))
  const polyline = { encodedPolyline: encodePolyline(points.map(p => [p.lng, p.lat] as [number, number])) }
  const legs = points.slice(1).map(() => ({ distanceMeters: 50_000, duration: '5400s' }))
  const route = { distanceMeters: 50_000 * legs.length, duration: `${5_400 * legs.length}s`, polyline }
  return Promise.resolve(new Response(JSON.stringify({ routes: [points.length > 2 ? { ...route, legs } : route] }), { status: 200 }))
}

function roadTrip(): Trip {
  const seed = seedData.trips.find(x => x.transportMode === 'car' && x.days.some(d => d.stops.length > 1))
  if (!seed) throw new Error('seed has no car trip with stops')
  const t = structuredClone(seed)
  // Kochi, so the chain has a start point like a real trip.
  t.startLocationCoords = t.startLocationCoords ?? { lat: 9.9312, lng: 76.2673 }
  return t
}

beforeEach(() => {
  clearRouteCacheForTests()
  quotaResetForTests()
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-key')
  vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'off')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  clearRouteCacheForTests()
})

describe('cardTotals', () => {
  it('falls back to the estimate, marked as not measured, before the road is known', () => {
    const trip = roadTrip()
    const card = cardTotals(trip)
    expect(card.measured).toBe(false)
    expect(card.totals.totalDistanceKm).toBe(computeTotals(trip).totalDistanceKm)
    expect(card.totals.totalTravelMinutes).toBe(computeTotals(trip).totalTravelMinutes)
  })

  it('gives the workspace numbers once the workspace has measured the road', async () => {
    vi.stubGlobal('fetch', vi.fn(echoGoogle))
    const trip = roadTrip()
    const chain = buildRoadChain(trip)
    const outcome = await measureRoadChain(chain.points, getAssumptions(trip), { retryDelayMs: 0 })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const workspace = computeTotals(trip, correctionsFromLegs(chain, outcome.legs))

    const card = cardTotals(trip)
    expect(card.measured).toBe(true)
    expect(card.totals.totalDistanceKm).toBeCloseTo(workspace.totalDistanceKm, 6)
    expect(card.totals.totalTravelMinutes).toBeCloseTo(workspace.totalTravelMinutes, 6)
    expect(card.totals.costPerPersonInr).toBeCloseTo(workspace.costPerPersonInr, 6)
    // and it really moved off the straight-line estimate
    expect(card.totals.totalDistanceKm).not.toBeCloseTo(computeTotals(trip).totalDistanceKm, 0)
  })

  it('treats a mode the road router does not measure as settled', () => {
    const trip = { ...roadTrip(), transportMode: 'flight' } as Trip
    const card = cardTotals(trip)
    expect(card.measured).toBe(true)
    expect(card.totals.totalDistanceKm).toBe(computeTotals(trip).totalDistanceKm)
  })
})

describe('peekMeasuredLegs', () => {
  it('never fetches', () => {
    const fetchSpy = vi.fn(echoGoogle)
    vi.stubGlobal('fetch', fetchSpy)
    const legs = peekMeasuredLegs([{ lat: 10, lng: 77 }, { lat: 10.5, lng: 77.5 }], 'car')
    expect(legs).toEqual([undefined])
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('bindings', () => {
  it('list pages do not compute trip totals without the road', () => {
    for (const p of ['../src/pages/TripsList.tsx', '../src/pages/NativeHome.tsx']) {
      expect(readSrc(p)).not.toMatch(/computeTotals\(/)
    }
  })

  it('the Settings tab uses the measured road it is given', () => {
    expect(readSrc('../src/pages/trip/TripSettingsForm.tsx')).toContain('computeTotals(trip, legCorrections)')
  })
})

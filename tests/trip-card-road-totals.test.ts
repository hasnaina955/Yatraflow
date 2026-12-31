// Exercise the Ola provider under mocks, independent of the app's map policy.
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'ola-test-token', user: { id: 'ola-user' } } },
      }),
    },
  },
}))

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
import { resetOlaRoutesTransportForTests } from '../src/lib/providers/olaRoutes'

const readSrc = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** Ola proxy answer for the asked waypoints: 50 km and 90 min per leg. */
function echoOla(_input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const body = JSON.parse(String(init?.body ?? '{}')) as {
    origin: { lat: number; lng: number }
    waypoints?: { lat: number; lng: number }[]
    destination: { lat: number; lng: number }
  }
  const points = [body.origin, ...(body.waypoints ?? []), body.destination]
  const legs = points.slice(1).map((end, i) => ({
    km: 50,
    min: 90,
    coords: [[points[i].lng, points[i].lat], [end.lng, end.lat]],
  }))
  return Promise.resolve(Response.json({ legs }))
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
  resetOlaRoutesTransportForTests()
  vi.stubEnv('VITE_OLA_ROUTES', 'on')
  vi.stubGlobal('location', { protocol: 'https:' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  resetOlaRoutesTransportForTests()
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
    vi.stubGlobal('fetch', vi.fn(echoOla))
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
    const fetchSpy = vi.fn(echoOla)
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

import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The first Map pass has four paid Places requests. These tests send them
// through the real provider transport and record where each one searched.

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test-token', user: { id: '' } } } }) } },
}))
vi.mock('../src/lib/providers/free', async importOriginal => ({
  ...await importOriginal<typeof import('../src/lib/providers/free')>(),
  searchNearbyPoisMultiFree: vi.fn(async () => []),
  searchCitiesAlong: vi.fn(async () => []),
}))

import { searchNearbyPoisMulti, planJourneyHalts, deriveDrivingPlan } from '../src/lib/geocode'
import { corridorAnchors } from '../src/lib/providers/hits'
import { haversineKm } from '../src/lib/geo'
import { quotaResetForTests } from '../src/lib/providers/quota'
import { resetGoogleMapsTransportForTests } from '../src/lib/providers/googleMapsTransport'
import { MAP_SCAN_FIRST_PASS, MapScanBudget } from '../src/lib/providers/mapScanBudget'
import { QuotaExhaustedError } from '../src/lib/providers/google'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); quotaResetForTests(); resetGoogleMapsTransportForTests() })

type Center = { latitude: number; longitude: number }
interface Sent { op: string; textQuery?: string; center?: Center; alongRoute: boolean }

/** Stubs the Maps proxy. Each request returns `perRequest` places at its own centre. */
function recordProvider(perRequest: number) {
  vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
  vi.stubGlobal('location', { protocol: 'https:' })
  const sent: Sent[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const { op, request } = JSON.parse(String(init?.body)) as { op: string; request: Record<string, any> }
    const center: Center | undefined = request.locationBias?.circle?.center ?? request.locationRestriction?.circle?.center
    sent.push({ op, textQuery: request.textQuery, center, alongRoute: request.searchAlongRouteParameters != null })
    const at = center ?? { latitude: 25, longitude: 88.3 }
    const places = Array.from({ length: perRequest }, (_, i) => ({
      id: `${sent.length}-${i}`,
      displayName: { text: `Place ${sent.length}-${i}` },
      location: { latitude: at.latitude + i * 0.001, longitude: at.longitude },
      primaryType: 'tourist_attraction', types: ['tourist_attraction'],
    }))
    return Response.json({ places })
  }))
  return sent
}

const firstPass = () => new MapScanBudget(e => e instanceof QuotaExhaustedError, undefined, MAP_SCAN_FIRST_PASS)
const near = (a: Center, b: { lat: number; lng: number }, km = 1) => haversineKm(a.latitude, a.longitude, b.lat, b.lng) <= km

// Kolkata to Malda: one long drive day, about 330 km, with no measured day road.
const kolkata = { lat: 22.5726, lng: 88.3639 }
const malda = { lat: 25.0108, lng: 88.1411 }

describe('a selected day spreads its first-pass requests along the day', () => {
  const families = ['nature', 'faith', 'culture'] as const
  const dayScan = (mapBudget: MapScanBudget) => searchNearbyPoisMulti(
    corridorAnchors([kolkata, malda], null, 30_000), 30_000, 16,
    { purposes: ['meal', 'sight'], families: [...families], mapBudget, rejectOnFailure: true },
  )

  it.each([
    ['many places come back', 10],
    ['no places come back', 0],
  ])('searches the start, the middle and the end of the day when %s', async (_label, perRequest) => {
    const sent = recordProvider(perRequest)
    const anchors = corridorAnchors([kolkata, malda], null, 30_000)
    const middle = anchors[Math.round((anchors.length - 1) / 2)]
    await dayScan(firstPass())

    expect(sent.length).toBeLessThanOrEqual(MAP_SCAN_FIRST_PASS)
    expect(sent.every(request => request.op === 'text' && request.center)).toBe(true)
    const centers = sent.map(request => request.center as Center)
    expect(centers.some(center => near(center, kolkata))).toBe(true)
    expect(centers.some(center => near(center, middle))).toBe(true)
    expect(centers.some(center => near(center, malda))).toBe(true)
    // Route order: the start, then the middle, then the end.
    expect(near(centers[0], kolkata)).toBe(true)
    expect(near(centers[1], middle)).toBe(true)
    expect(near(centers[2], malda)).toBe(true)
  })

  it('adds the second query of each point only when the budget expands, and never repeats a request', async () => {
    const sent = recordProvider(0)
    const mapBudget = firstPass()
    await dayScan(mapBudget)
    expect(sent).toHaveLength(MAP_SCAN_FIRST_PASS)
    expect(mapBudget.expand()).toBe(true)
    await dayScan(mapBudget)
    // Three points with two queries each: six requests, inside the eight-request cap.
    expect(sent).toHaveLength(6)
    const keys = sent.map(request => `${request.textQuery}@${request.center?.latitude},${request.center?.longitude}`)
    expect(new Set(keys).size).toBe(6)
    for (const point of [kolkata, malda]) {
      expect(sent.filter(request => near(request.center as Center, point))).toHaveLength(2)
    }
  })
})

describe('the whole drive keeps Search-Along-Route requests for the corridor', () => {
  // Kolkata to Darjeeling: about 620 km of road, planned over two days.
  const route: [number, number][] = [
    [88.3639, 22.5726], [88.5, 23.4], [88.25, 24.1], [88.1411, 25.0108],
    [88.2, 25.8], [88.3953, 26.7271], [88.2663, 27.041],
  ]
  const routeAnchors = [kolkata, { lat: 27.041, lng: 88.2663 }]

  it('spends no town request on the trip start, so the corridor keeps three of the four', async () => {
    const plan = deriveDrivingPlan({ totalKm: 620, driveMinutes: 780, transportMode: 'car', travelStyle: 'balanced' })
    expect(plan.outbound).toHaveLength(2)
    const sent = recordProvider(0)
    await planJourneyHalts(routeAnchors, 620, 780, {
      transportMode: 'car', travellers: 2, travelStyle: 'balanced',
      routeCoords: route, plan, mapBudget: firstPass(), rejectOnFailure: true,
      families: ['nature', 'faith', 'culture'],
    }, 30_000)

    const towns = sent.filter(request => request.op === 'nearby')
    const corridor = sent.filter(request => request.alongRoute)
    expect(sent).toHaveLength(MAP_SCAN_FIRST_PASS)
    expect(towns).toHaveLength(1)
    expect(towns.every(request => !near(request.center as Center, kolkata, 50))).toBe(true)
    expect(corridor).toHaveLength(3)
  })
})

describe('cached Map results from the earlier scan', () => {
  it('evict with a cache version bump', () => {
    const source = readFileSync(new URL('../src/hooks/useSuggestionCache.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(source).toMatch(/const CACHE_VERSION = 12\n/)
    expect(source).toMatch(/Bumped to 11 on 2026-12-19/)
  })
})

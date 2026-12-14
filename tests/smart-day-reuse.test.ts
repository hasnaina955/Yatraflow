import { describe, expect, it, vi } from 'vitest'
import { seedData } from '../src/data/seed'
import { legKey } from '../src/lib/engine'
import type { PlaceHit } from '../src/lib/providers/hits'
import { discoverSmartDay, prepareSmartDay } from '../src/pages/trip/journey/smartDayDiscovery'
import { reusableMapHits, type SmartDayMapSnapshot } from '../src/pages/trip/journey/smartDayReuse'

const now = 1_800_000
const gallery: PlaceHit = {
  id: 'gallery', name: 'Hill gallery', latitude: 10.015, longitude: 76.2,
  source: 'osm', category: 'museum', kind: 'poi', openTime: '09:00', closeTime: '17:00',
}
const cafe: PlaceHit = {
  ...gallery, id: 'lunch', name: 'River cafe', latitude: 10.002, longitude: 76.25, category: 'cafe',
}

async function fixture() {
  const trip = structuredClone(seedData.trips[0])
  trip.startLocationCoords = { lat: 10, lng: 76 }
  trip.destinations = []
  trip.destinationCoords = []
  trip.flights = []
  trip.transportMode = 'car'
  trip.roundTrip = false
  trip.days = [{ id: 'day', index: 0, stops: [{
    id: 'end', title: 'Hill Fort', locationName: 'Hill', category: 'museum', lat: 10, lng: 76.5,
    priority: 'must-do', orderInDay: 1, status: 'confirmed', visitMinutes: 30,
    entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
  }] }]
  const key = legKey(trip.startLocationCoords, trip.days[0].stops[0])
  const geometry: [number, number][] = [[76, 10], [76.2, 10], [76.5, 10]]
  const request = { trip, dayIndex: 0, identityGeneration: 7,
    legCorrections: { [key]: { distanceKm: 55, durationMinutes: 80, geometry } } }
  const query = prepareSmartDay(request)
  if (!query?.routePolyline) throw new Error('Expected a measured day')
  const { snapshot } = await discoverSmartDay(query, new AbortController().signal, async () => [gallery])
  if (!snapshot?.pois[0]) throw new Error('Expected one sight along the road')
  function map(hits: PlaceHit[] = [gallery, cafe]): SmartDayMapSnapshot {
    return {
      ...snapshot!, source: 'scan', inputsHash: 'current-map', fetchedAt: now - 100,
      identityGeneration: 7, providerMode: 'free', tripRevision: trip.updatedAt,
      pois: hits.map(hit => ({ ...snapshot!.pois[0], hit })), altPool: hits,
    }
  }
  return { request, query, map }
}

describe('Live Map results in Plan my day', () => {
  it('accepts a matched search and rechecks both meals and sights against the selected day', async () => {
    const { query, map } = await fixture()
    const original = {
      ...gallery, cumKm: 360, legMinutes: 76, legKm: 60, offRouteKm: 0, alongRouteKm: 360, plannedStartMin: 400,
      measuredRoadFact: { hitId: 'gallery', originKey: 'old', generation: 1, routeFingerprint: 'old',
        detourMin: 0, arriveMin: 480, departAtMin: 480 },
    }
    const hits = reusableMapHits(query, map([original, cafe]), now)
    expect(hits.map(h => h.name)).toEqual([gallery.name, cafe.name])
    expect(hits[0]).toMatchObject(gallery)
    expect(hits[0].offRouteKm).toBeGreaterThan(1.5)
    for (const key of ['cumKm', 'legMinutes', 'legKm', 'alongRouteKm', 'plannedStartMin', 'measuredRoadFact']) {
      expect(hits[0]).not.toHaveProperty(key)
    }
    expect(original.measuredRoadFact.detourMin).toBe(0)
    expect(original.offRouteKm).toBe(0)
  })

  it('makes no provider calls when the active Google Map places fill the schedule', async () => {
    const { request, map } = await fixture()
    const fetch = vi.fn(async () => Response.json({ places: [] }))
    vi.stubGlobal('fetch', fetch)
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'fixture')
    try {
      const query = prepareSmartDay(request)!
      expect(query.providerMode).toBe('google')
      const places = [gallery, cafe].map(h => ({
        ...h, source: 'google' as const, placeId: String(h.id), fromGoogleAlongRoute: true,
      }))
      const mapSnapshot = { ...map(places), providerMode: 'google' as const, fetchedAt: Date.now() }
      const provider = vi.fn(async () => [])
      const result = await discoverSmartDay(query, new AbortController().signal, provider, {
        mapSnapshot, assess: candidates => candidates.hits.length === 2 ? [] : ['sight'],
      })
      expect(result.hits.map(hit => hit.id)).toEqual([gallery.id, cafe.id])
      expect(provider).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
      expect(result.snapshot?.discoveryDayIndex).toBe(query.dayIndex)
      expect(result.snapshot?.inputsHash).toBe(query.inputsHash)
      expect(result.snapshot).not.toBe(mapSnapshot)
    } finally {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    }
  })

  it('refuses a foreign owner, changed trip, provider, scope or day, and stale or unknown evidence', async () => {
    const { query, map } = await fixture()
    const changes: Partial<SmartDayMapSnapshot>[] = [
      { identityGeneration: 8 }, { providerMode: 'google' }, { tripId: 'foreign' }, { tripRevision: undefined },
      { tripRevision: query.trip.updatedAt + 1 }, { inputsHash: '' }, { discoveryDayIndex: 1 },
      { scopeKm: query.scopeKm + 1 }, { status: 'scanning' }, { status: 'quota' }, { status: 'failed' },
      { source: 'retained' }, { source: 'cache' }, { fetchedAt: null }, { fetchedAt: NaN },
      { fetchedAt: now + 1 }, { fetchedAt: now - 15 * 60_000 }, { routePolyline: null },
    ]
    const current = map()
    expect(reusableMapHits(query, current, now)).toHaveLength(2)
    for (const change of changes) {
      expect(reusableMapHits(query, { ...current, ...change }, now), JSON.stringify(change)).toEqual([])
    }
  })

  it('requires the full directed road even with identical endpoints', async () => {
    const { query, map } = await fixture()
    const [a, b, c] = query.routePolyline!
    const use = (...routePolyline: typeof a[]) => reusableMapHits(query, { ...map(), routePolyline }, now)
    expect(use(a, { ...b, lat: b.lat + 0.001 }, c)).toEqual([])
    expect(use(c, b, a)).toEqual([])
    expect(use({ lat: 9, lng: 76 }, a, b, b, c, { lat: 10, lng: 77 })).toHaveLength(2)
  })

  it('respects trip-wide day attribution, the live pool and held-back rows', async () => {
    const { query, map } = await fixture()
    const current = map()
    const all = { ...current, discoveryDayIndex: null,
      dayAttribution: { ...current.dayAttribution, dayOfSegment: (row: typeof current.pois[number]) => row.hit === gallery ? 1 : 0 } }
    expect(reusableMapHits(query, all, now).map(h => h.id)).toEqual([cafe.id])
    expect(reusableMapHits(query, { ...all, altPool: [gallery] }, now)).toEqual([])
    expect(reusableMapHits(query, { ...all, heldBackIds: new Set([String(cafe.id)]) }, now)).toEqual([])
  })

  it('rejects bad coordinates, aliases, stale zero detours, non-venues and mismatched Google results', async () => {
    const { query, map } = await fixture()
    const snap = map([
      { ...gallery, latitude: 0 },
      { ...gallery, latitude: 10.4, offRouteKm: 0 },
      { ...gallery, latitude: 10.1, offRouteKm: 0 },
      { ...gallery, isPopulatedPlace: true },
      { ...gallery, source: 'google' },
      { ...gallery, category: 'hotel' },
      gallery, { ...gallery, id: 'alias' },
    ])
    expect(reusableMapHits(query, snap, now)).toEqual([expect.objectContaining(gallery)])
  })

  it('uses only exact-day point scans on an unmeasured day', async () => {
    const { request, map } = await fixture()
    const query = prepareSmartDay({ ...request, legCorrections: undefined })
    const current = { ...map([{ ...gallery, longitude: 76.48 }, cafe]), routePolyline: null }
    expect(reusableMapHits(query, current, now).map(h => h.id)).toEqual([gallery.id])
    expect(reusableMapHits(query, { ...current, discoveryDayIndex: null }, now)).toEqual([])
  })

  it('keeps a planned sight for detour accounting without offering it again', async () => {
    const { query, map } = await fixture()
    const fort = { ...gallery, name: 'Hill Fort', id: 'fort', longitude: 76.5, latitude: 10 }
    const active = { ...map([fort, gallery]), altPool: [gallery] }
    const hits = reusableMapHits(query, active, now)
    expect(hits.map(h => h.name)).toEqual([fort.name, gallery.name])
    const result = await discoverSmartDay(query, new AbortController().signal, async () => hits)
    expect(result.hits.map(h => h.name)).toEqual([gallery.name])
    expect(result.snapshot?.pois.map(row => row.hit?.name)).toContain(fort.name)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'

const sessionState = vi.hoisted(() => ({ accountId: '' }))
const freeCitySearch = vi.hoisted(() => ({
  searchCitiesAlong: vi.fn(async () => [] as Array<{ id: string; name: string; latitude: number; longitude: number; kind: 'place'; source: 'osm' }>),
}))

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test-token', user: { id: sessionState.accountId } } } }) } },
}))
vi.mock('../src/lib/providers/free', async importOriginal => {
  const original = await importOriginal<typeof import('../src/lib/providers/free')>()
  return {
    ...original,
    searchNearbyPoisMultiFree: vi.fn(async () => [{ id: 'free', name: 'Free', latitude: 10, longitude: 77, kind: 'poi', source: 'osm' }]),
    searchCitiesAlong: freeCitySearch.searchCitiesAlong,
  }
})

import { searchPlacesText, searchNearbyPoisMulti, planJourneyHalts, deriveDrivingPlan } from '../src/lib/geocode'
import { roadLegBetween, clearRouteCacheForTests } from '../src/lib/routing'
import { routeFailureIsSplittable, RoutesHttpError, RoutesRefusalError } from '../src/lib/providers/routes'
import { getAssumptions } from '../src/lib/engine'
import { pointAtKm } from '../src/lib/geo'
import { quotaResetForTests } from '../src/lib/providers/quota'
import { requestGoogleMaps } from '../src/lib/providers/googleMapsTransport'
import { MapScanBudget } from '../src/lib/providers/mapScanBudget'
import { googleCitiesAlong, QuotaExhaustedError } from '../src/lib/providers/google'
import { searchNearbyPoisMultiFree } from '../src/lib/providers/free'

afterEach(() => { sessionState.accountId = ''; vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); quotaResetForTests(); clearRouteCacheForTests() })

describe('proxy failure fallback', () => {
  it.each([429, 401, 403, 503])('uses free search and OSRM after HTTP %i', async status => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/google-maps') return new Response('{}', { status })
      if (url.includes('open-meteo')) return Response.json({ results: [{ id: 1, name: 'Pune', latitude: 18.5, longitude: 73.8, country: 'India' }] })
      if (url.includes('wikipedia')) return Response.json({})
      if (url.includes('router.project-osrm.org')) return Response.json({ code: 'Ok', routes: [{ distance: 9000, duration: 720, geometry: { coordinates: [[77, 10], [77.1, 10.1]] } }] })
      throw new Error(`Unexpected URL ${url}`)
    }))
    expect((await searchPlacesText('Pune')).some(hit => hit.source === 'open-meteo')).toBe(true)
    expect((await searchNearbyPoisMulti([{ lat: 10, lng: 77 }])).some(hit => hit.source === 'osm')).toBe(true)
    expect(searchNearbyPoisMultiFree).toHaveBeenCalled()
    const route = await roadLegBetween({ lat: 10, lng: 77 }, { lat: 10.1, lng: 77.1 }, getAssumptions({ transportMode: 'car' }))
    expect(route.source).toBe('osrm')
    expect(routeFailureIsSplittable(new RoutesHttpError(400))).toBe(false)
    expect(routeFailureIsSplittable(new RoutesRefusalError('invalid route'))).toBe(false)
  })
})

describe('bounded Map scans through the real provider transport', () => {
  const anchors = Array.from({ length: 12 }, (_, i) => ({ lat: 12 + i / 10, lng: 77 + i / 10 }))
  const purposes = ['fuel', 'meal', 'overnight', 'sight', 'stretch'] as const
  const families = ['nature', 'faith', 'culture'] as const

  it.each(['points', 'route', 'round trip'])('bounds %s and the short-drive supplement together', async shape => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    let active = 0
    let peak = 0
    const fetch = vi.fn(async (_url: RequestInfo | URL) => {
      peak = Math.max(peak, ++active)
      await new Promise(resolve => setImmediate(resolve))
      active--
      return Response.json({ places: [] })
    })
    vi.stubGlobal('fetch', fetch)
    const mapBudget = new MapScanBudget(e => e instanceof QuotaExhaustedError)
    const route: [number, number][] = [[77, 12], [78, 13]]
    if (shape === 'round trip') route.push([77, 12])
    await searchNearbyPoisMulti(anchors, 3000, 16, {
      families, purposes: [...purposes], mapBudget, routeCoords: shape === 'points' ? undefined : route,
    })
    await searchNearbyPoisMulti(anchors, 3000, 12, { mapBudget, purposes: ['sight', 'meal'] })
    expect(fetch).toHaveBeenCalledTimes(8)
    expect(peak).toBe(2)
    expect(fetch.mock.calls.every(call => call[0] === '/api/google-maps')).toBe(true)
  })

  it('shares the four-first budget between overnight towns and the corridor', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    const operations: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init: RequestInit) => {
      operations.push(JSON.parse(String(init.body)).op as string)
      return Response.json({ places: [] })
    }))
    const mapBudget = new MapScanBudget(e => e instanceof QuotaExhaustedError, undefined, 4)
    const pass = () => Promise.all([
      googleCitiesAlong(anchors, 3000, 8, undefined, mapBudget),
      searchNearbyPoisMulti(anchors, 3000, 16, {
        families, purposes: [...purposes], mapBudget, routeCoords: [[77, 12], [78, 13], [77, 12]],
      }),
    ])
    await pass()
    expect(operations).toEqual(['nearby', 'nearby', 'text', 'text'])
    expect(mapBudget.expand()).toBe(true)
    await pass()
    expect(operations).toHaveLength(8)
    expect(operations.filter(op => op === 'nearby')).toHaveLength(2)
  })

  it('does not call the free fallback or start a queued request after a tagged daily 429', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    const resetAt = Date.now() + 10_000
    const fetch = vi.fn(async () => Response.json({ code: 'MAPS_USER_DAILY_LIMIT', resetAt }, { status: 429 }))
    vi.stubGlobal('fetch', fetch)
    const mapBudget = new MapScanBudget(e => e instanceof QuotaExhaustedError)
    await expect(searchNearbyPoisMulti(anchors, 3000, 16, { families, purposes: [...purposes], mapBudget }))
      .rejects.toMatchObject({ name: 'QuotaExhaustedError', dailyResetAt: resetAt })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(searchNearbyPoisMultiFree).not.toHaveBeenCalled()
  })

  it.each(['points', 'route'] as const)('uses free results after a shared provider refusal during a budgeted %s scan', async shape => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    const fetch = vi.fn(async () => Response.json({ error: 'Maps quota reached' }, { status: 429 }))
    vi.stubGlobal('fetch', fetch)
    const budget = new MapScanBudget(e => e instanceof QuotaExhaustedError, undefined, 4)
    const freeHit = { id: 'free', name: 'Free', latitude: 10, longitude: 77, kind: 'poi' as const, source: 'osm' as const }
    vi.mocked(searchNearbyPoisMultiFree).mockResolvedValue([freeHit])

    const results = await searchNearbyPoisMulti(anchors, 3000, 16, {
      families, purposes: [...purposes], mapBudget: budget,
      ...(shape === 'route' ? { routeCoords: [[77, 12], [78, 13]] as [number, number][] } : {}),
    })

    expect(results).toContainEqual(freeHit)
    expect(searchNearbyPoisMultiFree).toHaveBeenCalledOnce()
    // Two requests can already be in flight when the first refusal arrives.
    expect(fetch).toHaveBeenCalledTimes(2)
    await expect(budget.request('after-refusal', async () => ({ places: [] })))
      .rejects.toMatchObject({ name: 'QuotaExhaustedError' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('keeps free towns for overnight halts after a shared quota refusal and stops on a tagged daily refusal', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    const plan = deriveDrivingPlan({ totalKm: 1400, driveMinutes: 1500, transportMode: 'car', travelStyle: 'relaxed' })
    const route: [number, number][] = [[76, 10], [80, 14], [86, 20]]
    const routeAnchors = [{ lat: 10, lng: 76 }, { lat: 15, lng: 81 }, { lat: 20, lng: 86 }]
    const firstDay = plan.outbound[0]
    if (!firstDay) throw new Error('Expected a planned overnight halt')
    const routePoints = route.map(([lng, lat]) => ({ lat, lng }))
    const pointAt = (km: number) => {
      const point = pointAtKm(routePoints, km)
      if (!point) throw new Error('Expected a point on the route')
      return { latitude: point.lat, longitude: point.lng }
    }
    const cityAt = (id: string, name: string, km: number) => ({
      id, name, ...pointAt(km),
      kind: 'place' as const, category: 'rest', source: 'osm' as const,
      isPopulatedPlace: true, population: 300_000, alongRouteKm: km,
    })
    const freeCity = cityAt('free-city', 'Free City', firstDay.endKm)
    const freePois = [
      { id: 'free-stretch', name: 'Free Park', ...pointAt(112), kind: 'poi' as const, category: 'nature', source: 'osm' as const, alongRouteKm: 112 },
      { id: 'free-meal', name: 'Free Restaurant', ...pointAt(260), kind: 'poi' as const, category: 'food', source: 'osm' as const, alongRouteKm: 260 },
    ]
    freeCitySearch.searchCitiesAlong.mockResolvedValue([freeCity])

    const operations: string[] = []
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      operations.push(JSON.parse(String(init?.body)).op as string)
      return Response.json({ error: 'Maps quota reached' }, { status: 429 })
    })
    vi.stubGlobal('fetch', fetch)
    const budget = new MapScanBudget(e => e instanceof QuotaExhaustedError, undefined, 4)
    const scanArgs = {
      transportMode: 'car' as const, travellers: 2, travelStyle: 'relaxed' as const,
      routeCoords: route, plan, mapBudget: budget, rejectOnFailure: true,
    }
    vi.mocked(searchNearbyPoisMultiFree).mockResolvedValueOnce(freePois)
    const results = await planJourneyHalts(routeAnchors, 1400, 1500, scanArgs)

    expect(operations).toContain('nearby')
    expect(freeCitySearch.searchCitiesAlong).toHaveBeenCalled()
    expect(results).toContainEqual(expect.objectContaining({
      segment: expect.objectContaining({ purpose: 'overnight' }),
      hit: expect.objectContaining({ id: 'free-city' }),
    }))
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(2)

    const fallbackError = new Error('Overpass search failed')
    vi.mocked(searchNearbyPoisMultiFree).mockRejectedValueOnce(fallbackError)
    operations.length = 0
    const partialBudget = new MapScanBudget(e => e instanceof QuotaExhaustedError, undefined, 4)
    const partial = await planJourneyHalts(routeAnchors, 1400, 1500, { ...scanArgs, mapBudget: partialBudget })
    expect(partial).toContainEqual(expect.objectContaining({
      segment: expect.objectContaining({ purpose: 'overnight' }),
      hit: expect.objectContaining({ id: 'free-city' }),
    }))

    vi.mocked(searchNearbyPoisMultiFree).mockRejectedValueOnce(fallbackError)
    freeCitySearch.searchCitiesAlong.mockResolvedValueOnce([])
    const emptyBudget = new MapScanBudget(e => e instanceof QuotaExhaustedError, undefined, 4)
    await expect(planJourneyHalts(routeAnchors, 1400, 1500, { ...scanArgs, mapBudget: emptyBudget }))
      .rejects.toThrow('Overpass search failed')

    const resetAt = Date.now() + 60_000
    operations.length = 0
    vi.mocked(fetch).mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const op = JSON.parse(String(init?.body)).op as string
      operations.push(op)
      return op === 'nearby'
        ? Response.json({ code: 'MAPS_USER_DAILY_LIMIT', resetAt }, { status: 429 })
        : Response.json({ places: [] })
    })
    freeCitySearch.searchCitiesAlong.mockClear()

    await expect(planJourneyHalts(routeAnchors, 1400, 1500, { ...scanArgs, mapBudget: undefined }))
      .rejects.toMatchObject({ name: 'QuotaExhaustedError', dailyResetAt: resetAt })
    expect(freeCitySearch.searchCitiesAlong).toHaveBeenCalled()
    expect(operations).toContain('text')
    expect(operations).toContain('nearby')
  })
})


it('pauses only the refused account until the supplied UTC reset', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-13T23:59:59Z'))
  const resetAt = Date.parse('2026-12-14T00:00:00Z')
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ code: 'MAPS_USER_DAILY_LIMIT', resetAt }, { status: 429 }))
    .mockImplementation(async () => Response.json({ places: [] }))
  vi.stubGlobal('fetch', fetch)
  sessionState.accountId = 'account-one'
  expect((await requestGoogleMaps('text', {})).status).toBe(429)
  expect((await requestGoogleMaps('text', {})).status).toBe(429)
  expect(fetch).toHaveBeenCalledTimes(1)
  sessionState.accountId = 'account-two'
  expect((await requestGoogleMaps('text', {})).status).toBe(200)
  sessionState.accountId = 'account-one'
  vi.setSystemTime(resetAt)
  expect((await requestGoogleMaps('text', {})).status).toBe(200)
  expect(fetch).toHaveBeenCalledTimes(3)
})

// Exercise the provider under mocks, independent of the app's map policy.
vi.mock('../src/lib/appRoadPolicy', () => ({ appRoadMeasurementEnabled: () => true }))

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
import { routePath, roadLegBetween, clearRouteCacheForTests } from '../src/lib/routing'
import { getAssumptions } from '../src/lib/engine'
import { pointAtKm } from '../src/lib/geo'
import { quotaResetForTests } from '../src/lib/providers/quota'
import { requestGoogleMaps, resetGoogleMapsTransportForTests, UpstreamRateLimitError } from '../src/lib/providers/googleMapsTransport'
import { MapScanBudget } from '../src/lib/providers/mapScanBudget'
import { googleCitiesAlong, googleSmartPlaces, QuotaExhaustedError } from '../src/lib/providers/google'
import { searchNearbyPoisMultiFree } from '../src/lib/providers/free'

afterEach(() => { sessionState.accountId = ''; vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); quotaResetForTests(); resetGoogleMapsTransportForTests(); clearRouteCacheForTests() })

describe('proxy failure fallback', () => {
  it.each([400, 200])('does not split a refusal with HTTP %i', async status => {
    vi.stubEnv('VITE_OLA_ROUTES', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    const fetch = vi.fn(async () => Response.json({ legs: [] }, { status }))
    vi.stubGlobal('fetch', fetch)
    const result = await routePath([10, 11, 12].map(lat => ({ lat, lng: 77 })), getAssumptions({ transportMode: 'car' }))
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/ola-routes', expect.anything())
    expect(result.failure?.reason).toBe('validation')
    expect(result.map(l => l.source)).toEqual(['estimate', 'estimate'])
  })

  it.each([429, 401, 403, 503])('uses free search and a labelled road estimate (no demo server) after HTTP %i', async status => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/google-maps') return new Response('{}', { status })
      if (url.includes('open-meteo')) return Response.json({ results: [{ id: 1, name: 'Pune', latitude: 18.5, longitude: 73.8, country: 'India' }] })
      if (url.includes('wikipedia')) return Response.json({})
      throw new Error(`Unexpected URL ${url}`)
    }))
    expect((await searchPlacesText('Pune')).some(hit => hit.source === 'open-meteo')).toBe(true)
    expect((await searchNearbyPoisMulti([{ lat: 10, lng: 77 }])).some(hit => hit.source === 'osm')).toBe(true)
    expect(searchNearbyPoisMultiFree).toHaveBeenCalled()
    const route = await roadLegBetween({ lat: 10, lng: 77 }, { lat: 10.1, lng: 77.1 }, getAssumptions({ transportMode: 'car' }))
    // #791: no public OSRM demo fallback. The leg is the engine's estimate.
    expect(route.source).toBe('estimate')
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

describe('client transport deduplication and upstream 429 retry backoff', () => {
  it('deduplicates concurrent identical requests per owner and preserves independent subscriber cancellation', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    sessionState.accountId = 'acct-a'
    let resolveFetch!: (res: Response) => void
    let fetchSignal: AbortSignal | undefined
    const fetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      fetchSignal = init?.signal as AbortSignal
      return new Promise<Response>(resolve => { resolveFetch = resolve })
    })
    vi.stubGlobal('fetch', fetch)

    const ac1 = new AbortController()
    const p1 = requestGoogleMaps('text', { textQuery: 'Goa beaches' }, ac1.signal)
    const p2 = requestGoogleMaps('text', { textQuery: 'Goa beaches' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())

    ac1.abort()
    await expect(p1).rejects.toHaveProperty('name', 'AbortError')
    expect(fetchSignal?.aborted).toBe(false)

    resolveFetch(Response.json({ places: [{ id: 'g1' }] }))
    const res2 = await p2
    expect(res2.status).toBe(200)
    await expect(res2.json()).resolves.toEqual({ places: [{ id: 'g1' }] })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('aborts the shared fetch when the sole subscriber cancels', async () => {
    sessionState.accountId = 'acct-b'
    let fetchSignal: AbortSignal | undefined
    const fetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      fetchSignal = init?.signal as AbortSignal
      return new Promise<Response>(() => {})
    })
    vi.stubGlobal('fetch', fetch)
    const ac = new AbortController()
    const p = requestGoogleMaps('text', { textQuery: 'Hampi' }, ac.signal)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    ac.abort()
    await expect(p).rejects.toHaveProperty('name', 'AbortError')
    expect(fetchSignal?.aborted).toBe(true)
  })

  it('fails on upstream 429 without auto-retrying and enforces bounded cooldown before the next explicit request', async () => {
    vi.useFakeTimers()
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    sessionState.accountId = 'acct-c'
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ code: 'MAPS_UPSTREAM_RATE_LIMIT', retryAfterMs: 400 }, { status: 429, headers: { 'Retry-After': '1' } }))
      .mockResolvedValueOnce(Response.json({ places: [{ id: 'ok-1', displayName: { text: 'Fort' }, primaryType: 'tourist_attraction', types: ['tourist_attraction'], location: { latitude: 15.5, longitude: 73.8 } }] }))
    vi.stubGlobal('fetch', fetch)

    const sightArgs = { query: 'sight' as const, point: { lat: 15.5, lng: 73.8 }, routeCoords: [[73.8, 15.5], [73.9, 15.6]] as [number, number][], radiusM: 5000 }
    await expect(googleSmartPlaces(sightArgs)).rejects.toBeInstanceOf(UpstreamRateLimitError)
    expect(fetch).toHaveBeenCalledTimes(1)

    const nextExplicit = googleSmartPlaces(sightArgs)
    await vi.advanceTimersByTimeAsync(399)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    const hits = await nextExplicit
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(hits).toHaveLength(1)
  })

  it('bounds excessive upstream 429 delays and caps parallel Smart Day categories at 2 calls', async () => {
    vi.useFakeTimers()
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    vi.stubGlobal('location', { protocol: 'https:' })
    sessionState.accountId = 'acct-d'
    const fetch = vi.fn(async () =>
      Response.json({ code: 'MAPS_UPSTREAM_RATE_LIMIT', retryAfterMs: 60_000 }, { status: 429, headers: { 'Retry-After': '60' } }))
    vi.stubGlobal('fetch', fetch)

    const results = await Promise.allSettled([
      googleSmartPlaces({ query: 'sight', point: { lat: 15.5, lng: 73.8 }, routeCoords: [[73.8, 15.5], [73.9, 15.6]], radiusM: 5000 }),
      googleSmartPlaces({ query: 'meal', point: { lat: 15.5, lng: 73.8 }, radiusM: 5000 }),
    ])
    expect(results.every(r => r.status === 'rejected' && r.reason instanceof UpstreamRateLimitError)).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)

    const nextExplicit = requestGoogleMaps('text', { textQuery: 'Panaji' })
    await vi.advanceTimersByTimeAsync(4999)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    const res = await nextExplicit
    expect(res.status).toBe(429)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('aborts during upstream 429 cooldown before the next request dispatches', async () => {
    vi.useFakeTimers()
    sessionState.accountId = 'acct-e'
    const fetch = vi.fn(async () =>
      Response.json({ code: 'MAPS_UPSTREAM_RATE_LIMIT', retryAfterMs: 2000 }, { status: 429 }))
    vi.stubGlobal('fetch', fetch)

    const first = await requestGoogleMaps('text', { textQuery: 'Kochi' })
    expect(first.status).toBe(429)
    expect(fetch).toHaveBeenCalledTimes(1)

    const ac = new AbortController()
    const pending = requestGoogleMaps('text', { textQuery: 'Munnar' }, ac.signal)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(1)
    ac.abort()
    await expect(pending).rejects.toHaveProperty('name', 'AbortError')
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

it('keeps the synthetic Ola bend out of real Places transport', async () => {
  vi.stubGlobal('location', { protocol: 'https:' })
  vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
  vi.stubEnv('VITE_OLA_ROUTES', 'on')
  const { prepareSmartDay, discoverSmartDay } = await import('../src/pages/trip/journey/smartDayDiscovery')
  const { legKey } = await import('../src/lib/engine')
  const { encodePolyline } = await import('../src/lib/providers/polyline')
  const { seedData } = await import('../src/data/seed')
  const trip = structuredClone(seedData.trips[0])
  const start = { lat: 10, lng: 76 }
  const end = { lat: 10, lng: 76.5 }
  trip.startLocationCoords = start
  trip.transportMode = 'car'
  trip.roundTrip = false
  trip.destinationCoords = [end]
  trip.days = [{ ...trip.days[0], index: 0, stops: [{ ...trip.days[0].stops[0], ...end, status: 'confirmed' }] }]
  const geometry: [number, number][] = [[76, 10], [76.12345, 10.54321], [76.5, 10]]
  const query = prepareSmartDay({ trip, dayIndex: 0, identityGeneration: 1,
    legCorrections: { [legKey(start, end)]: { geometry, distanceKm: 123, durationMinutes: 456 } } })
  expect(query?.routePolyline).toContainEqual({ lat: 10.54321, lng: 76.12345 })
  const bodies: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    bodies.push(String(init.body))
    return Response.json({ places: [] })
  }))
  await discoverSmartDay(query, new AbortController().signal, searchNearbyPoisMulti, { assess: () => [] })
  expect(bodies.length).toBeGreaterThan(0)
  expect(bodies.some(raw => JSON.parse(raw).request?.searchAlongRouteParameters?.polyline?.encodedPolyline)).toBe(true)
  for (const raw of bodies) {
    const request = JSON.parse(raw).request
    const encoded = request?.searchAlongRouteParameters?.polyline?.encodedPolyline
    if (encoded) expect(encoded).toBe(encodePolyline([[76, 10], [76.5, 10]]))
    expect(raw).not.toContain(JSON.stringify(encodePolyline(geometry)))
    expect(raw).not.toContain('10.54321')
  }
})

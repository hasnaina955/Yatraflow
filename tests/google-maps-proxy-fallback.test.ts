import { afterEach, describe, expect, it, vi } from 'vitest'

const sessionState = vi.hoisted(() => ({ accountId: '' }))

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test-token', user: { id: sessionState.accountId } } } }) } },
}))
vi.mock('../src/lib/providers/free', async importOriginal => {
  const original = await importOriginal<typeof import('../src/lib/providers/free')>()
  return { ...original, searchNearbyPoisMultiFree: vi.fn(async () => [{ id: 'free', name: 'Free', latitude: 10, longitude: 77, kind: 'poi', source: 'osm' }]) }
})

import { searchPlacesText, searchNearbyPoisMulti } from '../src/lib/geocode'
import { roadLegBetween, clearRouteCacheForTests } from '../src/lib/routing'
import { routeFailureIsSplittable, RoutesHttpError, RoutesRefusalError } from '../src/lib/providers/routes'
import { getAssumptions } from '../src/lib/engine'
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

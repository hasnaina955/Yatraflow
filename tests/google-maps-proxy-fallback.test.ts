import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test-token' } } }) } },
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
import { searchNearbyPoisMultiFree } from '../src/lib/providers/free'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); quotaResetForTests(); clearRouteCacheForTests() })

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

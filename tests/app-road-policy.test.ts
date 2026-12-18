import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateSuggestionCache, isHaltCacheFresh } from '../src/hooks/useSuggestionCache'
import { allowedAppRoadResult, appRoadMeasurementEnabled } from '../src/lib/appRoadPolicy'
import { getAssumptions, legBetween } from '../src/lib/engine'
import { googleMapsDirectionsUrl } from '../src/lib/externalMaps'
import { googleEnabled } from '../src/lib/providers/google'
import { peekMeasuredLegs, roadLegBetween, routePath } from '../src/lib/routing'
import { routeDrawGrade } from '../src/lib/tripRoad'

const a = { lat: 15.50, lng: 73.83 }
const b = { lat: 15.60, lng: 74.00 }
const c = { lat: 15.45, lng: 74.09 }
const assumptions = getAssumptions({ transportMode: 'car' })
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('OpenFreeMap app roads (#791)', () => {
  it('does not call either road provider even with a Google key and Places enabled', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'fixture-key')
    const fetch = vi.fn(async () => { throw new Error('No provider call expected') })
    vi.stubGlobal('fetch', fetch)
    expect(googleEnabled()).toBe(true)
    expect(appRoadMeasurementEnabled()).toBe(false)
    const outbound = await routePath([a, b, c], assumptions)
    const day = await routePath([b, c], assumptions)
    const home = await roadLegBetween(c, a, assumptions)
    expect(fetch).not.toHaveBeenCalled()
    expect(outbound).toHaveLength(2)
    expect(outbound[0]).toMatchObject({
      ...legBetween(a, b, assumptions), geometry: [[a.lng, a.lat], [b.lng, b.lat]], source: 'estimate',
    })
    expect(day[0]?.geometry).toEqual([[b.lng, b.lat], [c.lng, c.lat]])
    expect(home.geometry).toEqual([[c.lng, c.lat], [a.lng, a.lat]])
    expect(home.source).toBe('estimate')
    expect(peekMeasuredLegs([a, b, c], assumptions.mode)).toEqual([undefined, undefined])
    expect(outbound.transportFailed).toBe(true)
  })

  it('rejects old road geometry and metrics in All days, Day and Return', () => {
    const oldRoad = {
      geometry: [[a.lng, a.lat], [73.95, 15.57], [b.lng, b.lat]] as [number, number][],
      distanceKm: 42,
      durationMinutes: 75,
    }
    for (const legacy of [oldRoad, { ...oldRoad, source: 'osrm' }, { ...oldRoad, source: 'google' }]) {
      expect(allowedAppRoadResult(legacy)).toBeUndefined()
      expect(routeDrawGrade(allowedAppRoadResult(legacy.geometry))).toBe('rough')
    }
    const map = read('../src/components/TripMap.tsx')
    expect(map).toContain('allowedAppRoadResult(measuredGeom)')
    expect(map).toContain('routeDrawGrade(geom.all)')
    expect(map).toContain('routeDrawGrade(geom[String(d.index)])')
    expect(map).toContain('routeDrawGrade(geom.return)')
    expect(map.match(/dashArray=\{rough \? ROUGH_DASH/g)).toHaveLength(3)
    expect(map).toContain('Dashed lines show estimates, not road directions.')
    expect(read('../src/pages/trip/MapTab.tsx')).toContain('allowedAppRoadResult(suppliedRoad)')
    expect(read('../src/components/BoardView.tsx')).toContain('allowedAppRoadResult(suppliedRoad)')
    expect(read('../src/hooks/useSuggestionCache.ts')).toContain('const CACHE_VERSION = 11')
  })

  it('discards old automatic results but preserves manual halt drafts with valid inputs', () => {
    const ts = 100
    const map = { segments: [], plan: [], inputsHash: 'road', scopeKm: 30, ts }
    const fraction = { hits: [], inputsHash: 'road', scopeKm: 30, ts }
    const draft = { segments: [], plan: [{ km: 40, minutes: 10, purpose: 'meal' }], inputsHash: 'estimate', ts }
    const raw = JSON.stringify({ map, fraction, halts: { 0: draft } })
    const old = hydrateSuggestionCache(null, raw, 1, ts + 1)
    expect(old).toEqual({ map: null, fraction: null, halts: { 0: draft } })
    expect(isHaltCacheFresh(old.halts[0] ?? null, 'estimate')).toBe(true)
    expect(isHaltCacheFresh(old.halts[0] ?? null, 'different-road')).toBe(false)
    expect(hydrateSuggestionCache(raw, null, 1, ts + 1).map).toEqual(map)
    expect(read('../src/pages/trip/map/useCorridorCache.ts')).toContain('const degradedScan = appRoadMeasurementEnabled() &&')
    expect(hydrateSuggestionCache(null, raw, 0, ts + 1).halts).toEqual({})
  })

  it('preserves the plain Google Maps directions URL for a selected day', () => {
    const link = new URL(googleMapsDirectionsUrl([a, b, c])!)
    expect(link.origin + link.pathname).toBe('https://www.google.com/maps/dir/')
    expect(link.searchParams.get('origin')).toBe('15.500000,73.830000')
    expect(link.searchParams.get('waypoints')).toBe('15.600000,74.000000')
    expect(link.searchParams.get('destination')).toBe('15.450000,74.090000')
    expect(link.searchParams.has('key')).toBe(false)
    expect(googleMapsDirectionsUrl([a])).toBeNull()
  })
})

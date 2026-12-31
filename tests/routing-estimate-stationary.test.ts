// #791 review: run the real map policy (road measurement off). Do not mock
// appRoadPolicy here: the mock in other routing tests hid a stay at one pin
// that became an estimate with distance and a traffic allowance.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAssumptions } from '../src/lib/engine'
import { appRoadMeasurementEnabled } from '../src/lib/appRoadPolicy'
import { clearRouteCacheForTests, peekMeasuredLegs, roadLegBetween, routePath } from '../src/lib/routing'
import { roadViewMeasured } from '../src/lib/tripRoad'

const A = { lat: 15.5, lng: 73.8 }
const B = { lat: 15.2, lng: 74 }
const asm = getAssumptions({ transportMode: 'car' })
const zero = { distanceKm: 0, durationMinutes: 0, stationary: true, source: 'estimate' }

const fetchSpy = vi.fn(async () => { throw new Error('No request is allowed while measurement is off') })

beforeEach(() => {
  clearRouteCacheForTests()
  fetchSpy.mockClear()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => { vi.unstubAllGlobals() })

describe('a stay at one pin while road measurement is off', () => {
  it('runs with the real policy', () => {
    expect(appRoadMeasurementEnabled()).toBe(false)
  })

  it('returns an exact zero from roadLegBetween', async () => {
    expect(await roadLegBetween(A, { ...A }, asm)).toMatchObject(zero)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('keeps the zero in A -> A -> B and estimates only the real leg', async () => {
    const legs = await routePath([A, { ...A }, B], asm)
    expect(legs).toHaveLength(2)
    expect(legs[0]).toMatchObject(zero)
    expect(legs[1].source).toBe('estimate')
    expect(legs[1].stationary).toBeUndefined()
    expect(legs[1].distanceKm).toBeGreaterThan(0)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('settles an all-stationary path without a failure flag', async () => {
    const legs = await routePath([A, { ...A }, { ...A }], asm)
    expect(legs).toHaveLength(2)
    for (const leg of legs) expect(leg).toMatchObject(zero)
    expect(legs.transportFailed).toBeUndefined()
  })

  it('peeks the zero and leaves the real leg unmeasured', () => {
    const peeked = peekMeasuredLegs([A, { ...A }, B], 'car')
    expect(peeked[0]).toMatchObject(zero)
    expect(peeked[1]).toBeUndefined()
  })
})

describe('the Overview estimate marker', () => {
  const leg = (source: 'google' | 'estimate') => ({ source, distanceKm: 1, durationMinutes: 1, geometry: [] as [number, number][] })

  it('counts a road as measured only with a provider leg', () => {
    expect(roadViewMeasured({ status: 'ok', legs: null })).toBe(false)
    expect(roadViewMeasured({ status: 'ok', legs: [] })).toBe(false)
    expect(roadViewMeasured({ status: 'ok', legs: [leg('estimate')] })).toBe(false)
    expect(roadViewMeasured({ status: 'pending', legs: [leg('google')] })).toBe(false)
    expect(roadViewMeasured({ status: 'ok', legs: [leg('estimate'), leg('google')] })).toBe(true)
  })

  it('is what the Overview ribbon reads', () => {
    const overview = readFileSync(new URL('../src/pages/trip/OverviewTab.tsx', import.meta.url), 'utf8')
    expect(overview).toMatch(/overviewRibbonLine\(totals, roadViewMeasured\(road\), formatInr\)/)
    expect(overview).not.toMatch(/overviewRibbonLine\(totals, road\?\.status === 'ok'/)
  })
})

describe('flight arcs on the estimate-only map', () => {
  const map = readFileSync(new URL('../src/components/TripMap.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

  it('does not put the flight journey into the measured road geometry', () => {
    expect(map).not.toMatch(/tripJourneyGeometry/)
    expect(map).toMatch(/allowedAppRoadResult\(measuredGeom\) \?\? NO_ROAD_GEOM/)
  })

  it('keeps all-days flight paint independent of the road switch', () => {
    const paint = map.slice(map.indexOf('const flightPaint ='), map.indexOf('const allRouteGrade ='))
    expect(paint).toContain('flightRoutePaint(dayRoutePoints, dayFilter)')
    expect(paint).not.toContain('appRoadMeasurementEnabled')
  })

  it('draws air sectors as arcs and ground legs in the dashed estimate paint', () => {
    expect(map).toContain('flightRoutePaint(dayRoutePoints, dayFilter)')
    expect(map).toMatch(/flightPaint\.ground\.map\([\s\S]*?dashArray=\{ROUGH_DASH\}/)
    expect(map).toMatch(/flightPaint\.arcs\.map\(/)
  })
})

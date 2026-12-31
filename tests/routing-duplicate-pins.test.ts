// Exercise Ola duplicate-pin handling through /api/ola-routes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTripPersisted } from '../src/store/store'
import { getAssumptions, legKey } from '../src/lib/engine'
import { resetOlaRoutesTransportForTests } from '../src/lib/providers/olaRoutes'
import {
  clearRouteCacheForTests, peekMeasuredLegs, roadLegBetween, routeCacheSizeForTests, routePath,
} from '../src/lib/routing'
import {
  buildRoadChain, cardTotals, correctionsFromLegs, mapReturnGeometryFromLegs,
  mapRoadViewFromLegs, measureDayRide, measureRoadChain, resolvedLegs,
} from '../src/lib/tripRoad'
import { echoShape, round5, type LatLngPoint } from './helpers/googleRoutesEcho'

vi.mock('../src/lib/supabase', async () => {
  const { memberBootstrapClient } = await import('./helpers/memberBootstrapClient')
  const success = { data: [], error: null }
  return {
    isSupabaseConfigured: true,
    supabase: memberBootstrapClient({
      auth: { getSession: async () => ({ data: { session: { access_token: 'test-token', user: { id: 'owner' } } } }) },
      from: () => ({
        select: () => ({ limit: async () => success }),
        insert: () => ({ ...success, select: async () => success }),
      }),
    }),
  }
})

const A = { lat: 15.5, lng: 73.8 }
const B = { lat: 15.2, lng: 74 }
const C = { lat: 15.3, lng: 73.9 }
const D = { lat: 15.1, lng: 74.1 }
const asm = getAssumptions({ transportMode: 'car' })
const zero = { distanceKm: 0, durationMinutes: 0, stationary: true, source: 'estimate' }
const shape = (a: LatLngPoint, b: LatLngPoint) => round5(echoShape([a, b]))

async function newTrip(roundTrip: boolean) {
  const { trip, persisted } = await createTripPersisted('owner', {
    name: 'Goa', startLocation: 'Panaji', startLocationCoords: A,
    destinations: ['Margao'], destinationCoords: [B], roundTrip,
    startDate: '2026-12-19', endDate: '2026-12-20', travellers: 2,
    transportMode: 'car', budgetPerPersonInr: 5000, travelStyle: 'balanced', fixedCommitments: [],
  })
  expect(persisted).toBe(true)
  return trip
}

function answer(points: LatLngPoint[]) {
  const legs = points.slice(1).map((end, i) => ({
    km: (i + 1) * 10,
    min: (i + 1) * 15,
    // A small loop still has a bend when adjacent pins round to the same vertex.
    coords: Math.abs(points[i].lat - end.lat) < 0.000005 && points[i].lng === end.lng
      ? [[end.lng, points[i].lat], [end.lng + 0.001, end.lat], [end.lng, end.lat]]
      : round5(echoShape([points[i], end])),
  }))
  return Response.json({ legs })
}

const requests: LatLngPoint[][] = []
const proxy = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as { origin: LatLngPoint; destination: LatLngPoint; waypoints?: LatLngPoint[] }
  if (url !== '/api/ola-routes') throw new Error('Unexpected request')
  const points = [body.origin, ...(body.waypoints ?? []), body.destination]
  requests.push(points)
  return answer(points)
})

beforeEach(() => {
  requests.length = 0
  proxy.mockClear()
  vi.stubEnv('VITE_OLA_ROUTES', 'on')
  vi.stubGlobal('location', { protocol: 'https:' })
  vi.stubGlobal('fetch', proxy)
})

afterEach(() => {
  clearRouteCacheForTests()
  resetOlaRoutesTransportForTests()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('adjacent pins through the Ola routes proxy', () => {
  it('uses no road quota for a train trip or a single train stop preview', async () => {
    const train = getAssumptions({ transportMode: 'train' })
    const preview = await roadLegBetween(A, B, train)
    const legs = await routePath([A, B, C], train)
    expect(proxy).not.toHaveBeenCalled()
    expect(preview.source).toBe('estimate')
    expect(legs.map(leg => leg.source)).toEqual(['estimate', 'estimate'])
  })

  it.each([false, true])('keeps the automatic stops and reuses the road on reopen (round trip %s)', async roundTrip => {
    const trip = await newTrip(roundTrip)
    const chain = buildRoadChain(trip)
    const stops = trip.days.flatMap(day => day.stops)
    expect(stops.map(stop => stop.autoRole)).toEqual(['start', 'end'])
    expect(chain.points).toEqual(roundTrip ? [A, A, B, A] : [A, A, B])
    expect(chain.ptStopId.slice(1, 3)).toEqual(stops.map(stop => stop.id))
    const result = await measureRoadChain(chain.points, asm, { retryDelayMs: 0 })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const { legs } = result
    expect(legs).toHaveLength(chain.points.length - 1)
    expect(legs[0]).toMatchObject(zero)
    expect(legs[1]).toMatchObject({ distanceKm: 10, durationMinutes: 15, source: 'ola', geometry: shape(A, B) })
    const costs = correctionsFromLegs(chain, legs)
    expect(costs[legKey(A, A)]).toMatchObject({ distanceKm: 0, durationMinutes: 0 })
    expect(costs[legKey(A, B)].distanceKm).toBe(10)
    expect(mapRoadViewFromLegs(chain, legs, [0, 1])).toEqual({
      geometry: shape(A, B), totalKm: 10, totalMin: 15, dayRoadKm: [0, 10],
    })
    expect(mapReturnGeometryFromLegs(chain, legs)).toEqual(roundTrip ? shape(B, A) : null)
    if (roundTrip) {
      expect(costs[legKey(B, A)]).toMatchObject({ distanceKm: 20, durationMinutes: 30 })
    }
    expect(cardTotals(trip).measured).toBe(true)
    const reopened = buildRoadChain(structuredClone(trip))
    expect(await measureRoadChain(reopened.points, asm)).toEqual(result)
    expect(requests).toEqual([roundTrip ? [A, B, A] : [A, B]])
    expect(proxy).toHaveBeenCalledOnce()
    expect(routeCacheSizeForTests()).toBe(roundTrip ? 2 : 1)
  })

  it('keeps a cached middle leg between two new legs after an edit', async () => {
    const trip = await newTrip(false)
    await measureRoadChain(buildRoadChain(trip).points, asm)
    trip.startLocationCoords = C
    trip.destinationCoords = [D]
    const stop = trip.days[1].stops[0]
    trip.days[1].stops.push({ ...stop, id: 'second-stop', orderInDay: 2 })
    const chain = buildRoadChain(trip)
    expect(chain.points).toEqual([C, A, B, B, D])
    const legs = await routePath(chain.points, asm)
    expect(legs.map(leg => leg.distanceKm)).toEqual([10, 10, 0, 30])
    expect(legs[2]).toMatchObject(zero)
    expect(legs[3].geometry).toEqual(shape(B, D))
    expect(peekMeasuredLegs(chain.points, asm.mode)).toEqual(legs)
    expect(await routePath([B, D], asm)).toEqual([legs[3]])
    expect(requests).toEqual([[A, B], [C, A, B, D]])
  })

  it('settles a stay at one pin without a request, retry or measured line', async () => {
    const points = [A, { ...A }, A, A]
    const sleep = vi.fn(async () => {})
    const result = await measureRoadChain(points, asm, { sleep })
    expect(result).toMatchObject({ ok: true, legs: [zero, zero, zero] })
    if (!result.ok) return
    expect(resolvedLegs(result.legs)).toBeNull()
    expect(await measureDayRide(points, asm, { sleep })).toEqual(result)
    expect(await roadLegBetween(A, A, asm)).toMatchObject(zero)
    expect(sleep).not.toHaveBeenCalled()
    expect(proxy).not.toHaveBeenCalled()
    expect(routeCacheSizeForTests()).toBe(0)
  })

  it('shares a pending route while each caller keeps its own stop positions', async () => {
    const [first, second] = await Promise.all([
      routePath([A, A, B, C], asm), routePath([A, B, B, C], asm),
    ])
    expect(first.map(leg => leg.distanceKm)).toEqual([0, 10, 20])
    expect(second.map(leg => leg.distanceKm)).toEqual([10, 0, 20])
    expect(requests).toEqual([[A, B, C]])
  })

  it('distinguishes exact repeats from nearby pins and invalid coordinates', async () => {
    const near = { ...A, lat: A.lat + 0.000001 }
    const invalid = { lat: 0, lng: 0 }
    expect(await roadLegBetween(A, near, asm)).toMatchObject({ source: 'ola' })
    expect(await roadLegBetween(A, A, asm)).toMatchObject(zero)
    expect(peekMeasuredLegs([A, A, near], asm.mode)).toMatchObject([zero, { source: 'ola' }])
    expect((await roadLegBetween(invalid, invalid, asm)).stationary).toBeUndefined()
    expect(requests).toEqual([[A, near]])
  })

  it('keeps proxy failures visible and retries the real leg on reopen', async () => {
    const points = [A, A, B, B]
    const sleep = vi.fn(async () => {})
    proxy.mockResolvedValueOnce(new Response(null, { status: 503 }))
    expect(await measureRoadChain(points, asm, { sleep })).toEqual({
      ok: false,
      failure: { reason: 'unavailable', status: 503 },
    })
    expect(sleep).not.toHaveBeenCalled()
    expect(proxy).toHaveBeenCalledOnce()
    expect(routeCacheSizeForTests()).toBe(0)
    expect(await measureRoadChain(points, asm)).toMatchObject({
      ok: true, legs: [zero, { source: 'ola', geometry: shape(A, B) }, zero],
    })
    expect(proxy).toHaveBeenCalledTimes(2)
  })
})

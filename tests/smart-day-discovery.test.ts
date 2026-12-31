import { describe, expect, it, vi } from 'vitest'
import type { Trip } from '../src/data/types'
import { legKey, type LegEstimate } from '../src/lib/engine'
import { QuotaExhaustedError } from '../src/lib/providers/google'
import type { PlaceHit } from '../src/lib/providers/hits'
import { discoverSmartDay, prepareSmartDay, type SmartDayInput } from '../src/pages/trip/journey/smartDayDiscovery'

function input(dayIndex = 0): SmartDayInput {
  const trip: Trip = {
    id: 'trip', name: 'Weekend', startLocation: 'Home', startLocationCoords: { lat: 10, lng: 76 },
    destinations: ['Hill'], destinationCoords: [{ lat: 10, lng: 76.5 }],
    startDate: '2026-12-14', endDate: '2026-12-15', travellers: 2, transportMode: 'car',
    roundTrip: false, budgetPerPersonInr: 1000, travelStyle: 'balanced', fixedCommitments: [],
    days: [{ id: 'd0', index: 0, stops: [{
      id: 'base', title: 'Hill Inn', locationName: 'Hill', category: 'hotel', lat: 10, lng: 76.5,
      orderInDay: 1, status: 'confirmed', visitMinutes: 20, entryFeeInrPerPerson: 0,
      transportCostInrTotal: 0, priority: 'must-do',
    }] }, { id: 'd1', index: 1, stops: [] }],
    expenses: [], members: [], coverEmoji: '', visibility: 'private', createdAt: 1, updatedAt: 1,
  }
  return { trip, dayIndex, identityGeneration: 7 }
}

const museum: PlaceHit = {
  id: 'm', name: 'Hill museum', latitude: 10.01, longitude: 76.5, category: 'museum', kind: 'poi', source: 'osm',
}
const signal = new AbortController().signal

describe('smart day discovery', () => {
  it('makes no provider request without a real anchor or for a locked day', async () => {
    const request = input()
    request.trip.days[0].stops = []
    request.trip.startLocationCoords = undefined
    const search = vi.fn()
    expect((await discoverSmartDay(prepareSmartDay(request), signal, search)).status).toBe('needs-anchor')
    expect(search).not.toHaveBeenCalled()
    const locked = input(1)
    locked.trip.days[1].locked = true
    expect(prepareSmartDay(locked)).toBeNull()
  })

  it('uses the previous stay as one point on a blank day and respects the saved minute scope', async () => {
    const query = prepareSmartDay({ ...input(1), scopeMinutes: 15 })
    const search = vi.fn(async () => [museum])
    const result = await discoverSmartDay(query, signal, search)
    expect(search).toHaveBeenCalledTimes(1)
    expect(search).toHaveBeenCalledWith([{ lat: 10, lng: 76.5 }], 5000, expect.any(Number), expect.objectContaining({
      purposes: ['meal', 'sight'], routeCoords: null, signal, rejectOnFailure: true,
    }))
    expect(result.status).toBe('ready')
    expect(result.snapshot?.discoveryDayIndex).toBe(1)
    expect(result.snapshot?.dayAttribution.daySpanKm(0)).toBeNull()
    expect(result.snapshot?.detourMinFor(museum)).toBeCloseTo(2 * 1.112 * 60 / query!.speedKmph, 2)
  })

  it('keeps an onward destination on a day with no visits and uses the real start after a non-hotel', () => {
    const request = input(1)
    request.trip.destinationCoords = [{ lat: 10, lng: 77 }]
    expect(prepareSmartDay(request)?.anchors).toEqual([{ lat: 10, lng: 76.5 }, { lat: 10, lng: 77 }])
    request.trip.days[0].stops[0].category = 'museum'
    request.trip.destinationCoords = []
    expect(prepareSmartDay(request)?.anchors).toEqual([{ lat: 10, lng: 76.5 }])
  })

  it('orients a measured road, checks all geometry for freshness and avoids fallback lines', async () => {
    const request = input()
    const key = legKey(request.trip.startLocationCoords!, request.trip.days[0].stops[0])
    const leg: LegEstimate = {
      distanceKm: 60, durationMinutes: 80, geometry: [[76.5, 10], [76.2, 10.08], [76, 10]],
    }
    request.legCorrections = { [key]: leg }
    const query = prepareSmartDay(request)
    expect(query?.routePolyline).toEqual([{ lat: 10, lng: 76 }, { lat: 10.08, lng: 76.2 }, { lat: 10, lng: 76.5 }])
    expect(query?.opts.routeCoords).toEqual([[76, 10], [76.5, 10]])
    expect(prepareSmartDay({ ...request, identityGeneration: 8 })?.key).not.toBe(query?.key)
    leg.geometry![1][1] += 0.01
    expect(prepareSmartDay(request)?.key).not.toBe(query?.key)
    leg.estimated = true
    const fallback = prepareSmartDay(request)
    expect(fallback?.opts.routeCoords).toBeNull()
    await discoverSmartDay(fallback, signal, async anchors => {
      expect(anchors).toEqual([{ lat: 10, lng: 76 }, { lat: 10, lng: 76.5 }])
      return []
    })
  })

  it('uses both trip endpoints without sending any of the 499 interior road points', async () => {
    const request = input()
    const key = legKey(request.trip.startLocationCoords!, request.trip.days[0].stops[0])
    const geometry: [number, number][] = Array.from({ length: 501 }, (_, i) => [76 + i / 1000, 10])
    request.legCorrections = { [key]: { distanceKm: 55, durationMinutes: 76, geometry } }
    const query = prepareSmartDay(request)
    const search = vi.fn(async () => [museum])
    await discoverSmartDay(query, signal, search)
    expect(search).toHaveBeenCalledWith([
      { lat: 10, lng: 76 }, { lat: 10, lng: 76.5 },
    ], 10000, 16, expect.objectContaining({ routeCoords: [[76, 10], [76.5, 10]] }))
  })

  it('keeps meals out of the sight rail and charges extra driving once in each direction', async () => {
    const query = prepareSmartDay({ ...input(), scopeMinutes: 15 })
    const lunch: PlaceHit = { ...museum, id: 'f', name: 'Kitchen', category: 'food', offRouteKm: 4.2 }
    const unknown: PlaceHit = { ...museum, id: 'u', name: 'Quay', fromGoogleAlongRoute: true }
    const result = await discoverSmartDay(query, signal, async () => [
      museum, lunch, unknown, { ...museum }, { ...museum, id: 'a', name: 'Town', isPopulatedPlace: true },
      { ...museum, id: 'b', name: 'Far', offRouteKm: 20 }, { ...museum, id: 'c', name: 'Invalid', latitude: 100 },
      { ...museum, id: 'd', name: 'Hotel', category: 'hotel' },
      { ...museum, id: 'e', name: 'Airport', category: 'travel' },
    ])
    expect(result.hits).toEqual([museum, lunch, unknown])
    expect(result.snapshot?.altPool).toEqual(result.hits)
    expect(result.snapshot?.pois.map(row => row.hit)).toEqual([museum, unknown])
    expect(result.snapshot?.detourMinFor(lunch)).toBeCloseTo(8.4 * 60 / query!.speedKmph)
    expect(result.snapshot?.detourMinFor(unknown)).toBeNull()
  })

  it('keeps an existing sight available for detour accounting without offering it again', async () => {
    const request = input()
    request.trip.days[0].stops.unshift({
      ...request.trip.days[0].stops[0], id: 'existing', title: museum.name, locationName: museum.name, category: 'museum',
      lat: museum.latitude, lng: museum.longitude, orderInDay: 0,
    })
    const result = await discoverSmartDay(prepareSmartDay(request), signal, async () => [museum])
    expect(result.status).toBe('empty')
    expect(result.snapshot?.altPool).toEqual([])
    expect(result.snapshot?.pois.map(row => row.hit)).toEqual([museum])
    const next = await discoverSmartDay(prepareSmartDay({ ...request, dayIndex: 1 }), signal, async () => [museum])
    expect(next.snapshot?.pois).toEqual([])
  })

  it('keeps quota and outages distinct from a successful empty search', async () => {
    const query = prepareSmartDay(input())
    const search = vi.fn().mockRejectedValueOnce(new QuotaExhaustedError('nearbySearch'))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([])
    expect(await discoverSmartDay(query, signal, search)).toMatchObject({ status: 'quota', snapshot: null })
    expect(await discoverSmartDay(query, signal, search)).toMatchObject({ status: 'failed', snapshot: null })
    expect(await discoverSmartDay(query, signal, search)).toMatchObject({ status: 'empty', hits: [] })
  })

  it('discards even a successful provider response when the scan has been cancelled', async () => {
    const controller = new AbortController()
    const late = discoverSmartDay(prepareSmartDay(input()), controller.signal, async () => {
      controller.abort()
      return [museum]
    })
    await expect(late).rejects.toMatchObject({ name: 'AbortError' })
  })
})

it('uses the insertion slot in sorted order and ignores rejected predecessors', async () => {
  const { stopLegContext } = await import('../src/lib/stopForm')
  const { trip } = input()
  const base = trip.days[0].stops[0]
  trip.days[0].stops = [3, 1, 2].map(orderInDay => ({ ...base, id: String(orderInDay), orderInDay,
    lng: 76 + orderInDay, status: orderInDay === 2 ? 'rejected' : 'confirmed' }))
  const at = (position: number) => stopLegContext({ mode: 'add', dayIndex: 0, position }, trip)?.fromPoint.lng
  expect([at(0), at(1), at(2), at(3)]).toEqual([76, 77, 77, 79])
  expect(stopLegContext({ mode: 'add', dayIndex: 0 }, trip)?.fromPoint.lng).toBe(79)
})

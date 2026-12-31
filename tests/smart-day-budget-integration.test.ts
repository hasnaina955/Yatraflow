// Run the production Google classifier, server field mask, itinerary engine and
// writer. Simulate the network at fetch so a second request cannot hide behind
// one call to a search helper.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildRequest } from '../api/google-maps.js'
import type { Trip } from '../src/data/types'
import { legKey } from '../src/lib/engine'
import { requireHitCoords, searchNearbyPoisMulti } from '../src/lib/geocode'
import { placeIdentity } from '../src/lib/placeIdentity'
import { projectOntoPolyline, type PlaceHit } from '../src/lib/providers/hits'
import { quotaResetForTests } from '../src/lib/providers/quota'
import { evaluateSmartDay, smartDayGaps, smartDayPlan, type SmartDayInput } from '../src/lib/smartDayPlan'
import { buildJourneyDays } from '../src/pages/trip/journey/journeyDays'
import { discoverSmartDay, prepareSmartDay, type SmartDayResult } from '../src/pages/trip/journey/smartDayDiscovery'
import type { SmartDayMapSnapshot } from '../src/pages/trip/journey/smartDayReuse'
import { createSmartDaySession } from '../src/pages/trip/journey/smartDaySession'
import { plannedDriveBudget } from '../src/pages/trip/map/LensRailExtras'
import { createSmartDayProjection } from '../src/pages/trip/timeline/smartDayWriter'

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test-token' } } }) } },
}))

const museum: PlaceHit = {
  id: 'museum', name: 'Maritime gallery', kind: 'poi', category: 'museum', source: 'osm',
  latitude: 15.498, longitude: 73.8515, openTime: '10:00', closeTime: '17:00',
}
const workshop: PlaceHit = {
  ...museum, id: 'craft', name: 'Heritage print workshop', category: 'sightseeing', latitude: 15.5, longitude: 73.868,
}
const lunch: PlaceHit = {
  ...museum, id: 'lunch', name: 'Mandovi kitchen', category: 'food',
  latitude: 15.501, longitude: 73.889, openTime: '11:30', closeTime: '15:00',
}
const closed: PlaceHit = {
  ...lunch, id: 'closed', name: 'Breakfast house', longitude: 73.877, openTime: '06:00', closeTime: '09:00',
}

// Text Search Pro does not provide opening hours or reviews.
function googleResult(place: PlaceHit) {
  const primaryType = place.category === 'food' ? 'restaurant' : 'museum'
  return {
    id: 'g-' + place.id, displayName: { text: place.name }, primaryType,
    types: primaryType === 'restaurant' ? [primaryType] : [primaryType, 'tourist_attraction'],
    location: { latitude: place.latitude, longitude: place.longitude },
  }
}

function proxy(sights: PlaceHit[] = [], meals: PlaceHit[] = [], status = 200) {
  const requests: string[] = []
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const { op, request } = JSON.parse(String(init.body))
    const call = buildRequest(op, request)
    if (url !== '/api/google-maps' || call?.sku !== 'maps_text_pro') throw new Error('Unexpected transport')
    requests.push(request.textQuery)
    const matches = /restaurant|cafe|dhaba|food/i.test(request.textQuery) ? meals : sights
    return Response.json({ places: matches.map(googleResult) }, { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { requests, fetchMock }
}

function drive(travelStyle: Trip['travelStyle'] = 'balanced') {
  const trip: Trip = {
    id: 'goa', name: 'Old Goa', startLocation: 'Panaji', destinations: ['Old Goa'],
    startLocationCoords: { lat: 15.4989, lng: 73.8278 }, destinationCoords: [{ lat: 15.501, lng: 73.919 }],
    startDate: '2026-12-14', endDate: '2026-12-14', travellers: 2, transportMode: 'car',
    roundTrip: false, budgetPerPersonInr: 8500, travelStyle, fixedCommitments: [],
    days: [{ id: 'day-a', index: 0, title: 'Panaji to Old Goa', startTime: '10:30', stops: [{
      id: 'hotel', title: 'Old Goa guesthouse', category: 'hotel', locationName: 'Old Goa',
      lat: 15.501, lng: 73.919, visitMinutes: 30, entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
      priority: 'must-do', status: 'confirmed', orderInDay: 1,
    }] }],
    expenses: [], members: [], coverEmoji: '', visibility: 'private', createdAt: 1, updatedAt: 1,
  }
  const geometry: [number, number][] = [[73.8278, 15.4989], [73.8515, 15.498], [73.868, 15.5], [73.889, 15.501], [73.919, 15.501]]
  const polyline = geometry.map(([lng, lat]) => ({ lat, lng }))
  const legCorrections = {
    [legKey(trip.startLocationCoords!, trip.days[0].stops[0])]: { distanceKm: 11, durationMinutes: 26, geometry },
  }
  const routeKmOf = (latitude: number, longitude: number) => projectOntoPolyline({ latitude, longitude }, polyline)?.km ?? null
  const project = createSmartDayProjection({ trip, road: { routeKmOf, road: { routeKey: 'road' } } })
  const query = prepareSmartDay({ trip, dayIndex: 0, legCorrections, identityGeneration: 1 })
  if (!query?.opts.routeCoords) throw new Error('Expected a measured road')
  function input(result: SmartDayResult): SmartDayInput {
    const day = buildJourneyDays({
      trip, snapshot: result.snapshot, presence: placeIdentity(trip), editable: true,
      dnaVector: null, manualPicksByDay: new Map(), legCorrections, netAddedRoad: { routeKmOf, routeKey: 'road' },
    }).byDay.get(0)
    if (!day) throw new Error('Expected a journey day')
    const budget = plannedDriveBudget(day.dayStops, day.projection.rows, day.budgetMin, true)
    return {
      trip, projection: day.projection, legCorrections, mealSlots: day.slots,
      plannedDetourMin: budget.kind === 'empty' ? 0 : budget.usedMin,
      preview: rows => project(rows, 0),
    }
  }
  const assess = (result: SmartDayResult) => smartDayGaps(input(result))
  const search = (hits?: PlaceHit[], signal = new AbortController().signal) =>
    discoverSmartDay(query, signal, hits ? async () => hits : undefined, { assess })
  return { trip, query, input, search }
}

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
  vi.stubGlobal('location', { protocol: 'https:' })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  quotaResetForTests()
})

describe('Smart day search cost and itinerary quality', () => {
  it('keeps the stops and clocks from a full Google scan when free search has no places', async () => {
    const { query, input, search } = drive()
    const { requests, fetchMock } = proxy([museum], [lunch])
    // Same route and responses as the previous general search.
    const full = await searchNearbyPoisMulti(query.anchors, query.scopeKm * 1000, 16, query.opts)
    expect(requests).toHaveLength(11)
    const previous = smartDayPlan(input(await discoverSmartDay(query, new AbortController().signal, async () => full, { assess: () => [] })))
    requests.length = 0
    fetchMock.mockClear()
    const session = createSmartDaySession()
    const request = { query, dayIndex: 0, tripId: query.trip.id, identityGeneration: 1, mapRevision: null }
    const open = () => session.acquire(request, signal => search([], signal))
    const initial = open()
    const current = input(await initial.promise)
    initial.release()
    const selected = smartDayPlan(current)
    expect(requests).toHaveLength(2)
    expect(selected.picks.map(p => p.stop.title).sort()).toEqual([lunch.name, museum.name].sort())
    expect(selected.fit?.arrivals).toEqual(previous.fit?.arrivals)
    expect(selected.fit?.addedMinutes).toBe(previous.fit?.addedMinutes)
    expect(selected.fit?.unverifiedHours).toHaveLength(2)
    for (const { row } of selected.picks) await requireHitCoords(row.hit)
    const meal = selected.picks.find(p => p.row.hit.category === 'food')!
    expect(evaluateSmartDay(current, [meal.row]).reason).toBe('window')
    smartDayPlan({ ...current, excludeKeys: new Set(selected.picks.map(p => p.row.key)) })
    const reopened = open()
    expect(smartDayPlan(input(await reopened.promise)).fit).toEqual(selected.fit)
    reopened.release()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps three feasible places and split opening hours from one mocked Overpass response', async () => {
    const { input, search } = drive()
    const osm = (p: PlaceHit, tags: Record<string, string>, id: number) => ({
      type: 'node', id, lat: p.latitude, lon: p.longitude,
      tags: { name: p.name, opening_hours: p.openTime + '-' + p.closeTime, ...tags },
    })
    const elements = [
      osm(museum, { tourism: 'museum' }, 1), osm(workshop, { tourism: 'attraction' }, 2),
      osm(lunch, { amenity: 'restaurant', opening_hours: 'Mo-Sa 06:00-09:00,11:30-15:00' }, 3),
      osm({ ...closed, name: 'Morning chapel' }, { amenity: 'place_of_worship' }, 4),
    ]
    const fetchMock = vi.fn(async (url: string) => {
      if (!url.includes('overpass')) throw new Error('Unexpected provider')
      return Response.json({ elements })
    })
    vi.stubGlobal('fetch', fetchMock)
    const plan = smartDayPlan(input(await search()))
    expect(plan.picks.map(p => p.stop.title).sort()).toEqual([museum.name, workshop.name, lunch.name].sort())
    expect(plan.fit?.unverifiedHours).toEqual([])
    expect(plan.picks.find(p => p.stop.title === lunch.name)?.stop).toMatchObject({ openTime: '11:30', closeTime: '15:00' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toContain('overpass')
  })

  it('does not spend more after a relaxed day fills with a sight and lunch', async () => {
    const { input, search } = drive('relaxed')
    const { fetchMock } = proxy()
    const plan = smartDayPlan(input(await search([museum, lunch])))
    expect(plan.picks.map(p => p.stop.title).sort()).toEqual([museum.name, lunch.name].sort())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lets lunch compete when three free sights leave a meal window unfilled', async () => {
    const { input, query, search } = drive()
    const { requests } = proxy([], [lunch])
    const chapel: PlaceHit = { ...museum, id: 'chapel', name: 'Old chapel', category: 'temple', longitude: 73.903 }
    const sights = [museum, workshop, chapel]
    const initial = await discoverSmartDay(query, new AbortController().signal, async () => sights, { assess: () => [] })
    expect(smartDayPlan(input(initial)).picks).toHaveLength(3)
    const plan = smartDayPlan(input(await search(sights)))
    expect(requests).toEqual([expect.stringMatching(/restaurant|cafe|food/i)])
    expect(plan.picks).toHaveLength(3)
    expect(plan.picks.some(p => p.row.slotKey === 'lunch')).toBe(true)
  })

  it('only searches for lunch when the local restaurant is closed, even if Google repeats the closed venue', async () => {
    const { input, search } = drive()
    const { requests, fetchMock } = proxy([], [closed, lunch])
    const result = await search([museum, workshop, closed, { ...closed, id: 'duplicate' }])
    expect(requests).toEqual([expect.stringMatching(/restaurant|cafe|food/i)])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.hits.filter(hit => hit.name === closed.name)).toHaveLength(1)
    const plan = smartDayPlan(input(result))
    expect(plan.picks.map(p => p.stop.title).sort()).toEqual([museum.name, workshop.name, lunch.name].sort())
    expect(plan.fit?.unverifiedHours).toHaveLength(1)
  })

  it('honours a known closure when Map supplies the same restaurant without hours first', async () => {
    const { input, query, trip } = drive()
    const { requests } = proxy([], [lunch])
    const unknown: PlaceHit = {
      ...closed, id: 'google-breakfast', source: 'google', placeId: 'breakfast',
      openTime: undefined, closeTime: undefined,
    }
    const { snapshot } = await discoverSmartDay(query, new AbortController().signal, async () => [museum], { assess: () => [] })
    if (!snapshot?.pois.length) throw new Error('Expected one projected stop')
    const mapSnapshot: SmartDayMapSnapshot = {
      ...snapshot, providerMode: 'google', identityGeneration: 1, tripRevision: trip.updatedAt, inputsHash: 'live-map',
      pois: [{ ...snapshot.pois[0], hit: unknown }], altPool: [unknown],
    }
    const assess = vi.fn((result: SmartDayResult) => smartDayGaps(input(result)))
    const result = await discoverSmartDay(query, new AbortController().signal, async () => [museum, workshop, closed], {
      mapSnapshot, assess,
    })
    expect(assess.mock.calls[0][0].hits).toMatchObject([{ name: closed.name, source: 'google' }])
    expect(requests).toEqual([expect.stringMatching(/restaurant|cafe|food/i)])
    expect(result.hits.find(hit => hit.name === closed.name)).toMatchObject({ source: 'osm', closeTime: '09:00' })
    const titles = smartDayPlan(input(result)).picks.map(p => p.stop.title)
    expect(titles).not.toContain(closed.name)
    expect(titles).toContain(lunch.name)
  })

  it('keeps usable free sights if the paid meal search reaches quota', async () => {
    const { input, search } = drive()
    const { fetchMock } = proxy([], [], 429)
    const plan = smartDayPlan(input(await search([museum, workshop])))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(plan.picks.map(p => p.stop.title).sort()).toEqual([museum.name, workshop.name].sort())
  })

  it('finds two places when the free service fails, without a second paid scan', async () => {
    const { query, input } = drive()
    const { fetchMock } = proxy([museum], [lunch])
    const result = await discoverSmartDay(query, new AbortController().signal, async () => {
      throw new Error('OSM unavailable')
    }, { assess: result => smartDayGaps(input(result)) })
    expect(result.status).toBe('ready')
    expect(smartDayPlan(input(result)).picks).toHaveLength(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not multiply an empty loop search by the number of anchors', async () => {
    const { trip } = drive()
    const end = trip.days[0].stops[0]
    end.lng = 73.829
    const geometry: [number, number][] = [[73.8278, 15.4989], [74.5, 15.5], [74.5, 15.75], [end.lng, end.lat]]
    const legCorrections = {
      [legKey(trip.startLocationCoords!, end)]: { distanceKm: 180, durationMinutes: 210, geometry },
    }
    const query = prepareSmartDay({ trip, dayIndex: 0, legCorrections, identityGeneration: 1 })
    // The measured line stays local. Only the trip's own points leave the app.
    expect(query?.opts.routeCoords).toEqual([geometry[0], geometry[3]])
    const { fetchMock } = proxy()
    const result = await discoverSmartDay(query, new AbortController().signal, async () => [])
    expect(result.status).toBe('empty')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('spends nothing on a failed road with six distinct stops', async () => {
    const { trip } = drive()
    const day = trip.days[0]
    day.stops = Array.from({ length: 5 }, (_, i) => ({
      ...day.stops[0], id: 'id-' + i, orderInDay: i + 1, lng: 73.85 + i * 0.02,
    }))
    const query = prepareSmartDay({ trip, dayIndex: 0, identityGeneration: 1 })
    expect(query?.routePolyline).toBeNull()
    expect(query?.anchors).toHaveLength(6)
    const { fetchMock } = proxy()
    const result = await discoverSmartDay(query, new AbortController().signal, async () => [museum])
    expect(result.hits).toContainEqual(museum)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

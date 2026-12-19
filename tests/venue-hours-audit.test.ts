import { afterEach, describe, expect, it, vi } from 'vitest'
import { seedData } from '../src/data/seed'
import type { Trip } from '../src/data/types'
import { collectWarnings } from '../src/lib/engine'
import { savedVisitHours, suggestedHours } from '../src/lib/hours'
import { computeImpact } from '../src/lib/impact'
import { nearbyOsmHits, searchNearbyPoisMultiFree } from '../src/lib/providers/free'
import type { PlaceHit } from '../src/lib/providers/hits'
import { openingVerdict } from '../src/lib/providers/hours'
import { smartDayFree } from '../src/lib/providers/smartDayFree'
import { smartDayFit } from '../src/lib/smartDayFit'
import { planWriterDay, writerContextFor } from '../src/pages/trip/map/mapWriterActions'
import { pickStopFor } from '../src/pages/trip/map/pickPreview'

const origin = { lat: 15.5, lng: 73.82 }
const monday = '2026-12-14'
const tuesday = '2026-12-15'

function museum(id: number, name: string, tags: Record<string, string>) {
  return { type: 'node' as const, id, lat: origin.lat, lon: origin.lng + id / 100,
    tags: { tourism: 'museum', name, ...tags } }
}

const maritime = museum(1, 'Maritime Museum', {
  opening_hours: 'Mo 09:00-12:00,14:00-18:00; Tu off; We 14:00-17:00; Sa 22:00-02:00',
})

afterEach(() => vi.unstubAllGlobals())

describe('free suggestions share access and closure checks', () => {
  it('keeps the same weekly facts and unknown hours in both searches, including fallback results', async () => {
    const elements = [
      maritime, museum(2, 'Craft Gallery', { opening_hours: 'Mo-Fr 10:00-16:00; PH off' }),
      museum(3, 'Private Museum', { access: 'private', opening_hours: '24/7' }),
      museum(4, 'Restricted Museum', { access: 'no' }), museum(5, 'Closed Museum', { opening_hours: 'closed' }),
      museum(6, 'Empty Gallery', { opening_hours: 'Mo-Su off' }), museum(7, 'Staff Gallery', { foot: 'private' }),
    ]
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('interpreter')) return Response.json({ elements })
      if (url.includes('wikipedia.org')) return Response.json({ query: { pages: [
        { title: 'Private Museum', pageid: 3, coordinates: [{ lat: origin.lat, lon: elements[2].lon }] },
        { title: 'Public Museum', pageid: 8, coordinates: [{ lat: origin.lat, lon: elements[2].lon }] },
      ] } })
      throw new Error('Unexpected provider')
    }))
    for (const search of [searchNearbyPoisMultiFree, smartDayFree]) {
      const hits = await search([origin], 10000, 16, {})
      expect(hits.map(hit => hit.name).sort()).toEqual(['Craft Gallery', 'Maritime Museum', 'Public Museum'])
      const hours = hits.find(hit => hit.name === maritime.tags.name)?.hours
      expect(openingVerdict(hours, monday, 600, 60).state).toBe('open')
      expect(openingVerdict(hours, monday, 690, 60).state).toBe('closed')
      expect(openingVerdict(hours, tuesday, 600, 60).state).toBe('closed')
      expect(hits.find(hit => hit.name === 'Craft Gallery')?.hours).toBeUndefined()
    }
  })

  it('keeps a place with no hours and does not let a nearer private branch displace it', () => {
    const hits = nearbyOsmHits([museum(1, 'Gallery', { access: 'Private' }), museum(2, 'Gallery', {})], [origin])
    expect(hits.map(hit => hit.id)).toEqual(['osm_node_2'])
    expect(hits[0].hours).toBeUndefined()
  })

  it('stops an overnight visit at midnight before a stated day off in the map preview', () => {
    const [hit] = nearbyOsmHits([museum(1, 'Gallery', { opening_hours: 'Sa 22:00-02:00; Su off' })], [origin])
    const stop = pickStopFor(hit, 'preview')
    expect(savedVisitHours(stop, monday, 5, 1410, 30)?.state).toBe('open')
    expect(savedVisitHours(stop, monday, 5, 1410, 31)?.state).toBe('closed')
    expect(savedVisitHours(stop, monday, 6, 30, 30)?.state).toBe('closed')
  })

  it('retains an explicit day off even if the source omits all other times', () => {
    const [partial, daily] = nearbyOsmHits([
      museum(1, 'Gallery', { opening_hours: 'Mo off' }),
      museum(2, 'Fort', { opening_hours: '09:00-17:00; Mo closed' }),
    ], [origin])
    expect(openingVerdict(partial.hours, monday, 600, 60).state).toBe('closed')
    expect(openingVerdict(partial.hours, tuesday, 600, 60).state).toBe('unknown')
    expect(openingVerdict(daily.hours, monday, 600, 60).state).toBe('closed')
    expect(openingVerdict(daily.hours, tuesday, 600, 60).state).toBe('open')
  })
})

function savedTrip(overrides: Partial<PlaceHit> = {}): Trip {
  const trip: Trip = {
    ...seedData.trips[0], startDate: monday, endDate: monday, startLocationCoords: origin,
    destinations: [], destinationCoords: [], roundTrip: false, transportMode: 'car',
    fixedCommitments: [], flights: [], expenses: [], days: [{ id: 'day', index: 0, startTime: '10:00', stops: [] }],
  }
  const hit = { ...nearbyOsmHits([maritime], [origin])[0], ...overrides }
  const { result } = planWriterDay({
    trip, context: writerContextFor(trip, 0)!, dayId: 'day', dayIndex: 0, operationId: 'add',
    entries: [{ itemId: 'pick', stopId: 'venue', slotKey: null, hit }],
    road: { routeKey: 'road' }, routeKmOf: () => 1, poiVisitMinutes: () => 30,
  })
  if (!result?.planned.length) throw new Error('The writer did not place the museum')
  return JSON.parse(JSON.stringify(result.proposedTrip)) as Trip
}

const warnings = (trip: Trip) => collectWarnings(trip).filter(w => w.code === 'hours' && w.stopId === 'venue')

describe('hours after the traveller accepts a suggestion', () => {
  it('checks a saved schedule even without legacy clocks when dates or weekdays change', () => {
    const trip = savedTrip()
    const stop = trip.days[0].stops[0]
    expect(stop.placeSource).toBe('osm')
    expect(stop.hours?.pattern).toHaveLength(4)
    expect(warnings(trip)).toEqual([])
    const moved = { ...trip, startDate: tuesday, endDate: tuesday }
    expect(warnings(moved)).toHaveLength(1)
    expect(computeImpact(trip, moved, 'edit', 0).openingHoursIssues).toHaveLength(1)
    expect(savedVisitHours(stop, monday, 1, 600)?.state).toBe('closed')
    expect(savedVisitHours(stop, monday, 2, 900)?.state).toBe('open')
    expect(savedVisitHours(stop, '', 0, 600)?.state).toBe('unknown')
  })

  it('uses the previous evening only during the overnight interval and checks the full visit', () => {
    const stop = savedTrip().days[0].stops[0]
    expect(savedVisitHours(stop, monday, 5, 1440 + 30, 90)?.state).toBe('open')
    expect(savedVisitHours(stop, monday, 6, 30, 91)?.state).toBe('closed')
    expect(savedVisitHours(stop, monday, 0, 30, 30)?.state).toBe('closed')
  })

  it('respects a changed or cleared clock, and otherwise ignores a stale shift', () => {
    const trip = savedTrip({ openTime: '14:00', closeTime: '18:00' })
    const stop = trip.days[0].stops[0]
    expect(warnings(trip)).toEqual([])
    stop.openTime = '15:00'
    expect(savedVisitHours(stop, monday, 0, 600)).toBeUndefined()
    expect(warnings(trip)).toHaveLength(1)
    stop.openTime = ''
    expect(savedVisitHours(stop, monday, 0, 600)).toBeUndefined()
    expect(savedVisitHours({ visitMinutes: 30 }, monday, 0, 600)).toBeUndefined()
  })

  it('keeps observed closures on their own date and falls back to the pattern outside it', () => {
    const trip = savedTrip({ source: 'google', hours: { basis: 'both',
      pattern: [{ startDay: 1, startMin: 540, endMin: 720 }],
      observed: { dates: [monday], intervals: [] },
    } })
    const stop = trip.days[0].stops[0]
    expect(savedVisitHours(stop, '2026-12-13', 0, 1440 + 600)?.state).toBe('closed')
    expect(savedVisitHours(stop, monday, 7, 600)?.state).toBe('open')
  })

  it('rejects an insertion that moves an accepted visit into a break between shifts', () => {
    const trip = savedTrip({ openTime: '09:00', closeTime: '18:00' })
    const proposedTrip = structuredClone(trip)
    const stop = proposedTrip.days[0].stops[0]
    const extra = { ...stop, id: 'extra', title: 'Beach', visitMinutes: 120, ...origin,
      ...suggestedHours({}), hours: undefined, hoursClocks: undefined }
    proposedTrip.days[0].stops.unshift(extra)
    expect(smartDayFit({ trip, proposedTrip, dayIndex: 0, picks: [{ stopId: 'extra', detourMin: 0 }] }))
      .toEqual({ ok: false, reason: 'hours' })
  })
})

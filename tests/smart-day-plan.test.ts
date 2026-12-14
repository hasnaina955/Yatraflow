import { describe, expect, it, vi } from 'vitest'
import type { Trip } from '../src/data/types'
import { seedData } from '../src/data/seed'
import type { JourneyRow } from '../src/lib/journeyProjection'
import type { PlaceHit } from '../src/lib/providers/hits'
import { legKey, type LegEstimate } from '../src/lib/engine'
import { LUNCH_WINDOW } from '../src/lib/ridePlan'
import { evaluateSmartDay, smartDayPlan, type SmartDayInput } from '../src/lib/smartDayPlan'
import { createSmartDayProjection } from '../src/pages/trip/timeline/smartDayWriter'

// Measured route with markers 0 to 12. Every marker takes ten minutes to
// reach from the previous one. The shared writer decides the actual order.
const point = (marker: number) => ({ lat: 10 + marker / 20, lng: 76 })
const corrections: Record<string, LegEstimate> = {}
for (let i = 0; i < 12; i++) {
  for (let j = i + 1; j <= 12; j++) {
    corrections[legKey(point(i), point(j))] = { distanceKm: (j - i) * 6, durationMinutes: (j - i) * 10 }
  }
}

function row(name: string, marker: number, hit: Partial<PlaceHit> = {}): JourneyRow {
  const food = hit.category === 'food' || hit.category === 'cafe'
  const location = point(marker)
  return {
    key: name, tripId: 'trip', dayId: 'day', dayIndex: 0, stopId: null, lens: 'drive',
    hit: { id: name, name, category: 'nature', kind: 'poi', latitude: location.lat, longitude: location.lng, ...hit },
    purpose: food ? 'meal' : 'sight', origin: food ? 'engine' : 'drive',
    slotKey: food ? 'lunch' : null, slotRef: food ? { tripId: 'trip', dayId: 'day', key: 'lunch' } : null,
    windowMin: food ? LUNCH_WINDOW : null, inWindow: null,
    placeKeys: [], source: hit.source ?? null, freshness: 'live', vote: null,
    actions: { add: true, preview: true, vote: false, shortlist: true, navigate: true },
    arriveMin: null, arriveLabel: null, arriveSource: 'none', detourMin: 2, detourKm: null,
    budgetSharePct: null, visitMin: null, bufferMin: null, netAddedMin: null, reason: null,
  }
}

function context(rows: JourneyRow[], override: Partial<Trip> = {}): SmartDayInput {
  const trip: Trip = {
    ...seedData.trips[0], id: 'trip', startDate: '2026-12-14', endDate: '2026-12-14',
    startLocationCoords: point(0), destinations: [], destinationCoords: [], transportMode: 'car',
    days: [{ id: 'day', index: 0, startTime: '10:00', stops: [{
      ...point(12), id: 'end', title: 'Destination', locationName: 'Destination',
      status: 'confirmed', priority: 'must-do', category: 'sightseeing', orderInDay: 1,
      visitMinutes: 20, entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
    }] }],
    budgetPerPersonInr: 50000, travellers: 2, travelStyle: 'balanced', roundTrip: false,
    fixedCommitments: [], flights: [], expenses: [], ...override,
  }
  const project = createSmartDayProjection({
    trip, road: { routeKmOf: lat => Math.round((lat - 10) * 120), road: { routeKey: 'road' } },
    poiVisitMinutes: () => 30,
  })
  return {
    trip, legCorrections: corrections,
    projection: {
      dayId: 'day', dayIndex: 0, tripId: 'trip', contextKey: 'ctx', budgetMin: 45,
      rows, unassigned: [], byKey: new Map(rows.map(r => [r.key, r])),
    },
    preview: choices => project(choices, 0),
  }
}

// A measured two-hour route. Each detour contributes half its minutes
// on the way to a stop and the rest on the return to the main road.
function measuredRoute(rows: JourneyRow[]): SmartDayInput {
  const input = context(rows)
  const day = input.trip.days[0]
  day.startTime = '09:00'
  day.stops[0].visitMinutes = 15
  const project = createSmartDayProjection({
    trip: input.trip, road: { routeKmOf: lat => Math.round((lat - 10) * 100), road: { routeKey: 'road' } },
  })
  const points = [
    { ...point(0), spur: 0 }, ...rows.map(r => ({ lat: r.hit.latitude, lng: r.hit.longitude, spur: r.detourMin ?? 0 })),
    { ...point(12), spur: 0 },
  ]
  const legs: Record<string, LegEstimate> = {}
  for (const from of points) {
    for (const to of points) {
      if (from === to) continue
      const durationMinutes = Math.round(Math.abs(from.lat - to.lat) * 200) + (from.spur + to.spur) / 2
      legs[legKey(from, to)] = { durationMinutes, distanceKm: durationMinutes / 2 }
    }
  }
  return { ...input, legCorrections: legs, preview: choices => project(choices, 0) }
}

describe('Smart day selection over the production stop writer and schedule', () => {
  it('lets a morning visit bring lunch inside its window and rechecks on removal', () => {
    const lunch = row('Lunch', 5, { category: 'food' })
    const morning = row('Waterfall', 2)
    const input = context([lunch, morning])
    const initial = structuredClone(input.trip)
    const result = smartDayPlan(input)
    expect(result.fit).toMatchObject({ addedMinutes: 90, addedDriveMinutes: 0, detourMinutes: 4 })
    expect(result.preview?.proposedTrip.days[0].stops.map(s => s.title)).toEqual(['Waterfall', 'Lunch', 'Destination'])
    expect(result.picks.map(p => p.stop.id)).toEqual(result.preview?.stopIds)
    expect(result.picks.find(p => p.row === lunch)).toMatchObject({ arrivalMin: 695, reason: 'Fits the lunch window' })
    expect(evaluateSmartDay(input, [lunch]).reason).toBe('window')
    expect(evaluateSmartDay(input, [morning]).fit?.addedMinutes).toBe(45)
    expect(input.trip).toEqual(initial)
  })

  it('substitutes a feasible candidate when a top-rated meal would overrun closing', () => {
    const closed = row('Closing early', 10, {
      category: 'food', rating: 4.9, ratingCount: 450, openTime: '08:00', closeTime: '12:05',
    })
    const backup = row('Lunch room', 11, { category: 'food', source: 'osm' })
    const input = context([closed, backup])
    expect(evaluateSmartDay(input, [closed]).reason).toBe('hours')
    expect(smartDayPlan(input).picks.map(p => p.row)).toEqual([backup])
    expect(evaluateSmartDay(input, [closed, backup]).reason).toBe('no-options')
  })

  it('can recover a lower-ranked sight when all eight first choices are closed', () => {
    const closed = Array.from({ length: 11 }, (_, i) => row('Closed ' + i, i + 1, {
      rating: 4.9, ratingCount: 900, openTime: '06:00', closeTime: '09:00',
    }))
    const backup = row('Nature trail', 3)
    const input = context([...closed, backup])
    const preview = vi.fn(input.preview)
    expect(smartDayPlan({ ...input, preview }).picks.map(p => p.row)).toEqual([backup])
    expect(preview).toHaveBeenCalledTimes(12)
  })

  it('values broad review evidence and leaves unrated places eligible', () => {
    const thin = row('Very few ratings', 2, { source: 'google', rating: 5, ratingCount: 2 })
    const popular = row('Many ratings', 6, { source: 'google', rating: 4.6, ratingCount: 184 })
    const unknown = row('Unrated', 4, { source: 'osm' })
    const best = smartDayPlan(context([thin, popular, unknown]))
    expect(best.picks.map(p => p.row.key)).toEqual([popular.key])
    expect(best.picks[0].reason).toContain('4.6 from 184 reviews')
    expect(smartDayPlan(context([thin])).picks[0].reason).not.toContain('reviews')
    expect(smartDayPlan(context([unknown])).fit?.unverifiedHours).toHaveLength(1)
  })

  it('leaves a weak venue out without punishing a tiny sample or malformed ratings', () => {
    const poor = row('Avoid', 2, { rating: 2.5, ratingCount: 150 })
    const thin = row('Two reviews', 3, { rating: 2, ratingCount: 2 })
    const malformed = row('Malformed', 5, { rating: 5, ratingCount: 100.5 })
    expect(smartDayPlan(context([poor])).reason).toBe('no-options')
    expect(smartDayPlan(context([thin])).picks.map(p => p.row)).toEqual([thin])
    expect(smartDayPlan(context([malformed])).picks[0].reason).not.toContain('reviews')
  })

  it('chooses a distinct activity and respects the stated travel style', () => {
    const views = row('Countryside', 1)
    const park = row('Hills', 3)
    const prayer = row('Shrine', 4, { category: 'temple' })
    const history = row('History', 5, { category: 'museum' })
    const input = context([views, park, prayer, history], { travelStyle: 'relaxed' })
    expect(smartDayPlan(input).picks.map(p => p.row.key)).toEqual([views.key, prayer.key])
    const spiritual = context([history, prayer], { travelStyle: 'spiritual' })
    // Only one fits the remaining detour allowance.
    expect(smartDayPlan({ ...spiritual, plannedDetourMin: 43 }).picks.map(p => p.row.key)).toEqual([prayer.key])
  })

  it('leaves time free when a long diversion would consume the last margin', () => {
    const distant = { ...row('Distant walk', 4), detourMin: 44 }
    const input = context([distant])
    input.trip.days[0].startTime = '15:56'
    expect(evaluateSmartDay(input, [distant]).fit).toMatchObject({ reservedMinutes: 44, slackMinutes: 0 })
    expect(smartDayPlan(input).reason).toBe('poor-fit')
    input.trip.days[0].startTime = '16:40'
    expect(smartDayPlan(input).reason).toBe('day-end')
  })

  it('spends only the selected detours and never treats unknown travel as zero', () => {
    const near = row('Quick stop', 2)
    const far = { ...row('Detour', 5, { rating: 4.9, ratingCount: 100 }), detourMin: 40 }
    const unknown = { ...row('Unknown', 6), detourMin: null }
    const result = smartDayPlan(context([far, near, unknown]))
    expect(result.picks.map(p => p.row)).toEqual([near])
    expect(result.fit?.detourMinutes).toBe(2)
    expect(smartDayPlan(context([unknown])).reason).toBe('unknown-detour')
    expect(smartDayPlan({ ...context([near]), plannedDetourMin: 44 }).reason).toBe('detour-budget')
  })

  it('reserves bounded trials for the affordable venues, even when they rank last', () => {
    const first = Array.from({ length: 12 }, (_, i) => ({
      ...row('Popular ' + i, 1 + i % 8, { rating: 4.9, ratingCount: 550 }),
      detourMin: i % 2 ? 3 : Number.NaN,
    }))
    const affordable = row('On the way', 11)
    const input = context([...first, affordable])
    const preview = vi.fn(input.preview)
    expect(smartDayPlan({ ...input, preview, plannedDetourMin: 43 }).picks.map(p => p.row)).toEqual([affordable])
    expect(preview).toHaveBeenCalledTimes(1)
    expect(smartDayPlan({ ...input, plannedDetourMin: null }).reason).toBe('unknown-detour')
  })

  it('can trade a top-rated single sight for a better pair at the exact budget boundary', () => {
    const gallery = { ...row('Gallery', 2, { category: 'museum', rating: 4.9, ratingCount: 300 }), detourMin: 8 }
    const temple = { ...row('Temple', 5, { category: 'temple' }), detourMin: 6 }
    const beach = { ...row('Beach', 7, { category: 'beach' }), detourMin: 6 }
    const input = { ...context([gallery, temple, beach]), plannedDetourMin: 33 }
    const best = smartDayPlan(input)
    expect(best.picks.map(p => p.row)).toEqual([temple, beach])
    expect(best.fit?.detourMinutes).toBe(12)
    expect(smartDayPlan({ ...input, plannedDetourMin: 34 }).picks.map(p => p.row)).toEqual([gallery])
  })

  it('finds a pair when neither of the two best singles can afford a second stop', () => {
    const reviews = { rating: 4.8, ratingCount: 200 }
    const input = measuredRoute([
      { ...row('Fort', 2.2, { category: 'sightseeing', ...reviews }), detourMin: 12 },
      { ...row('Temple', 4.8, { category: 'temple', ...reviews }), detourMin: 12 },
      { ...row('Trail', 6.5), detourMin: 6 },
      { ...row('Gallery', 8.4, { category: 'museum' }), detourMin: 6 },
    ])
    const plan = smartDayPlan({ ...input, plannedDetourMin: 30 })
    expect(plan.preview?.proposedTrip.days[0].stops.map(s => s.title)).toEqual(['Trail', 'Gallery', 'Destination'])
    expect(plan.fit).toMatchObject({ addedDriveMinutes: 12, detourMinutes: 12, reservedMinutes: 0 })
  })

  it('tries the early trail that makes lunch possible when every single scores zero or less', () => {
    const trail = { ...row('Early trail', 1.5), detourMin: 44 }
    const lunch = { ...row('Early lunch', 6.2, { category: 'food' }), detourMin: 0 }
    const input = measuredRoute([
      { ...row('Late beach', 9.5, { category: 'beach' }), detourMin: 42 },
      { ...row('Late temple', 8.8, { category: 'temple' }), detourMin: 42 },
      trail, lunch,
    ])
    expect(evaluateSmartDay(input, [lunch]).reason).toBe('window')
    const plan = smartDayPlan(input)
    expect(plan.preview?.proposedTrip.days[0].stops.map(s => s.title)).toEqual(['Early trail', 'Early lunch', 'Destination'])
    expect(plan.fit).toMatchObject({ addedDriveMinutes: 44, detourMinutes: 44 })
    expect(plan.picks.find(p => p.row === lunch)?.arrivalMin).toBe(751)
  })

  it('includes the final shift correction in the 27-preview ceiling', () => {
    const rows = Array.from({ length: 8 }, (_, i) => row('Gallery ' + i, i + 1, {
      hours: { basis: 'pattern', pattern: [{ startDay: 1, startMin: 540, endMin: 1140 }] },
    }))
    const input = context(rows)
    const preview = vi.fn(input.preview)
    const result = smartDayPlan({ ...input, preview })
    expect(result.picks[0].stop.openTime).toBe('09:00')
    expect(preview.mock.calls.length).toBeLessThanOrEqual(27)
  })

  it('rejects an excluded entity even under another name and preserves unrelated equal raw IDs', () => {
    const falls = row('Falls', 2, { source: 'google', placeId: 'A', id: 1 })
    const alias = row('Waterfall park', 4, { source: 'google', placeId: 'A' })
    const art = row('Gallery', 8, { source: 'osm', id: 1, category: 'museum' })
    const input = context([falls, alias, art])
    expect(evaluateSmartDay(input, [falls, alias]).reason).toBe('no-options')
    expect(smartDayPlan(input).picks).toHaveLength(2)
    expect(smartDayPlan({ ...input, excludeKeys: new Set([falls.key]) }).picks.map(p => p.row)).toEqual([art])
  })

  it('never borrows stale rows, filled places, wrong-purpose candidates or unresolved crew choices', () => {
    const base = row('Should be skipped', 2)
    const input = context([
      { ...base, dayId: 'other' }, { ...base, dayIndex: 1 }, { ...base, stopId: 'present' },
      { ...base, freshness: 'stale' }, { ...base, actions: { ...base.actions, add: false } },
      { ...base, vote: { decisionId: 'v', question: 'Go?', optionCount: 2, votesCast: 0, voters: 3, leadingLabel: null } },
      { ...base, key: 'Same place with a vote' },
      row('Town', 2, { kind: 'place' }), row('Unpinned', 2, { latitude: 0 }),
      row('Destination', 12), row('Hotel', 2, { category: 'hotel' }),
      { ...row('Transit', 2, { category: 'transport-hub' }), purpose: 'meal' },
    ])
    const preview = vi.fn(input.preview)
    expect(smartDayPlan({ ...input, preview }).reason).toBe('no-options')
    expect(preview).not.toHaveBeenCalled()
    const fresh = context([base])
    expect(evaluateSmartDay(fresh, [{ ...base }]).reason).toBe('no-options')
    expect(smartDayPlan({ ...fresh, preview: () => null }).reason).toBe('no-placement')
    expect(smartDayPlan({ ...fresh, projection: { ...fresh.projection, dayId: 'other' } }).reason).toBe('invalid-day')
  })

  it('bounds route simulations even for a large provider response, with deterministic results', () => {
    const rows = Array.from({ length: 120 }, (_, i) => row('Stop ' + i, 1 + i % 10))
    const input = context(rows)
    const preview = vi.fn(input.preview)
    const first = smartDayPlan({ ...input, preview })
    expect(preview.mock.calls.length).toBeLessThanOrEqual(27)
    expect(first.picks.length).toBeGreaterThan(0)
    expect(first).toEqual(smartDayPlan(input))
  })
})

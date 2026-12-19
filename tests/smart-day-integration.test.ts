// A Panaji to Old Goa drive. Only the road response, nearby search and
// persistence boundary are fixtures. Keep the real selection and writer.
import { describe, expect, it, vi } from 'vitest'
import type { Trip } from '../src/data/types'
import { addMinutesToClock, getAssumptions } from '../src/lib/engine'
import { computeImpact, type ImpactResult } from '../src/lib/impact'
import type { JourneyRow } from '../src/lib/journeyProjection'
import { placeIdentity } from '../src/lib/placeIdentity'
import { projectOntoPolyline, type PlaceHit } from '../src/lib/providers/hits'
import type { RoadLeg } from '../src/lib/routing'
import { evaluateSmartDay, smartDayPlan } from '../src/lib/smartDayPlan'
import { buildRoadChain, correctionsFromLegs } from '../src/lib/tripRoad'
import { buildJourneyDays } from '../src/pages/trip/journey/journeyDays'
import { discoverSmartDay, prepareSmartDay } from '../src/pages/trip/journey/smartDayDiscovery'
import { plannedDriveBudget } from '../src/pages/trip/map/LensRailExtras'
import { createWriterOperationGate } from '../src/pages/trip/map/writerOperationGate'
import { createSmartDayProjection, runTimelineSmartDay } from '../src/pages/trip/timeline/smartDayWriter'
import type { TimelineProjectedWriterConfig } from '../src/pages/trip/timeline/timelineProjectedWriter'
import { buildTimelineRoadBinding } from '../src/pages/trip/timeline/timelineRoadBinding'
import { createTimelineWriterController } from '../src/pages/trip/timeline/timelineWriterController'

function goa(startTime = '10:30'): Trip {
  return {
    id: 'goa', name: 'Old Goa', startLocation: 'Panaji', destinations: ['Old Goa'],
    startDate: '2026-12-14', endDate: '2026-12-14', travellers: 2, transportMode: 'car',
    startLocationCoords: { lat: 15.4989, lng: 73.8278 }, destinationCoords: [{ lat: 15.501, lng: 73.919 }],
    roundTrip: false, budgetPerPersonInr: 8500, travelStyle: 'balanced', fixedCommitments: [],
    days: [{ id: 'day-a', index: 0, title: 'Panaji to Old Goa', startTime, stops: [{
      id: 'hotel', title: 'Old Goa guesthouse', category: 'hotel', locationName: 'Old Goa',
      lat: 15.501, lng: 73.919, visitMinutes: 30, entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
      priority: 'must-do', status: 'confirmed', orderInDay: 1,
    }] }],
    expenses: [], members: [], coverEmoji: '', visibility: 'private',
    createdAt: 1, updatedAt: 1, writeVersion: 7,
  }
}

const museum: PlaceHit = {
  id: 'museum', name: 'Maritime gallery', kind: 'poi', category: 'museum',
  latitude: 15.498, longitude: 73.8515, source: 'osm', openTime: '10:00', closeTime: '17:00',
}
const lunch: PlaceHit = {
  id: 'lunch', name: 'Mandovi kitchen', kind: 'poi', category: 'food',
  latitude: 15.501, longitude: 73.889, source: 'google', placeId: 'kitchen',
  openTime: '11:30', closeTime: '15:00', rating: 4.4, ratingCount: 440,
}
const closed: PlaceHit = {
  ...lunch, id: 'closed', name: 'Early breakfast house', placeId: 'early', longitude: 73.877,
  rating: 4.9, ratingCount: 3100, openTime: '06:00', closeTime: '09:00',
}

async function suggest(trip: Trip, hits: PlaceHit[]) {
  const chain = buildRoadChain(trip)
  const legs: RoadLeg[] = [{
    source: 'google', distanceKm: 11, durationMinutes: 26,
    geometry: [[73.8278, 15.4989], [73.8515, 15.498], [73.889, 15.501], [73.919, 15.501]],
  }]
  const binding = buildTimelineRoadBinding({ trip, road: { chain, legs, status: 'ok' }, hasLine: true })
  if (!binding) throw new Error('The fixture must match the trip road')
  const polyline = legs[0].geometry.map(([lng, lat]) => ({ lat, lng }))
  const routeKmOf = (latitude: number, longitude: number) => projectOntoPolyline({ latitude, longitude }, polyline)?.km ?? null
  const road = { routeKmOf, binding, road: { routeKey: binding.routeKey }, currentRoad: () => binding }
  const legCorrections = correctionsFromLegs(chain, legs)
  const query = prepareSmartDay({ trip, dayIndex: 0, legCorrections, identityGeneration: 1 })
  const result = await discoverSmartDay(query, new AbortController().signal, async () => hits)
  const day = buildJourneyDays({
    trip, snapshot: result.snapshot, presence: placeIdentity(trip), editable: true,
    dnaVector: null, manualPicksByDay: new Map(), legCorrections,
    netAddedRoad: { routeKmOf, routeKey: binding.routeKey },
  }).byDay.get(0)
  if (!day) throw new Error('No day projection')
  const budget = plannedDriveBudget(day.dayStops, day.projection.rows, day.budgetMin, true)
  const project = createSmartDayProjection({ trip, road })
  const input = {
    trip, projection: day.projection, legCorrections,
    plannedDetourMin: budget.kind === 'empty' ? 0 : budget.usedMin,
    preview: (rows: readonly JourneyRow[]) => project(rows, 0),
  }
  const plan = smartDayPlan(input)
  return { plan, input, road, hits: result.hits }
}

describe('Timeline discovery through the impact preview', () => {
  it('fits lunch after the museum and stages the same clock and group cost', async () => {
    const trip = goa()
    const original = structuredClone(trip)
    const { plan, input, road, hits } = await suggest(trip, [closed, museum, { ...museum, id: 'duplicate' }, lunch])
    expect(hits.filter(hit => hit.name === museum.name)).toHaveLength(1)
    const proposed = plan.preview
    if (!proposed || !plan.fit) throw new Error(`No plan: ${plan.reason}`)
    expect(proposed.proposedTrip.days[0].stops.map(s => s.title)).toEqual([museum.name, lunch.name, 'Old Goa guesthouse'])
    const preview = vi.fn<(impact: ImpactResult) => void>()
    const config: TimelineProjectedWriterConfig = {
      trip, road, gate: createWriterOperationGate(), currentTrip: () => trip, resolvePick: async hit => hit,
      onAcknowledged: vi.fn(),
      applyChange: mutate => {
        const draft = structuredClone(trip)
        mutate(draft)
        preview(computeImpact(trip, draft, 'add', 0, input.legCorrections))
      },
    }
    const controller = createTimelineWriterController()
    const staged = await runTimelineSmartDay({ config, controller, dayIndex: 0, rows: plan.picks.map(p => p.row), preview: proposed })
    expect(staged, controller.getSnapshot().error ?? '').toBe(true)
    expect(preview).toHaveBeenCalledTimes(1)
    const impact = preview.mock.calls[0][0]
    expect(impact.openingHoursIssues).toEqual([])
    expect(impact.beforeTotals.distanceKm).toBe(11)
    expect(impact.beforeTotals.timeMin).toBe(26 + 30 + getAssumptions(trip).bufferMinutesPerStop)
    expect(Math.round(impact.timeDeltaMin)).toBe(plan.fit.addedMinutes)
    expect(impact.costDeltaInr).toBeCloseTo(plan.fit.addedCostInr)
    expect(impact.afterTotals.costInr).toBeCloseTo(plan.fit.totalCostInr)
    for (const pick of plan.picks) {
      expect(impact.arrivalChanges).toContainEqual(expect.objectContaining({
        stopTitle: pick.stop.title, to: addMinutesToClock(0, pick.arrivalMin),
      }))
    }
    const dwell = plan.picks.reduce((total, p) => total + p.stop.visitMinutes + getAssumptions(trip).bufferMinutesPerStop, 0)
    expect(plan.fit.addedMinutes).toBe(dwell + plan.fit.addedDriveMinutes)
    expect(trip).toEqual(original)
    expect(config.onAcknowledged).not.toHaveBeenCalled()
  })

  it('writes the lunch shift when the first provider interval only covers breakfast', async () => {
    const trip = goa()
    const split: PlaceHit = { ...lunch, openTime: '06:00', closeTime: '09:00',
      hours: { basis: 'pattern', pattern: [
        { startDay: 1, startMin: 360, endMin: 540 },
        { startDay: 1, startMin: 690, endMin: 900 },
      ] },
    }
    const { plan, input, road } = await suggest(trip, [museum, split])
    if (!plan.preview) throw new Error('Missing split shift plan')
    const rows = plan.picks.map(p => p.row)
    expect(rows).toHaveLength(2)
    const draft = structuredClone(trip)
    const config: TimelineProjectedWriterConfig = {
      trip, road, gate: createWriterOperationGate(), currentTrip: () => trip,
      resolvePick: async hit => hit, onAcknowledged: vi.fn(), applyChange: mutate => mutate(draft),
    }
    const controller = createTimelineWriterController()
    expect(await runTimelineSmartDay({ config, controller, dayIndex: 0, rows, preview: plan.preview })).toBe(true)
    expect(draft.days[0].stops[1]).toMatchObject({ title: lunch.name, openTime: '11:30', closeTime: '15:00' })
    expect(computeImpact(trip, draft, 'add', 0, input.legCorrections).openingHoursIssues).toEqual([])
    expect(split.closeTime).toBe('09:00')
    expect(evaluateSmartDay(input, plan.picks.map(p => p.sourceRow ?? p.row)).fit).toEqual(plan.fit)
  })

  it('rechecks lunch on its own when the traveller deselects the gallery', async () => {
    const { plan, input } = await suggest(goa(), [lunch, museum])
    const meal = plan.picks.find(p => p.row.hit.id === lunch.id)
    if (!meal) throw new Error('Lunch must fit the combined plan')
    expect(meal.arrivalMin).toBeGreaterThanOrEqual(12 * 60)
    const solo = evaluateSmartDay(input, [meal.row])
    expect(solo.reason).toBe('window')
    expect(solo.preview).toBeNull()
  })

  it('protects a noon pick-up at the guesthouse even when the gallery is open', async () => {
    const trip = goa()
    trip.fixedCommitments.push({
      id: 'pickup', title: 'Ferry pick-up', type: 'event', dayIndex: 0, stopId: 'hotel', time: '12:00',
    })
    const { plan } = await suggest(trip, [museum])
    expect(plan.reason).toBe('commitment')
    expect(plan.preview).toBeNull()
  })

  it('does not claim that a restaurant open until 1 am has already closed for lunch', async () => {
    const trip = goa()
    const { plan, input } = await suggest(trip, [museum, { ...lunch, closeTime: '01:00' }])
    if (!plan.preview) throw new Error('No proposed plan')
    expect(plan.picks.map(p => p.row.hit.id)).toContain('lunch')
    const impact = computeImpact(trip, plan.preview.proposedTrip, 'add', 0, input.legCorrections)
    expect(impact.openingHoursIssues).toEqual([])
    expect(impact.newWarnings.filter(w => w.code === 'hours')).toEqual([])
  })

  it('leaves the day alone if even one extra visit would run past day end', async () => {
    const { plan } = await suggest(goa('18:00'), [{ ...museum, closeTime: '23:30' }])
    expect(plan.picks).toEqual([])
    expect(plan.preview).toBeNull()
    expect(plan.reason).toBe('day-end')
  })
})

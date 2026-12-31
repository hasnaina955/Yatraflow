import { describe, expect, it } from 'vitest'
import { seedData } from '../src/data/seed'
import { buildJourney, getAssumptions, hmToMinutes, legKey, type LegEstimate } from '../src/lib/engine'
import { haltDraftError } from '../src/lib/ridePlan'
import { breakPointAtKm, slackBreakKm, stopsWithBreaks } from '../src/pages/trip/timeline/breakStops'

describe('Timeline break preview', () => {
  const trip = seedData.trips[0]
  const day = trip.days[0]
  const original = buildJourney(trip, day)
  const start = { lat: 20, lng: 75 }
  const first = { ...day.stops[0], lat: 20, lng: 75.5, id: 'B', orderInDay: 1, auto: false,
    status: 'confirmed' as const, category: 'sightseeing' as const, drive: undefined }
  const last = { ...first, lng: 76, id: 'C', orderInDay: 2 }
  const hotel = { ...first, id: 'B_again', orderInDay: 3, category: 'hotel' as const }
  function carTrip(stops: typeof day.stops) {
    const ride = { ...day, index: 0, stops }
    const plan = { ...trip, days: [ride], transportMode: 'car' as const, startLocationCoords: start, roundTrip: false }
    return { plan, ride, journey: buildJourney(plan, ride) }
  }

  it('keeps the hotel after C when an 80 km break splits the outward ride', () => {
    const { plan, ride, journey } = carTrip([first, last, hotel])
    const halt = meal(80, journey)
    const preview = stopsWithBreaks(plan, ride, [halt])
    const saved = stopsWithBreaks(plan, ride, [halt], () => 'pending')
    expect(preview.map(s => s.id)).toEqual(['B', 'break-preview-0', 'C', 'B_again'])
    expect(saved.map(s => s.id)).toEqual(['B', 'pending', 'C', 'B_again'])
  })

  it('puts an accepted 115 km break inside the last leg of a 131 km day', () => {
    const { plan, ride, journey } = carTrip([first, last])
    expect(journey.distanceKm).toBeCloseTo(130.61, 2)
    expect(haltDraftError(115, 20, journey.distanceKm)).toBeNull()
    const halt = meal(115, journey)
    const saved = stopsWithBreaks(plan, ride, [halt], () => 'pending')
    expect(saved.map(s => s.id)).toEqual(['B', 'pending', 'C'])
    expect(halt.stop.lng).toBeCloseTo(75 + 115 / journey.distanceKm, 6)
  })

  it('keeps the rounded final kilometre before the destination and preserves rejected rows', () => {
    const rejected = { ...first, id: 'rejected', orderInDay: 2, status: 'rejected' as const }
    const { plan, ride, journey } = carTrip([first, rejected, { ...last, orderInDay: 3 }])
    expect(haltDraftError(131, 20, journey.distanceKm)).toBeNull()
    const stops = stopsWithBreaks(plan, ride, [meal(131, journey)])
    expect(stops.map(s => s.id)).toEqual(['B', 'rejected', 'break-preview-0', 'C'])
    expect(stops[2].lng).toBe(last.lng)
  })

  it('places a slack pick near C on the approach to C, even with a later return to B', () => {
    const { plan, ride, journey } = carTrip([first, last, hotel])
    const km = slackBreakKm(journey, { latitude: 20, longitude: 75.95 })
    expect(km).toBeCloseTo(124.08, 2)
    const stops = stopsWithBreaks(plan, ride, [{ km, stop: { ...first, lng: 75.95 } }], () => 'pick')
    expect(stops.map(s => s.id)).toEqual(['B', 'pick', 'C', 'B_again'])
  })

  it('interpolates within each recorded leg on the same scale as the planner', () => {
    const recorded = { ...first, drive: { km: 100, minutes: 120, straightKm: 52.24 } }
    const { plan, ride, journey } = carTrip([recorded, last])
    const halt = meal(80, journey)
    expect(halt.stop.lng).toBeCloseTo(75.4, 6)
    expect(slackBreakKm(journey, { latitude: 20, longitude: 75.4 })).toBeCloseTo(80, 6)
    expect(stopsWithBreaks(plan, ride, [halt]).map(s => s.id)).toEqual(['break-preview-0', 'B', 'C'])
  })

  function meal(km: number, journey = original) {
    const { lat, lng } = breakPointAtKm(journey, km)
    return { km, stop: { ...day.stops[0], auto: false, title: 'Meal break', lat, lng,
      category: 'food' as const, visitMinutes: 20, status: 'confirmed' as const } }
  }

  it('includes the time to drive both legs of the split instead of just the visit and buffer', () => {
    const before = structuredClone(day)
    const halts = [meal(35)]
    const draft = stopsWithBreaks(trip, day, halts)
    const staged = stopsWithBreaks(trip, day, halts, index => `pending_${index}`)
    const result = buildJourney(trip, { ...day, stops: draft })
    const impact = buildJourney(trip, { ...day, stops: staged })
    expect(result.arrivalTime).toBe(impact.arrivalTime)
    const added = hmToMinutes(result.arrivalTime) - hmToMinutes(original.arrivalTime)
    expect(added).toBeGreaterThan(20 + getAssumptions(trip).bufferMinutesPerStop)
    expect(day).toEqual(before)
  })

  it('keeps an 80 km break after B even when the live road to B bends for 130 km', () => {
    const { plan, ride, journey } = carTrip([first, last])
    const corrections: Record<string, LegEstimate> = {
      [legKey(start, first)]: { distanceKm: 130, durationMinutes: 160, geometry: [[75, 20], [75.25, 20.55], [75.5, 20]] },
      [legKey(first, last)]: { distanceKm: 52, durationMinutes: 60, geometry: [[75.5, 20], [76, 20]] },
    }
    const stops = stopsWithBreaks(plan, ride, [meal(80, journey)])
    const preview = buildJourney(plan, { ...ride, stops }, corrections)
    expect(preview.points[1].legIn?.distanceKm).toBe(130)
    expect(preview.points.slice(1).map(p => p.stop.id)).toEqual(['B', 'break-preview-0', 'C'])
  })

  it('keeps breaks in distance order with contiguous positions and distinct IDs', () => {
    const stops = stopsWithBreaks(trip, day, [meal(35), meal(10)])
    expect(stops.map(s => s.orderInDay)).toEqual(stops.map((_, i) => i + 1))
    expect(stops.filter(s => s.title === 'Meal break').map(s => s.id)).toEqual(['break-preview-1', 'break-preview-0'])
    expect(new Set(stops.map(s => s.id)).size).toBe(day.stops.length + 2)
  })
})

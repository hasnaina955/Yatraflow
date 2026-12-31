import { describe, expect, it } from 'vitest'
import { seedData } from '../src/data/seed'
import { buildJourney, getAssumptions, hmToMinutes, legKey, type LegEstimate } from '../src/lib/engine'
import { pointAtKm } from '../src/lib/geo'
import { stopsWithBreaks } from '../src/pages/trip/timeline/breakStops'

describe('Timeline break preview', () => {
  const trip = seedData.trips[0]
  const day = trip.days[0]
  const original = buildJourney(trip, day)
  function meal(km: number) {
    const { lat, lng } = pointAtKm(original.points, km)!
    return { km, stop: { ...day.stops[0], auto: false, title: 'Meal break', lat, lng,
      category: 'food' as const, visitMinutes: 20, status: 'confirmed' as const } }
  }

  it('includes the time to drive both legs of the split instead of just the visit and buffer', () => {
    const before = structuredClone(day)
    const halts = [meal(35)]
    const draft = stopsWithBreaks(trip, day, halts)
    const staged = stopsWithBreaks(trip, day, halts, undefined, index => `pending_${index}`)
    const result = buildJourney(trip, { ...day, stops: draft })
    const impact = buildJourney(trip, { ...day, stops: staged })
    expect(result.arrivalTime).toBe(impact.arrivalTime)
    const added = hmToMinutes(result.arrivalTime) - hmToMinutes(original.arrivalTime)
    expect(added).toBeGreaterThan(20 + getAssumptions(trip).bufferMinutesPerStop)
    expect(day).toEqual(before)
  })

  it('keeps an 80 km break after the 52 km pin even when the road to it bends for 130 km', () => {
    const a = { lat: 20, lng: 75 }
    const b = { ...day.stops[0], lat: 20, lng: 75.5, id: 'B', orderInDay: 1, auto: false }
    const c = { ...b, lng: 76, id: 'C', orderInDay: 2 }
    const ride = { ...day, stops: [b, c] }
    const plan = { ...trip, days: [ride], startLocationCoords: a, roundTrip: false }
    const corrections: Record<string, LegEstimate> = {
      [legKey(a, b)]: { distanceKm: 130, durationMinutes: 160, geometry: [[75, 20], [75.25, 20.55], [75.5, 20]] },
      [legKey(b, c)]: { distanceKm: 52, durationMinutes: 60, geometry: [[75.5, 20], [76, 20]] },
    }
    const halt = { km: 80, stop: { ...b, ...pointAtKm([a, b, c], 80)! } }
    expect(stopsWithBreaks(plan, ride, [halt], corrections).map(s => s.id)).toEqual(['B', 'break-preview-0', 'C'])
  })

  it('keeps breaks in distance order with contiguous positions and distinct IDs', () => {
    const stops = stopsWithBreaks(trip, day, [meal(35), meal(10)])
    expect(stops.map(s => s.orderInDay)).toEqual(stops.map((_, i) => i + 1))
    expect(stops.filter(s => s.title === 'Meal break').map(s => s.id)).toEqual(['break-preview-1', 'break-preview-0'])
    expect(new Set(stops.map(s => s.id)).size).toBe(day.stops.length + 2)
  })
})

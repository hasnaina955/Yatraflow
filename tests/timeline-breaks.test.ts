import { describe, expect, it } from 'vitest'
import { seedData } from '../src/data/seed'
import { buildJourney, getAssumptions, hmToMinutes } from '../src/lib/engine'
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

  it('keeps breaks in distance order with contiguous positions and distinct IDs', () => {
    const stops = stopsWithBreaks(trip, day, [meal(35), meal(10)])
    expect(stops.map(s => s.orderInDay)).toEqual(stops.map((_, i) => i + 1))
    expect(stops.filter(s => s.title === 'Meal break').map(s => s.id)).toEqual(['break-preview-1', 'break-preview-0'])
    expect(new Set(stops.map(s => s.id)).size).toBe(day.stops.length + 2)
  })
})

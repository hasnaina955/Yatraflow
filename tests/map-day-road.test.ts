import { describe, expect, it } from 'vitest'
import { seedData } from '../src/data/seed'
import { buildJourney, legKey } from '../src/lib/engine'
import { partialDaySegments, sharedDayRoad } from '../src/lib/map/routeGeometry'
import { correctionsFromLegs } from '../src/lib/tripRoad'

describe('a selected day on the workspace road', () => {
  const trip = seedData.trips.find(t => t.name.includes('Rajasthan'))!
  const ride = buildJourney(trip, trip.days[1]).points.slice(0, 3)
  const [a, b, c] = ride
  const first: [number, number][] = [[a.lng, a.lat], [75, 26], [b.lng, b.lat]]
  const second: [number, number][] = [[b.lng, b.lat], [c.lng, c.lat]]
  const corrections = correctionsFromLegs({ points: ride }, [
    { geometry: first, distanceKm: 280, durationMinutes: 300, source: 'ola' },
    { geometry: second, distanceKm: 1, durationMinutes: 4, source: 'ola' },
  ])
  it('splits a partial day and retains measured geometry in either direction', () => {
    const partial = correctionsFromLegs({ points: ride }, [
      { geometry: first, distanceKm: 280, durationMinutes: 300, source: 'ola' },
      { geometry: second, distanceKm: 1, durationMinutes: 4, source: 'estimate' },
    ])
    expect(partialDaySegments(ride, partial)).toEqual({ measured: [first], estimated: [second], estimatedLegCount: 1 })
    expect(partialDaySegments([...ride].reverse(), partial)?.measured).toEqual([[...first].reverse()])
  })

  const joined = [...first, second[1]]

  it('keeps the measured bend across a repeated pin without inventing a stationary road', () => {
    expect(sharedDayRoad([a, b, b, c], corrections, null, null)).toEqual(joined)
    expect(sharedDayRoad([b, b], corrections, null, null)).toBeNull()
  })

  it('uses the measured bend, including in reverse, with one copy of the junction', () => {
    expect(sharedDayRoad(ride, corrections, null, null)).toEqual(joined)
    expect(sharedDayRoad([...ride].reverse(), corrections, null, null)).toEqual([...joined].reverse())
  })

  it('never paints missing or estimated legs as measured even when the trip has a line', () => {
    const key = legKey(b, c)
    const estimated = { ...corrections, [key]: { ...corrections[key], estimated: true } }
    expect(sharedDayRoad(ride, estimated, joined, null)).toBeNull()
    expect(sharedDayRoad(ride, {}, joined, null)).toBeNull()
    expect(sharedDayRoad(ride, undefined, joined, {
      measured: [first], estimated: [second], estimatedLegCount: 1,
    })).toBeNull()
  })

  it('cuts a complete supplied road at the day endpoints and drops an unavailable road', () => {
    expect(sharedDayRoad(ride.slice(1), undefined, joined, null)).toEqual(second)
    expect(sharedDayRoad(ride, undefined, null, null)).toBeNull()
    expect(sharedDayRoad([a], corrections, joined, null)).toBeNull()
  })
})

// ============ Impact-preview tests ============
// Guards the delta math shown in the impact dialog. Regression: the time delta
// summed driving minutes only, so adding a 20-minute halt reported a ~0 time
// extension — the halt's own duration was invisible to the preview.
import { describe, it, expect } from 'vitest'
import { computeImpact } from '../src/lib/impact'
import { getAssumptions, legKey } from '../src/lib/engine'
import { seedData } from '../src/data/seed'
import type { Trip, ItineraryStop, FixedCommitment } from '../src/data/types'

const kerala = seedData.trips[0]
const A = getAssumptions(kerala)

function haltStop(minutes: number): Omit<ItineraryStop, 'id' | 'orderInDay'> {
  const day = kerala.days[0]
  const a = day.stops[0]
  const b = day.stops[1] ?? day.stops[0]
  return {
    title: 'Tea & stretch break', category: 'rest', locationName: 'Ride break en route',
    lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2,
    description: '', notes: '', visitMinutes: minutes, openTime: '', closeTime: '',
    entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
    priority: 'optional', sourceUrl: '', status: 'confirmed',
  }
}

function withHaltInserted(minutes: number): Trip {
  const proposed = structuredClone(kerala) as Trip
  const day = proposed.days[0]
  day.stops.splice(1, 0, { ...haltStop(minutes), id: 'st_test_halt', orderInDay: 2 })
  day.stops.forEach((s, i) => { s.orderInDay = i + 1 })
  return proposed
}

describe('computeImpact — time on the road', () => {
  it('a halt’s own duration shows up in the time delta', () => {
    const mins = 20
    const impact = computeImpact(kerala, withHaltInserted(mins), 'add', 0)
    // The halt contributes its duration + the engine's per-stop buffer, on top
    // of any extra driving the inserted leg adds. Before the fix this was ~0.
    expect(impact.timeDeltaMin).toBeGreaterThanOrEqual(mins + A.bufferMinutesPerStop)
  })

  it('a longer halt moves the delta further than a short one', () => {
    const short = computeImpact(kerala, withHaltInserted(10), 'add', 0).timeDeltaMin
    const long = computeImpact(kerala, withHaltInserted(60), 'add', 0).timeDeltaMin
    expect(long - short).toBeGreaterThanOrEqual(50)
  })

  it('the duration itself drives the delta, not just the extra leg', () => {
    const zero = computeImpact(kerala, withHaltInserted(0), 'add', 0).timeDeltaMin
    const twenty = computeImpact(kerala, withHaltInserted(20), 'add', 0).timeDeltaMin
    expect(twenty - zero).toBeGreaterThanOrEqual(20)
  })
})

describe('computeImpact — survives dirty stop data', () => {
  it('a stop read back without visitMinutes cannot turn the delta NaN', () => {
    // Simulates a DB row whose visit_minutes never made it back (undefined,
    // not 0): `undefined + buffer` used to poison the day's dwell and the
    // dialog rendered "NaNh NaNm". The engine now coerces it to 0.
    const broken = structuredClone(kerala) as Trip
    ;(broken.days[0].stops[1] as { visitMinutes?: number }).visitMinutes = undefined
    const withHalt = structuredClone(broken) as Trip
    const day = withHalt.days[0]
    day.stops.splice(1, 0, { ...haltStop(20), id: 'st_test_halt', orderInDay: 2 })
    day.stops.forEach((s, i) => { s.orderInDay = i + 1 })
    const impact = computeImpact(broken, withHalt, 'add', 0)
    expect(Number.isFinite(impact.timeDeltaMin)).toBe(true)
    expect(impact.timeDeltaMin).toBeGreaterThanOrEqual(20 + A.bufferMinutesPerStop)
  })
})

// A flight day that starts the evening before: a 690-minute run from Kochi to
// the airport arrives at 09:00 for an 11:00 departure, boarding closing 10:30.
const KOCHI = { lat: 9.9312, lng: 76.2673 }
const COK = { lat: 10.152, lng: 76.4019 }
const DELHI = { lat: 28.6, lng: 77.2 }
const LONG_LEG = { [legKey(KOCHI, COK)]: { distanceKm: 600, durationMinutes: 690 } }

function overnightFlightTrip(commitment: FixedCommitment): Trip {
  return {
    id: 'trip', name: 'Overnight flight', startLocation: 'Kochi', startLocationCoords: KOCHI,
    destinations: ['Delhi'], destinationCoords: [DELHI], startDate: '2026-12-20', endDate: '2026-12-22',
    travellers: 2, transportMode: 'flight', roundTrip: false, budgetPerPersonInr: 20000, travelStyle: 'balanced',
    flights: [{ id: 'f', dayIndex: 0, fromAirport: 'COK', toAirport: 'DEL', departAt: '11:00', arriveAt: '14:00' }],
    days: [{ id: 'd0', index: 0, stops: [{
      id: 'del', title: 'del', locationName: 'del', lat: DELHI.lat, lng: DELHI.lng, orderInDay: 1,
      category: 'sightseeing', visitMinutes: 60, entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
      priority: 'must-do', status: 'confirmed',
    }] }],
    fixedCommitments: [commitment], expenses: [], coverEmoji: 'x', visibility: 'private', createdAt: 1, updatedAt: 1,
  } as unknown as Trip
}

const GATE: FixedCommitment = {
  id: 'fc_gate', title: 'Flight to Delhi', type: 'flight-departure', dayIndex: 0,
  time: '11:00', boardingTime: '10:30', stopId: 'journey_air_0_COK',
}

describe('computeImpact commitment conflicts on an overnight flight day', () => {
  it('reports no conflict when a 690-minute ground leg still beats boarding', () => {
    const trip = overnightFlightTrip(GATE)
    expect(computeImpact(trip, trip, 'add', 0, LONG_LEG).commitmentConflicts).toEqual([])
    // Boarding at 08:30 is genuinely missed by the 09:00 arrival.
    const missed = overnightFlightTrip({ ...GATE, boardingTime: '08:30' })
    expect(computeImpact(missed, missed, 'add', 0, LONG_LEG).commitmentConflicts).toEqual(['Flight to Delhi (08:30)'])
  })
})

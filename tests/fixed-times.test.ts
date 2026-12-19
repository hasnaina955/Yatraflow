// PW-08: the fixed-time read model compares each commitment with the same
// simulated arrival the timeline prints. These tests pin the five honest
// states, the stale-link rule and the optimiser's stop-id handoff.
import { describe, it, expect } from 'vitest'
import { fixedRowsFor, fixedStopIdsOf, waitingMinutesFor, worstFixedTone } from '../src/lib/fixedTimes'
import { legKey, originOf, simulateDay } from '../src/lib/engine'
import type { FixedCommitment, ItineraryStop, Trip } from '../src/data/types'

const stops = [{ id: 's1' }, { id: 's2' }] as ItineraryStop[]
const schedule = { activeStops: stops, arrivalTimes: ['10:00', '12:10'] }

function fc(over: Partial<FixedCommitment>): FixedCommitment {
  return { id: 'fc', title: 'Commitment', type: 'event', dayIndex: 0, time: '11:00', ...over }
}

describe('fixedRowsFor', () => {
  it('keeps next-day arrivals and boarding deadlines consistent with the warnings', () => {
    const late = { ...schedule, startsAt: '22:00', arrivalMinutes: [1470], arrivalTimes: ['00:30'] }
    const rows = fixedRowsFor(late, [fc({ stopId: 's1', time: '23:30' })])
    expect(rows[0]).toMatchObject({ tone: 'clash', spareMin: -60 })
    expect(waitingMinutesFor(rows)).toBe(0)
    const early = fixedRowsFor(late, [fc({ stopId: 's1', time: '01:45', boardingTime: '00:45' })])
    expect(early[0]).toMatchObject({ tone: 'tight', spareMin: 15 })
    expect(waitingMinutesFor(early)).toBe(15)
  })

  it('reads an on-time commitment with its spare minutes', () => {
    const [row] = fixedRowsFor(schedule, [fc({ stopId: 's1', time: '11:00' })])
    expect(row.tone).toBe('ok')
    expect(row.arrival).toBe('10:00')
    expect(row.spareMin).toBe(60)
  })

  it('marks under 45 minutes of spare as tight', () => {
    const [row] = fixedRowsFor(schedule, [fc({ stopId: 's2', time: '12:30' })])
    expect(row.tone).toBe('tight')
    expect(row.spareMin).toBe(20)
  })

  it('marks a late arrival as a clash', () => {
    const [row] = fixedRowsFor(schedule, [fc({ stopId: 's2', time: '12:00' })])
    expect(row.tone).toBe('clash')
    expect(row.spareMin).toBe(-10)
  })

  it('keeps an absent or stale link unlinked — never another stop clock', () => {
    const rows = fixedRowsFor(schedule, [
      fc({ id: 'none' }),
      fc({ id: 'stale', stopId: 'gone' }),
    ])
    expect(rows.map(r => r.tone)).toEqual(['unlinked', 'unlinked'])
    expect(rows.map(r => r.arrival)).toEqual([null, null])
  })

  it('treats a hotel check-in as an anchor, not a race', () => {
    const [row] = fixedRowsFor(schedule, [fc({ type: 'hotel-checkin', stopId: 's2', time: '09:00' })])
    expect(row.tone).toBe('anchor')
    expect(row.spareMin).toBe(-190)
  })

  it('does not call a malformed clock on time', () => {
    const [row] = fixedRowsFor(schedule, [fc({ stopId: 's1', time: 'noonish' })])
    expect(row.tone).toBe('invalid')
    expect(row.spareMin).toBeNull()
  })
})

describe('waitingMinutesFor', () => {
  it('counts the spare time before a single commitment', () => {
    const rows = fixedRowsFor(schedule, [fc({ stopId: 's1', time: '11:00' })])
    expect(waitingMinutesFor(rows)).toBe(60)
  })

  it('does not double-count two commitments whose spares overlap', () => {
    // Arriving at 10:00 for an 11:00 commitment and again at 12:10 for a 13:00
    // one is 60 + 50 minutes of spare by row, but the second spare is measured
    // from a clock that already contains the first. The honest total is the
    // elapsed idle time: 10:00 → 11:00, then 12:10 → 13:00.
    const rows = fixedRowsFor(schedule, [
      fc({ id: 'a', stopId: 's1', time: '11:00' }),
      fc({ id: 'b', stopId: 's2', time: '13:00' }),
    ])
    expect(rows.map(r => r.spareMin)).toEqual([60, 50])
    expect(waitingMinutesFor(rows)).toBe(110)
  })

  it('never counts the same minute twice when a spare swallows the next one', () => {
    // Both commitments are due at 11:00 from an arrival of 10:00: the 60 spare
    // minutes are one wait, not two.
    const rows = fixedRowsFor(schedule, [
      fc({ id: 'a', stopId: 's1', time: '11:00' }),
      fc({ id: 'b', stopId: 's1', time: '11:00' }),
    ])
    expect(waitingMinutesFor(rows)).toBe(60)
  })

  it('ignores a late arrival — a clash is not waiting', () => {
    const rows = fixedRowsFor(schedule, [fc({ stopId: 's2', time: '12:00' })])
    expect(waitingMinutesFor(rows)).toBe(0)
  })

  it('reports nothing when a commitment has no honest clock', () => {
    const rows = fixedRowsFor(schedule, [fc({ time: 'noonish' }), fc({ id: 'none' })])
    expect(waitingMinutesFor(rows)).toBe(0)
  })
})

describe('fixedStopIdsOf and worstFixedTone', () => {
  it('hands the optimiser every linked stop id as a string', () => {
    const rows = fixedRowsFor(schedule, [
      fc({ id: 'a', stopId: '42' }),
      fc({ id: 'b' }),
      fc({ id: 'c', stopId: 's2' }),
    ])
    expect(fixedStopIdsOf(rows)).toEqual(['42', 's2'])
  })

  it('chooses the most urgent tone in a group', () => {
    const rows = fixedRowsFor(schedule, [
      fc({ id: 'ok', stopId: 's1', time: '11:00' }),
      fc({ id: 'tight', stopId: 's2', time: '12:30' }),
      fc({ id: 'clash', stopId: 's2', time: '12:00' }),
    ])
    expect(worstFixedTone(rows)).toBe('clash')
    expect(worstFixedTone([])).toBeNull()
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

describe('fixedRowsFor on an overnight flight day', () => {
  it('keeps boarding on the flight day after a 690-minute ground leg', () => {
    const trip = overnightFlightTrip(GATE)
    const sim = simulateDay(trip.days[0], trip, originOf(trip, 0), 0, LONG_LEG)
    expect(sim.arrivalTimes[0]).toBe('09:00')
    expect(fixedRowsFor(sim, [GATE])[0]).toMatchObject({ tone: 'ok', spareMin: 90 })
    // The same arrival, 15 minutes after boarding closes, is still a clash.
    const late = { ...sim, arrivalTimes: ['10:45'], arrivalMinutes: [645] }
    expect(fixedRowsFor(late, [GATE])[0]).toMatchObject({ tone: 'clash', spareMin: -15 })
  })
})

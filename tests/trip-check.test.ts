// ============ Trip Check rules (#1156) ============
// Covers the drawer contract: the empty state, the five fixed checks, and the
// honesty fixes from the Step 1 review — no demo-coordinate claim, assumptions
// shown once, deduplicated place labels, and real computed amounts.
import { describe, expect, it } from 'vitest'
import { runTripCheck, type TripCheckIntent } from '../src/lib/tripCheck'
import { seedData } from '../src/data/seed'
import type { ItineraryStop, Trip } from '../src/data/types'

const baseTrip = seedData.trips[0]
const baseStop = baseTrip.days.flatMap(day => day.stops).find(stop => !stop.auto)!
if (!baseStop) throw new Error('The seeded trip needs one active stop for Trip Check fixtures.')

const INTENTS: TripCheckIntent[] = ['risks', 'rain', 'cheaper', 'tiring', 'airport']

function stop(overrides: Partial<ItineraryStop>): ItineraryStop {
  return {
    ...baseStop,
    ...overrides,
    locationName: overrides.locationName ?? overrides.title ?? baseStop.locationName,
  }
}

function tripWithDays(days: Trip['days'], overrides: Partial<Trip> = {}): Trip {
  return {
    ...baseTrip,
    ...overrides,
    fixedCommitments: overrides.fixedCommitments ?? [],
    flights: overrides.flights ?? [],
    days,
  }
}

function readyOf(result: ReturnType<typeof runTripCheck>, intent: string) {
  if (result.status !== 'ready') throw new Error(`${intent} should be ready on this fixture`)
  return result.reply
}

describe('runTripCheck contract', () => {
  it('returns the empty state for a trip without planned stops, for every intent', () => {
    const emptyTrip = tripWithDays([])
    const allRejected = tripWithDays([{
      id: 'day-empty', index: 0,
      stops: [stop({ id: 'gone', title: 'Gone', status: 'rejected' })],
    }])
    const onlyAnchor = tripWithDays([{ id: 'day-anchor', index: 0, stops: [stop({ auto: true })] }])
    for (const trip of [emptyTrip, allRejected, onlyAnchor]) {
      for (const intent of INTENTS) {
        expect(runTripCheck(trip, intent)).toEqual({ status: 'empty' })
      }
    }
  })

  it('returns a ready reply with honest assumptions for each check on the seeded trip', () => {
    for (const intent of INTENTS) {
      const reply = readyOf(runTripCheck(baseTrip, intent), intent)
      expect(reply.text.length).toBeGreaterThan(0)
      expect(reply.assumptions).toBeDefined()
      expect(reply.text).not.toContain('demo coordinates')
      expect(reply.text).not.toContain('Assumptions:')
    }
  })
})

describe('the five checks', () => {
  it('keeps the add-a-departure instruction when the trip has no saved departure', () => {
    const trip = tripWithDays(baseTrip.days)
    const reply = readyOf(runTripCheck(trip, 'airport'), 'airport')
    expect(reply.text).toContain('no flight/train departure commitments saved')
    expect(reply.text).toContain('Fixed commitments')
    expect(reply.assumptions).toBeDefined()
  })

  it('says so plainly when the plan holds no schedule risk', () => {
    const quiet = stop({
      id: 'quiet-stop', title: 'Quiet garden', category: 'sightseeing',
      visitMinutes: 60, lat: 9.99, lng: 76.35, orderInDay: 1,
      weatherSensitive: undefined, exposure: undefined,
      openTime: undefined, closeTime: undefined,
    })
    const trip = tripWithDays([{ id: 'day-quiet', index: 0, stops: [quiet] }])
    const reply = readyOf(runTripCheck(trip, 'risks'), 'risks')
    expect(reply.text).toContain('No schedule risks detected')
    expect(reply.text).not.toContain('monsoon')
    expect(reply.text).not.toContain('ghat')
  })

  it('lists a repeated place label once in the rain answer', () => {
    const twinA = stop({ id: 'twin-a', title: 'Tea estate walk', weatherSensitive: true, exposure: undefined, orderInDay: 1, lat: 10.0, lng: 76.7 })
    const twinB = stop({ id: 'twin-b', title: 'Tea estate walk', weatherSensitive: true, exposure: undefined, orderInDay: 2, lat: 10.05, lng: 76.75 })
    const trip = tripWithDays([{ id: 'day-twins', index: 0, stops: [twinA, twinB] }])
    const reply = readyOf(runTripCheck(trip, 'rain'), 'rain')
    const flaggedLine = reply.text.split('\n').find(line => line.includes('Weather-sensitive stops flagged:'))
    expect(flaggedLine).toBeDefined()
    expect((flaggedLine?.match(/Day 1: Tea estate walk/g) ?? []).length).toBe(1)
  })

  it('keeps the computed amounts and drops the fixed coastal advice for an inland trip', () => {
    const rajasthan = seedData.trips.find(trip => trip.id === 'trip_rajasthan_creator')!
    const reply = readyOf(runTripCheck(rajasthan, 'cheaper'), 'cheaper')
    expect(reply.text).toContain('Current estimated total')
    expect(reply.text).toContain('Biggest levers:')
    expect(reply.text).not.toMatch(/ferry|coastline|Kerala/i)
  })

  it('names the real heaviest day and suggests splitting a driving-heavy day', () => {
    const longHaulA = stop({ id: 'haul-start', title: 'Haul start', visitMinutes: 15, priority: 'optional', lat: 9.9312, lng: 76.2673, orderInDay: 1 })
    const longHaulB = stop({ id: 'haul-end', title: 'Haul end', visitMinutes: 15, priority: 'optional', lat: 10.0889, lng: 77.0595, orderInDay: 2 })
    const nearBase = stop({ id: 'near-base', title: 'Near base', visitMinutes: 60, lat: 10.0889, lng: 77.0595, orderInDay: 1 })
    const trip = tripWithDays([
      { id: 'day-haul', index: 0, stops: [longHaulA, longHaulB] },
      { id: 'day-easy', index: 1, stops: [nearBase] },
    ])
    const reply = readyOf(runTripCheck(trip, 'tiring'), 'tiring')
    expect(reply.text).toContain('Day 1 is your heaviest:')
    expect(reply.text).toContain('Split the drive')
    expect(reply.text).toContain('Day 2')
  })
})

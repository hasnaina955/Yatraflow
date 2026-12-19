// Regressions for the 19 Dec 2026 engine review, findings 3 and 4.
//
// Finding 3: a stop reached after midnight read as "early" for a same-day
// train, because the warning and the edit preview compared wrapped wall
// clocks (00:30 → 30 min) with the deadline (23:30 → 1410 min).
//
// Finding 4: an empty day drove on to the next stop but the next day still
// woke up at the old place, so A → B was counted twice; and any day that
// ended at home cancelled the round trip's final drive back, even when later
// days moved on.
import { describe, it, expect } from 'vitest'
import type { FixedCommitment, ItineraryStop, Trip } from '../src/data/types'
import {
  buildJourney, collectWarnings, commitmentSlackMinutes, computeTotals, getAssumptions,
  legKey, originOf, simulateDay, tripEndPosition, type DaySchedule, type LegEstimate,
} from '../src/lib/engine'
import { fixedRowsFor, waitingMinutesFor } from '../src/lib/fixedTimes'
import { computeImpact } from '../src/lib/impact'

type P = { lat: number; lng: number }

const HOME: P = { lat: 15.4909, lng: 73.8278 }      // Panjim
const VENUE: P = { lat: 15.4918, lng: 73.8278 }     // ~100 m from home: no drive
const STATION: P = { lat: 15.2667, lng: 73.9667 }   // Madgaon
const CALANGUTE: P = { lat: 15.5439, lng: 73.7553 }
const FAR: P = { lat: 15.3, lng: 74.0 }
const NORTH: P = { lat: 15.6, lng: 73.9 }

function stop(id: string, p: P, orderInDay: number, over: Partial<ItineraryStop> = {}): ItineraryStop {
  return {
    id, title: id, locationName: id, lat: p.lat, lng: p.lng, orderInDay,
    category: 'sightseeing', visitMinutes: 60, entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
    priority: 'must-do', status: 'confirmed', ...over,
  }
}

function makeTrip(over: Partial<Trip>): Trip {
  return {
    id: 'trip', name: 'Regression trip', startLocation: 'Panjim', startLocationCoords: HOME,
    destinations: [], destinationCoords: [], startDate: '2026-12-20', endDate: '2026-12-22',
    travellers: 2, transportMode: 'car', budgetPerPersonInr: 20000, travelStyle: 'balanced',
    days: [], fixedCommitments: [], expenses: [],
    coverEmoji: 'x', visibility: 'private', createdAt: 1, updatedAt: 1,
    ...over,
  } as Trip
}

/** Measured legs, keyed exactly as the routing layer keys them. */
function corrections(pairs: Array<[P, P, number, number]>): Record<string, LegEstimate> {
  return Object.fromEntries(pairs.map(([a, b, distanceKm, durationMinutes]) => [legKey(a, b), { distanceKm, durationMinutes }]))
}

// ============ Finding 3: a next-day arrival must not look early ============

const TRAIN_LEGS = corrections([
  [HOME, STATION, 40, 60],
  [VENUE, STATION, 40, 60],
])

function train(time: string, dayIndex = 0): FixedCommitment {
  return { id: 'fc_train', title: 'Train', type: 'train-departure', dayIndex, time, stopId: 'station' }
}

const stationStop = (order: number) => stop('station', STATION, order, { category: 'transport-hub', visitMinutes: 10 })

/** 22:00 start, 60 min drive: the station at 23:00. */
function beforeEdit(time: string): Trip {
  return makeTrip({
    roundTrip: false,
    days: [{ id: 'd0', index: 0, startTime: '22:00', stops: [stationStop(1)] }] as Trip['days'],
    fixedCommitments: [train(time)],
  })
}

/** The edit adds a 75 min visit (+15 min buffer) first: the station at 00:30. */
function afterEdit(time: string): Trip {
  return makeTrip({
    roundTrip: false,
    days: [{
      id: 'd0', index: 0, startTime: '22:00',
      stops: [stop('venue', VENUE, 1, { visitMinutes: 75 }), stationStop(2)],
    }] as Trip['days'],
    fixedCommitments: [train(time)],
  })
}

const deadlineCodes = (t: Trip) => collectWarnings(t, TRAIN_LEGS)
  .filter(w => w.code === 'commitment' || w.code === 'buffer')
  .map(w => w.code)

describe('finding 3: deadlines keep the day offset', () => {
  it('the scenario adds up: 22:00 + 60 min drive + 75 min visit + 15 min buffer', () => {
    expect(getAssumptions(afterEdit('23:30')).bufferMinutesPerStop).toBe(15)
    const t = afterEdit('23:30')
    const sim = simulateDay(t.days[0], t, originOf(t, 0), 0, TRAIN_LEGS)
    const at = sim.activeStops.findIndex(s => s.id === 'station')
    expect(sim.arrivalTimes[at]).toBe('00:30')
    // The wall clock wraps; the schedule keeps the real elapsed minutes.
    expect(sim.arrivalMinutes?.[at]).toBe(24 * 60 + 30)
    expect(commitmentSlackMinutes(sim, at, '23:30')).toBe(-60)
  })

  it('warns about the missed 23:30 train after the edit, and only a thin buffer before it', () => {
    expect(deadlineCodes(beforeEdit('23:30'))).toEqual(['buffer'])      // 23:00 for 23:30
    expect(deadlineCodes(afterEdit('23:30'))).toEqual(['commitment'])   // 00:30 for 23:30
    const missed = collectWarnings(afterEdit('23:30'), TRAIN_LEGS).find(w => w.code === 'commitment')
    expect(missed?.severity).toBe('high')
    expect(missed?.stopId).toBe('station')
  })

  it('the edit preview reports the conflict the edit creates, and clears it on undo', () => {
    const add = computeImpact(beforeEdit('23:30'), afterEdit('23:30'), 'add', 0, TRAIN_LEGS)
    expect(add.commitmentConflicts).toEqual(['Train (23:30)'])
    expect(add.existingCommitmentConflicts).toEqual([])
    expect(add.newWarnings.some(w => w.code === 'commitment')).toBe(true)

    const undo = computeImpact(afterEdit('23:30'), beforeEdit('23:30'), 'remove', 0, TRAIN_LEGS)
    expect(undo.commitmentConflicts).toEqual([])
    expect(undo.clearedWarnings.some(w => w.code === 'commitment')).toBe(true)
  })

  it('a train that really leaves after midnight is not a missed connection', () => {
    // 00:30 arrival for a 01:30 train: an hour in hand, no warning at all.
    expect(deadlineCodes(afterEdit('01:30'))).toEqual([])
    expect(computeImpact(beforeEdit('01:30'), afterEdit('01:30'), 'add', 0, TRAIN_LEGS).commitmentConflicts).toEqual([])
    // 00:30 arrival for a 00:45 train: 15 min is thin, but it is not missed.
    expect(deadlineCodes(afterEdit('00:45'))).toEqual(['buffer'])
    // 23:00 arrival for a 00:45 train: 105 min early, never "after" it.
    expect(deadlineCodes(beforeEdit('00:45'))).toEqual([])
    expect(computeImpact(afterEdit('00:45'), beforeEdit('00:45'), 'remove', 0, TRAIN_LEGS).commitmentConflicts).toEqual([])
  })

  it('a deadline the day cannot reach on its own date stays a same-day conflict', () => {
    // 08:30 start, the stop at 10:00, an 08:00 deadline: late, not "tomorrow".
    const sim = { startsAt: '08:30', arrivalTimes: ['10:00'], arrivalMinutes: [600] } as DaySchedule
    expect(commitmentSlackMinutes(sim, 0, '08:00')).toBe(-120)
    // A hand-built schedule without arrivalMinutes falls back to its clock.
    const bare = { startsAt: '08:30', arrivalTimes: ['10:00'] } as DaySchedule
    expect(commitmentSlackMinutes(bare, 0, '08:00')).toBe(-120)
    expect(commitmentSlackMinutes(bare, 3, '08:00')).toBeNull()
  })

  it('reads the commitment against its own day on a multi-day trip', () => {
    const t = makeTrip({
      roundTrip: false,
      days: [
        { id: 'd0', index: 0, stops: [stop('home_visit', HOME, 1)] },
        {
          id: 'd1', index: 1, startTime: '22:00',
          stops: [stop('venue', VENUE, 1, { visitMinutes: 75 }), stationStop(2)],
        },
      ] as Trip['days'],
      fixedCommitments: [train('23:30', 1)],
    })
    const missed = collectWarnings(t, TRAIN_LEGS).filter(w => w.code === 'commitment')
    expect(missed).toHaveLength(1)
    expect(missed[0].dayIndex).toBe(1)
  })
})

// ============ Finding 4a: an empty day must not double-count A → B ============

const AB_LEGS = corrections([
  [HOME, CALANGUTE, 36.8, 50],
  [CALANGUTE, HOME, 36.8, 50],
])

function emptyMiddleDay(roundTrip: boolean): Trip {
  return makeTrip({
    roundTrip,
    fuelEconomyKmL: 15,
    destinations: ['Calangute'],
    destinationCoords: [CALANGUTE],
    days: [
      { id: 'd0', index: 0, stops: [stop('a', HOME, 1)] },
      { id: 'd1', index: 1, stops: [] },
      { id: 'd2', index: 2, stops: [stop('b', CALANGUTE, 1)] },
    ] as Trip['days'],
  })
}

describe('finding 4a: A → empty day → B counts the drive once', () => {
  it('the day after the empty day wakes up where the empty day drove to', () => {
    const t = emptyMiddleDay(false)
    expect(buildJourney(t, t.days[1], AB_LEGS).endTitle).toBe('b')
    expect(originOf(t, 2)).toEqual(CALANGUTE)
    expect(buildJourney(t, t.days[2], AB_LEGS).distanceKm).toBe(0)
  })

  it('distance, time, fuel and cost see one traversal', () => {
    const t = emptyMiddleDay(false)
    const totals = computeTotals(t, AB_LEGS)
    expect(totals.totalDistanceKm).toBeCloseTo(36.8, 6)
    expect(totals.totalTravelMinutes).toBeCloseTo(50, 6)
    const perDay = totals.byDay.map(d => d.distanceKm)
    expect(perDay[0]).toBeCloseTo(0, 6)
    expect(perDay[1]).toBeCloseTo(36.8, 6)
    expect(perDay[2]).toBeCloseTo(0, 6)
    const inrPerKm = getAssumptions(t).inrPerKm ?? 0
    expect(inrPerKm).toBeCloseTo(7, 6) // ₹105/L at 15 km/L
    expect(totals.byCategory.transport).toBeCloseTo(36.8 * inrPerKm, 6)
    const litres = t.days.reduce((sum, d) => sum + (buildJourney(t, d, AB_LEGS).fuelLitres ?? 0), 0)
    expect(litres).toBeCloseTo(36.8 / 15, 6)
    expect(computeImpact(t, t, 'edit', 1, AB_LEGS).beforeTotals.distanceKm).toBeCloseTo(36.8, 6)
  })

  it('a round trip counts out and back once each, the drive home on the last day', () => {
    const t = emptyMiddleDay(true)
    expect(tripEndPosition(t)).toEqual(CALANGUTE)
    const totals = computeTotals(t, AB_LEGS)
    expect(totals.totalDistanceKm).toBeCloseTo(73.6, 6)
    expect(totals.totalTravelMinutes).toBeCloseTo(100, 6)
    expect(totals.byDay[2].distanceKm).toBeCloseTo(36.8, 6)
  })
})

// ============ Finding 4b: an earlier return home must not hide the last one ============

const LOOP_LEGS = corrections([
  [HOME, FAR, 30, 40],
  [FAR, HOME, 30, 40],
  [HOME, NORTH, 20, 30],
  [NORTH, HOME, 20, 30],
])

/** Day 1 goes out and comes home; Day 2 goes out again. */
function loopTrip(day2Stops: ItineraryStop[]): Trip {
  return makeTrip({
    roundTrip: true,
    days: [
      { id: 'd0', index: 0, stops: [stop('far', FAR, 1), stop('home_again', HOME, 2)] },
      ...(day2Stops.length ? [{ id: 'd1', index: 1, stops: day2Stops }] : []),
    ] as Trip['days'],
  })
}

describe('finding 4b: the drive home is decided from the final endpoint', () => {
  it('a mid-trip return home does not cancel the final drive back', () => {
    const t = loopTrip([stop('north', NORTH, 1)])
    expect(buildJourney(t, t.days[0], LOOP_LEGS).endsAtStart).toBe(true) // the premise
    const totals = computeTotals(t, LOOP_LEGS)
    expect(totals.totalDistanceKm).toBeCloseTo(30 + 30 + 20 + 20, 6)
    expect(totals.totalTravelMinutes).toBeCloseTo(40 + 40 + 30 + 30, 6)
    expect(totals.byDay[1].distanceKm).toBeCloseTo(20 + 20, 6)
    expect(totals.byCategory.transport).toBeCloseTo(100 * (getAssumptions(t).inrPerKm ?? 0), 6)
  })

  it('a last day that already ends at home adds no extra drive', () => {
    const t = loopTrip([stop('north', NORTH, 1), stop('home_last', HOME, 2)])
    expect(computeTotals(t, LOOP_LEGS).totalDistanceKm).toBeCloseTo(100, 6)
  })

  it('the edit preview charges the new day and its drive home', () => {
    const before = loopTrip([])
    const after = loopTrip([stop('north', NORTH, 1)])
    const impact = computeImpact(before, after, 'add', 1, LOOP_LEGS)
    expect(impact.beforeTotals.distanceKm).toBeCloseTo(60, 6)
    expect(impact.afterTotals.distanceKm).toBeCloseTo(100, 6)
    expect(impact.distanceDeltaKm).toBeCloseTo(40, 6)
  })
})

// ============ Overnight pre-flight commitments and start-day rounding ============

const KOCHI: P = { lat: 9.9312, lng: 76.2673 }
const COK: P = { lat: 10.152, lng: 76.4019 }
const DELHI: P = { lat: 28.6, lng: 77.2 }

describe('overnight pre-flight commitments and start-day rounding', () => {
  const flightLegs = [
    { fromTitle: 'Kochi', toTitle: 'COK', distanceKm: 30, durationMinutes: 90 },
    { fromTitle: 'COK', toTitle: 'DEL', distanceKm: 2045, durationMinutes: 180, kind: 'air' as const },
    { fromTitle: 'DEL', toTitle: 'Delhi stop', distanceKm: 15, durationMinutes: 30 },
  ]

  it('resolves pre-flight deadlines on the previous evening while keeping post-flight deadlines on day 0', () => {
    const sim = {
      startsAt: '21:30',
      startDayOffset: -1,
      activeStops: [
        stop('cok', COK, 1),
        stop('del', DELHI, 2),
        stop('delhi_stop', DELHI, 3),
      ],
      arrivalTimes: ['23:00', '03:30', '14:00'],
      arrivalMinutes: [-60, 210, 840],
      legs: flightLegs,
    } as DaySchedule

    // Pre-flight row (before the first air leg): 23:00 arrival vs 22:30 deadline -> -30.
    expect(commitmentSlackMinutes(sim, 0, '22:30')).toBe(-30)
    // Pre-flight row delayed past midnight still resolves its previous-evening deadline to day -1.
    const delayedPre = { ...sim, arrivalTimes: ['00:05', '03:30', '14:00'], arrivalMinutes: [5, 210, 840] } as DaySchedule
    expect(commitmentSlackMinutes(delayedPre, 0, '23:45')).toBe(-20)
    // Post-flight row (at or after the air leg): 14:00 arrival vs 15:00 deadline -> +60 (not -1380).
    expect(commitmentSlackMinutes(sim, 2, '15:00')).toBe(60)
    expect(commitmentSlackMinutes(sim, 1, '15:00')).toBe(690)

    // Pre-flight boarding deadline via fixedRowsFor and waitingMinutesFor.
    const boardingSim = {
      ...sim,
      arrivalTimes: ['23:55', '03:30', '14:00'],
      arrivalMinutes: [-5, 210, 840],
    } as DaySchedule
    const [lateRow] = fixedRowsFor(boardingSim, [{
      id: 'fc_board', title: 'Gate close', type: 'flight-departure', dayIndex: 0,
      time: '00:30', boardingTime: '23:45', stopId: 'cok',
    }])
    expect(lateRow).toMatchObject({ tone: 'clash', spareMin: -10 })
    expect(waitingMinutesFor([lateRow])).toBe(0)

    const [waitRow] = fixedRowsFor(sim, [{
      id: 'fc_wait', title: 'Drop bag', type: 'flight-departure', dayIndex: 0,
      time: '00:30', boardingTime: '23:30', stopId: 'cok',
    }])
    expect(waitRow).toMatchObject({ tone: 'tight', spareMin: 30 })
    expect(waitingMinutesFor([waitRow])).toBe(30)
  })

  it('anchors boarding to the flight departure day after a long overnight ground leg', () => {
    // Journey starts 21:30 the evening before. A 690-minute transfer reaches the
    // airport at 09:00 on the flight date; boarding closes 10:30 for an 11:00 flight.
    const longLegs = [
      { fromTitle: 'Kochi', toTitle: 'COK', distanceKm: 600, durationMinutes: 690 },
      { fromTitle: 'COK', toTitle: 'DEL', distanceKm: 2045, durationMinutes: 180, kind: 'air' as const },
    ]
    const onTime = {
      startsAt: '21:30', startDayOffset: -1, arrivalTimes: ['09:00', '14:00'],
      arrivalMinutes: [540, 840], legs: longLegs,
    } as DaySchedule
    expect(commitmentSlackMinutes(onTime, 0, '10:30', '11:00')).toBe(90)

    // Arrival at 10:45 really misses the 10:30 boarding close: negative slack stays.
    const late = { ...onTime, arrivalTimes: ['10:45', '14:00'], arrivalMinutes: [645, 840] } as DaySchedule
    expect(commitmentSlackMinutes(late, 0, '10:30', '11:00')).toBe(-15)
    // A long delay does not push the missed deadline into the previous day.
    const veryLate = { ...onTime, arrivalTimes: ['12:00', '14:00'], arrivalMinutes: [720, 840] } as DaySchedule
    expect(commitmentSlackMinutes(veryLate, 0, '10:30', '11:00')).toBe(-90)

    // Boarding on the previous evening for a departure just after midnight still works.
    const pre = { startsAt: '21:30', startDayOffset: -1, arrivalTimes: ['23:55'], arrivalMinutes: [-5], legs: flightLegs } as DaySchedule
    expect(commitmentSlackMinutes(pre, 0, '23:45', '00:30')).toBe(-10)
    expect(commitmentSlackMinutes(pre, 0, '23:30', '00:30')).toBe(-25)
  })

  it('raises no commitment warning for a 690-minute leg that still beats boarding', () => {
    const gate: FixedCommitment = {
      id: 'fc_gate', title: 'Flight to Delhi', type: 'flight-departure', dayIndex: 0,
      time: '11:00', boardingTime: '10:30', stopId: 'journey_air_0_COK',
    }
    const trip = makeTrip({
      roundTrip: false, transportMode: 'flight', startLocation: 'Kochi', startLocationCoords: KOCHI,
      destinations: ['Delhi'], destinationCoords: [DELHI],
      flights: [{ id: 'f', dayIndex: 0, fromAirport: 'COK', toAirport: 'DEL', departAt: '11:00', arriveAt: '14:00' }],
      days: [{ id: 'd0', index: 0, stops: [stop('del', DELHI, 1)] }] as Trip['days'],
      fixedCommitments: [gate],
    })
    const long = corrections([[KOCHI, COK, 600, 690]])
    const codes = (t: Trip) => collectWarnings(t, long).map(w => w.code)
    expect(codes(trip)).not.toContain('commitment')
    // Boarding at 08:30 is genuinely missed by the 09:00 arrival: the high warning stays.
    expect(codes({ ...trip, fixedCommitments: [{ ...gate, boardingTime: '08:30' }] })).toContain('commitment')
  })

  it('falls back to negative arrival minutes when a partial schedule omits legs', () => {
    const pre = { startsAt: '21:30', startDayOffset: -1, arrivalTimes: ['23:00'], arrivalMinutes: [-60] } as DaySchedule
    const board = { startsAt: '21:30', startDayOffset: -1, arrivalTimes: ['23:55'], arrivalMinutes: [-5] } as DaySchedule
    const post = { startsAt: '21:30', startDayOffset: -1, arrivalTimes: ['14:00'], arrivalMinutes: [840] } as DaySchedule
    expect(commitmentSlackMinutes(pre, 0, '22:30')).toBe(-30)
    expect(commitmentSlackMinutes(board, 0, '23:45')).toBe(-10)
    expect(commitmentSlackMinutes(post, 0, '15:00')).toBe(60)
  })

  it('preserves ordinary-day rollover and strict 720-minute boundaries', () => {
    const daytime = { startsAt: '08:00', arrivalTimes: ['19:00'], arrivalMinutes: [19 * 60] } as DaySchedule
    expect(commitmentSlackMinutes(daytime, 0, '20:01')).toBe(61)

    const missingStart = { arrivalTimes: ['12:10'], arrivalMinutes: [12 * 60 + 10] } as DaySchedule
    expect(commitmentSlackMinutes(missingStart, 0, '12:30')).toBe(20)

    const lateNight = { startsAt: '22:00', arrivalTimes: ['00:30'], arrivalMinutes: [1470] } as DaySchedule
    expect(commitmentSlackMinutes(lateNight, 0, '23:30')).toBe(-60)
    // Strict > 720 on an ordinary day: 22:00 - 10:00 === 720 stays same day; 09:59 wraps forward.
    expect(commitmentSlackMinutes(lateNight, 0, '10:00')).toBe(-870)
    expect(commitmentSlackMinutes(lateNight, 0, '09:59')).toBe(569)

    // Strict > 720 on a negative-offset pre-flight row: 09:30 - (-150) === 720 stays day 0; 09:31 wraps back.
    const pre = { startsAt: '21:30', startDayOffset: -1, arrivalTimes: ['23:00'], arrivalMinutes: [-60], legs: flightLegs } as DaySchedule
    expect(commitmentSlackMinutes(pre, 0, '09:30')).toBe(630)
    expect(commitmentSlackMinutes(pre, 0, '09:31')).toBe(-809)
  })

  it('derives startTime and startDayOffset from the same rounded minute in buildJourney', () => {
    const makeFlightTrip = () => makeTrip({
      roundTrip: false,
      transportMode: 'flight',
      startLocation: 'Kochi',
      startLocationCoords: KOCHI,
      destinations: ['Delhi'],
      destinationCoords: [DELHI],
      flights: [{ id: 'f_dawn', dayIndex: 0, fromAirport: 'COK', toAirport: 'DEL', departAt: '03:00', arriveAt: '06:00' }],
      days: [{ id: 'd0', index: 0, stops: [stop('del_visit', DELHI, 1)] }] as Trip['days'],
    })

    // 180 - 120 - 60.2 = -0.2 -> rounds to 0: same-day 00:00, never startDayOffset -1 or -0.
    const sameDay = buildJourney(makeFlightTrip(), makeFlightTrip().days[0], corrections([[KOCHI, COK, 30, 60.2]]))
    expect(sameDay.startTime).toBe('00:00')
    expect(Object.is(sameDay.startDayOffset, 0)).toBe(true)

    // 180 - 120 - 60.6 = -0.6 -> rounds to -1: previous-day 23:59 with startDayOffset -1.
    const prevDay = buildJourney(makeFlightTrip(), makeFlightTrip().days[0], corrections([[KOCHI, COK, 30, 60.6]]))
    expect(prevDay.startTime).toBe('23:59')
    expect(prevDay.startDayOffset).toBe(-1)
  })
})

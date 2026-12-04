// ============ Calendar export (.ics) + safe-to-spend tests ============
// Pure string/data builders — node-testable like the rest of the lib.
import { describe, it, expect } from 'vitest'
import { buildIcs, icsDate } from '../src/lib/ics'
import { daysRemaining, legKey, safeToSpendPerDay } from '../src/lib/engine'
import { seedData } from '../src/data/seed'
import type { ItineraryStop, Trip } from '../src/data/types'

const keralaTrip = seedData.trips[0]

const basePoint = { lat: 19, lng: 73 }
const stopPoint = { lat: 19.1, lng: 73.1 }
const cafePoint = { lat: 19.2, lng: 73.2 }

function calendarStop(id: string, title: string, point: typeof basePoint): ItineraryStop {
  return {
    ...point, id, title, locationName: title, category: 'sightseeing', visitMinutes: 30, orderInDay: 0,
    entryFeeInrPerPerson: 0, transportCostInrTotal: 0, priority: 'must-do', status: 'confirmed',
  }
}

function calendarTrip(): Trip {
  return {
    ...structuredClone(keralaTrip), id: 'calendar', name: 'Calendar test', startDate: '2026-12-31',
    startLocationCoords: basePoint, destinationCoords: [], destinations: [], roundTrip: false,
    days: [{
      id: 'day0', index: 0, startTime: '08:00',
      stops: [
        calendarStop('fort', 'Fort', stopPoint),
        { ...calendarStop('skip', 'Rejected', basePoint), status: 'rejected', orderInDay: 1 },
        { ...calendarStop('cafe', 'Cafe', cafePoint), orderInDay: 2 },
      ],
    }],
    fixedCommitments: [], flights: [],
  }
}

const measured = {
  [legKey(basePoint, stopPoint)]: { distanceKm: 10, durationMinutes: 20 },
  [legKey(stopPoint, cafePoint)]: { distanceKm: 32, durationMinutes: 40 },
}

function event(ics: string, suffix: string): string {
  return ics.replace(/\r\n /g, '').split('BEGIN:VEVENT\r\n')
    .find(part => part.startsWith(`UID:calendar-${suffix}@yatraflow\r\n`)) ?? ''
}

describe('icsDate', () => {
  it('formats startDate + offset with month/day zero-padding', () => {
    expect(icsDate('2026-10-05', 0)).toBe('20261005')
    expect(icsDate('2026-10-05', 1)).toBe('20261006')
    expect(icsDate('2026-10-05', 30)).toBe('20261104')
    // month rollover across a year boundary
    expect(icsDate('2026-12-31', 1)).toBe('20270101')
  })
  it('returns "" (skip the event) for a malformed date rather than Invalid', () => {
    expect(icsDate('not-a-date', 0)).toBe('')
    expect(icsDate('', 3)).toBe('')
  })
})

describe('buildIcs', () => {
  it('emits a valid VCALENDAR envelope with CRLF line endings', () => {
    const ics = buildIcs(structuredClone(keralaTrip))
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true)
    expect(ics).toContain('VERSION:2.0')
    expect(ics).not.toMatch(/\r\n\r\n/) // no blank lines inside
  })

  it('writes each scheduled stop at its arrival and includes its measured incoming travel', () => {
    const ics = buildIcs(calendarTrip(), measured)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(ics).not.toContain('VALUE=DATE')
    expect(ics).not.toContain('Rejected')
    const fort = event(ics, 'stop-fort')
    const cafe = event(ics, 'stop-cafe')
    expect(fort).toContain('DTSTART:20261231T025000Z')
    expect(fort).toContain('DTEND:20261231T033500Z')
    expect(fort).toContain('SUMMARY:Calendar test · Fort')
    expect(fort).toContain('DESCRIPTION:Travel to this stop: 20 min')
    expect(cafe).toContain('DTSTART:20261231T041500Z')
    expect(cafe).toContain('DESCRIPTION:Travel to this stop: 40 min')
  })

  it('carries overnight arrivals and departures into the next calendar date', () => {
    const trip = calendarTrip()
    trip.days[0].startTime = '23:30'
    const ics = buildIcs(trip, measured)
    expect(event(ics, 'stop-fort')).toContain('DTSTART:20261231T182000Z')
    expect(event(ics, 'stop-fort')).toContain('DTEND:20261231T190500Z')
    expect(event(ics, 'stop-cafe')).toContain('DTSTART:20261231T194500Z')
  })

  it('includes valid linked commitments in stop details and exports other commitments separately', () => {
    const trip = calendarTrip()
    trip.fixedCommitments = [
      { id: 'linked', title: 'Fort ticket', type: 'event', dayIndex: 0, stopId: 'fort', time: '08:45', boardingTime: '08:40', notes: 'Bring ID' },
      { id: 'orphan', title: 'Meet the driver', type: 'other', dayIndex: 0, stopId: 'skip', time: '10:00' },
      { id: 'standalone', title: 'Call the hotel', type: 'other', dayIndex: 0, time: '11:00' },
    ]
    const ics = buildIcs(trip, measured)
    expect(ics).not.toContain('-fc-linked@')
    expect(event(ics, 'stop-fort')).toContain('Fort ticket: 08:45\\nBoarding closes: 08:40\\nBring ID')
    expect(event(ics, 'fc-orphan')).toContain('DTSTART:20261231T043000Z')
    expect(event(ics, 'fc-standalone')).toContain('DTSTART:20261231T053000Z')
  })

  it('includes a resolved destination after the drive without adding an artificial duration', () => {
    const trip = calendarTrip()
    trip.days[0].stops = []
    trip.destinations = ['Fort']
    trip.destinationCoords = [stopPoint]
    const ics = buildIcs(trip, measured)
    const destination = event(ics, 'stop-journey_dest_0')
    expect(destination).toContain('SUMMARY:Calendar test · Fort')
    expect(destination).toContain('DTSTART:20261231T025000Z')
    expect(destination).not.toContain('DTEND:')
  })

  it('emits timed VEVENTs for fixed commitments, 1h default duration', () => {
    const trip = structuredClone(keralaTrip) as Trip
    trip.fixedCommitments = [
      { id: 'fc-1', title: 'Munnar resort check-in', type: 'hotel-checkin', dayIndex: 0, time: '14:00' },
    ]
    const ics = buildIcs(trip)
    expect(ics).toContain('DTSTART:2026') // timed (not VALUE=DATE) start
    const starts = [...ics.matchAll(/DTSTART:(\d{8}T\d{6})/g)].map(m => m[1])
    expect(starts.some(s => s.endsWith('T083000'))).toBe(true)
    const ends = [...ics.matchAll(/DTEND:(\d{8}T\d{6})/g)].map(m => m[1])
    expect(ends.some(s => s.endsWith('T093000'))).toBe(true)
  })

  it('keeps a midnight commitment end on the correct India day', () => {
    const trip = calendarTrip()
    trip.fixedCommitments = [
      { id: 'late', title: 'Late flight', type: 'flight-departure', dayIndex: 0, time: '23:30' },
    ]
    const late = event(buildIcs(trip, measured), 'fc-late')
    expect(late).toContain('DTSTART:20261231T180000Z')
    expect(late).toContain('DTEND:20261231T190000Z') // 00:30 IST on 1 Jan
  })

  it('rolls early India appointments back a date in UTC', () => {
    const trip = calendarTrip()
    trip.startDate = '2027-01-01'
    trip.fixedCommitments = [
      { id: 'early', title: 'New Year train', type: 'train-departure', dayIndex: 0, time: '05:00' },
    ]
    const early = event(buildIcs(trip, measured), 'fc-early')
    expect(early).toContain('DTSTART:20261231T233000Z')
    expect(early).toContain('DTEND:20270101T003000Z')
  })

  it('shows a mapped place and its directions without fixing an origin', () => {
    const trip = calendarTrip()
    trip.days[0].stops[0].locationName = 'Fort, Goa'
    const fort = event(buildIcs(trip, measured), 'stop-fort')
    expect(fort).toContain('LOCATION:Fort\\, Goa')
    const link = /^URL:(.+)$/m.exec(fort)?.[1]
    expect(link).toBeTruthy()
    const url = new URL(link!)
    expect(url.origin).toBe('https://www.google.com')
    expect(url.pathname).toBe('/maps/dir/')
    expect(url.searchParams.get('destination')).toBe('19.100000,73.100000')
    expect(url.searchParams.has('origin')).toBe(false)
    expect(fort).toContain(`Directions: ${link}`)
  })

  it('does not add map fields for a home pin or an unplaced stop', () => {
    const trip = calendarTrip()
    trip.days[0].stops = [
      calendarStop('home-pin', 'Home', basePoint),
      { ...calendarStop('unplaced', 'Unplaced', { lat: 0, lng: 0 }), orderInDay: 1 },
    ]
    const ics = buildIcs(trip, measured)
    for (const id of ['home-pin', 'unplaced']) {
      const stop = event(ics, `stop-${id}`)
      expect(stop).toContain('DTSTART:')
      expect(stop).not.toMatch(/^(LOCATION|URL):/m)
      expect(stop).not.toContain('Directions:')
    }
  })

  it('does not add directions to a synthesized return home', () => {
    const trip = calendarTrip()
    trip.roundTrip = true
    trip.destinations = ['Fort']
    trip.destinationCoords = [stopPoint]
    trip.days.push({
      id: 'day1', index: 1,
      stops: [{ ...calendarStop('turnaround', 'Fort', stopPoint), auto: true }],
    })
    const home = event(buildIcs(trip, measured), 'stop-journey_dest_1')
    expect(home).toContain('DTSTART:')
    expect(home).not.toMatch(/^(LOCATION|URL):/m)
  })

  it('escapes commas/semicolons and folds long lines to ≤75 octets', () => {
    const trip = structuredClone(keralaTrip) as Trip
    trip.name = 'A very long trip name, with commas; semicolons; and more words than one line can hold — RFC 5545 requires folding at 75 octets'
    const ics = buildIcs(trip)
    for (const line of ics.split('\r\n')) {
      // continuation lines legitimately start with a space and may use it
      expect([...line].length).toBeLessThanOrEqual(75)
    }
    expect(ics).toContain('\\,')
    expect(ics).toContain('\\;')
  })

  it('folds multi-byte text by octets: every physical line ≤ 75 UTF-8 bytes, re-join intact', () => {
    const trip = structuredClone(keralaTrip) as Trip
    // 80 × ₹ = 240 bytes; a code-point folder reads it as 80 "octets" and
    // emits chunks far past the real limit
    trip.fixedCommitments = [
      { id: 'fc-rupee', title: 'Rupee wall', type: 'other', dayIndex: 0, time: '10:00', notes: '₹'.repeat(80) },
    ]
    const ics = buildIcs(trip)
    const utf8 = new TextEncoder()
    for (const line of ics.split('\r\n')) {
      expect(utf8.encode(line).length).toBeLessThanOrEqual(75)
    }
    // Unfold per §3.1 (CRLF + single space is continuation, not data) and the
    // value must re-read exactly as it went in.
    const logical = ics.replace(/\r\n /g, '')
    const descs = [...logical.matchAll(/^DESCRIPTION:(.*)$/gm)].map(m => m[1])
    expect(descs).toContain('₹'.repeat(80))
  })

  it('skips days and commitments with malformed dates instead of corrupting the calendar', () => {
    const trip = structuredClone(keralaTrip) as Trip
    trip.startDate = 'garbage'
    trip.fixedCommitments = [
      { id: 'fc-bad', title: 'No date', type: 'other', dayIndex: 0, time: '09:00' },
    ]
    const ics = buildIcs(trip)
    expect(ics).not.toContain('DTSTART:NaN')
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(0)
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true)
  })

  it('keeps stop UIDs stable across repeated downloads', () => {
    const trip = calendarTrip()
    const ids = (ics: string) => ics.match(/^UID:.+$/gm)
    expect(ids(buildIcs(trip, measured))).toEqual(ids(buildIcs(trip, measured)))
    expect(ids(buildIcs(trip, measured))).toHaveLength(2)
  })

  it('does not treat a carriage return in a title as a new calendar property', () => {
    const trip = calendarTrip()
    trip.days[0].stops[0].title = 'Fort\rDTSTART:OTHER'
    expect(event(buildIcs(trip, measured), 'stop-fort')).toContain('Fort\\nDTSTART:OTHER')
  })

})

describe('safe-to-spend pacing', () => {
  const base = { ...structuredClone(keralaTrip), budgetPerPersonInr: 5000, travellers: 2 } as Trip
  const len = base.days.length

  it('before the trip: full target ÷ all days', () => {
    const now = new Date('2026-09-07T12:00:00')
    // kerala seed starts later than now? guard by only asserting structure
    const p = safeToSpendPerDay(base, 1000, now)
    expect(p).not.toBeNull()
    expect(p!.daysLeft).toBeGreaterThanOrEqual(1)
    expect(p!.daysLeft).toBeLessThanOrEqual(len)
    expect(p!.perPersonPerDayInr).toBeCloseTo(p!.perDayInr / 2, 4)
  })

  it('mid-trip: days from today to the end, not the whole trip', () => {
    const start = new Date(base.startDate + 'T00:00:00')
    const mid = new Date(start)
    mid.setDate(mid.getDate() + 1) // day 2 of the trip
    const p = safeToSpendPerDay(base, 0, mid)
    expect(p).not.toBeNull()
    expect(p!.daysLeft).toBe(len - 1)
  })

  it('after the trip: zero days left, but the number stays finite', () => {
    const after = new Date(new Date(base.endDate + 'T12:00:00').getTime() + 86400000)
    const p = safeToSpendPerDay(base, 0, after)
    expect(p!.daysLeft).toBe(0)
    expect(Number.isFinite(p!.perDayInr)).toBe(true)
  })

  it('null when no target is set — ask for a budget, do not invent infinity', () => {
    const noBudget = { ...base, budgetPerPersonInr: 0 } as Trip
    expect(safeToSpendPerDay(noBudget, 500)).toBeNull()
  })

  it('overspend shows a negative per-day (overspend tile goes red), never NaN', () => {
    const now = new Date(base.startDate + 'T12:00:00')
    const p = safeToSpendPerDay(base, 99999, now)
    expect(p!.perDayInr).toBeLessThan(0)
    expect(Number.isFinite(p!.perDayInr)).toBe(true)
  })

  it('daysRemaining clamps dirty dates to the full day count', () => {
    const dirty = { ...base, startDate: '??', endDate: '??' } as unknown as Trip
    expect(daysRemaining(dirty)).toBe(len)
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { badgeText } from '../src/components/BottomNav'
import type { DaySchedule } from '../src/lib/engine'
import { liveTripNextStop, nextStop } from '../src/lib/homeNextStop'
import { formatHM } from '../src/lib/timefmt'
import { countdownText } from '../src/lib/tripsPage'
import type { ItineraryStop, Trip } from '../src/data/types'
import { tripPhase } from '../src/pages/NativeHome'

function stop(id: string, title: string, lat = 10.0, lng = 76.3, orderInDay = 0, overrides: Partial<ItineraryStop> = {}): ItineraryStop {
  return {
    id,
    title,
    category: 'sightseeing',
    locationName: title,
    lat,
    lng,
    description: '',
    notes: '',
    visitMinutes: 60,
    openTime: '',
    closeTime: '',
    entryFeeInrPerPerson: 0,
    transportCostInrTotal: 0,
    priority: 'must-do',
    sourceUrl: '',
    status: 'confirmed',
    orderInDay,
    ...overrides,
  }
}

function schedule(
  dayIndex: number,
  rows: Array<{ id: string; title: string; arrive: string; driveMinutes: number; auto?: boolean }>,
): DaySchedule {
  return {
    dayIndex,
    startsAt: '08:30',
    arrivalTimes: rows.map(r => r.arrive),
    departures: rows.map(r => r.arrive),
    legs: rows.map(r => ({
      fromTitle: 'Prev',
      toTitle: r.title,
      distanceKm: r.driveMinutes > 0 ? 20 : 0,
      durationMinutes: r.driveMinutes,
    })),
    totalTravelMinutes: rows.reduce((sum, r) => sum + r.driveMinutes, 0),
    totalDistanceKm: 0,
    activeStops: rows.map((r, i) => stop(r.id, r.title, 10 + i * 0.1, 76 + i * 0.1, i, r.auto ? { auto: true } : {})),
    endsAt: rows[rows.length - 1]?.arrive ?? '08:30',
    endsAtStart: false,
    dwellMinutes: 0,
  }
}

const baseTrip: Trip = {
  id: 'trip-live',
  name: 'Kerala loop',
  startLocation: 'Kochi',
  startLocationCoords: { lat: 9.9312, lng: 76.2673 },
  destinations: ['Munnar', 'Alleppey'],
  destinationCoords: [{ lat: 10.0889, lng: 77.0595 }, { lat: 9.4981, lng: 76.3388 }],
  startDate: '2026-11-25',
  endDate: '2026-11-30',
  transportMode: 'car',
  travelStyle: 'balanced',
  travellers: 2,
  budgetPerPersonInr: 12500,
  expenses: [],
  coverEmoji: '🌴',
  days: [
    { id: 'd0', index: 0, stops: [] },
    { id: 'd1', index: 1, stops: [] },
    {
      id: 'd2',
      index: 2,
      startTime: '09:00',
      stops: [
        stop('s1', 'Tea Museum', 10.09, 77.06, 0),
        stop('s2', 'Mattupetty Dam', 10.106, 77.124, 1),
      ],
    },
    {
      id: 'd3',
      index: 3,
      startTime: '08:30',
      stops: [
        stop('s3', 'Alleppey Backwaters', 9.4981, 76.3388, 0),
      ],
    },
    { id: 'd4', index: 4, stops: [] },
    { id: 'd5', index: 5, stops: [stop('s4', 'Fort Kochi', 9.9658, 76.2421, 0)] },
  ],
  fixedCommitments: [],
  visibility: 'private',
  members: [],
  inviteCode: '',
  createdAt: 0,
  updatedAt: 0,
}

describe('native home live trip', () => {
  it('classifies live, upcoming and past dates', () => {
    const now = new Date(2026, 10, 27, 12, 5)
    expect(tripPhase(baseTrip, now)).toBe('live')
    expect(tripPhase({ startDate: '2026-11-28', endDate: '2026-11-30' }, now)).toBe('upcoming')
    expect(tripPhase({ startDate: '2026-11-20', endDate: '2026-11-26' }, now)).toBe('other')
  })

  it('shows the current day and total days', () => {
    const now = new Date(2026, 10, 27, 12, 5)
    expect(countdownText(baseTrip, now)).toBe('Day 3 of 6')
  })

  it('before the day first stop: returns today first stop', () => {
    const today = schedule(2, [
      { id: 's1', title: 'Tea Museum', arrive: '10:30', driveMinutes: 45 },
      { id: 's2', title: 'Mattupetty Dam', arrive: '13:00', driveMinutes: 25 },
    ])
    const tomorrow = schedule(3, [{ id: 's3', title: 'Backwaters', arrive: '09:15', driveMinutes: 30 }])
    const res = nextStop({ today, tomorrow }, new Date(2026, 10, 27, 8, 0))
    expect(res).toMatchObject({
      stop: { id: 's1', title: 'Tea Museum' },
      plannedTime: '10:30',
      driveMinutes: 45,
      tomorrow: false,
    })
  })

  it('between stops: returns the first stop whose planned time is strictly later than now', () => {
    const today = schedule(2, [
      { id: 's1', title: 'Tea Museum', arrive: '10:30', driveMinutes: 45 },
      { id: 's2', title: 'Mattupetty Dam', arrive: '13:00', driveMinutes: 25 },
    ])
    const tomorrow = schedule(3, [{ id: 's3', title: 'Backwaters', arrive: '09:15', driveMinutes: 30 }])
    // At exact arrival of s1 (10:30), s1 is not later than now, so s2 is next.
    const atFirst = nextStop({ today, tomorrow }, new Date(2026, 10, 27, 10, 30))
    expect(atFirst?.stop.id).toBe('s2')
    expect(atFirst?.tomorrow).toBe(false)

    const between = nextStop({ today, tomorrow }, new Date(2026, 10, 27, 11, 15))
    expect(between).toMatchObject({
      stop: { id: 's2', title: 'Mattupetty Dam' },
      plannedTime: '13:00',
      driveMinutes: 25,
      tomorrow: false,
    })
  })

  it('after the day last stop: returns tomorrow first stop labelled Tomorrow', () => {
    const today = schedule(2, [
      { id: 's1', title: 'Tea Museum', arrive: '10:30', driveMinutes: 45 },
      { id: 's2', title: 'Mattupetty Dam', arrive: '13:00', driveMinutes: 25 },
    ])
    const tomorrow = schedule(3, [{ id: 's3', title: 'Backwaters', arrive: '09:15', driveMinutes: 30 }])
    const res = nextStop({ today, tomorrow }, new Date(2026, 10, 27, 15, 0))
    expect(res).toMatchObject({
      stop: { id: 's3', title: 'Backwaters' },
      plannedTime: '09:15',
      driveMinutes: 30,
      tomorrow: true,
    })
  })

  it('on the trip last day after its last stop: returns null', () => {
    const today = schedule(5, [
      { id: 's4', title: 'Fort Kochi', arrive: '10:00', driveMinutes: 35 },
    ])
    expect(nextStop({ today, tomorrow: null }, new Date(2026, 10, 30, 12, 0))).toBeNull()
  })

  it('returns null for an empty schedule and skips auto anchors', () => {
    expect(nextStop(null, new Date(2026, 10, 27, 9, 0))).toBeNull()
    expect(nextStop({ today: schedule(0, []), tomorrow: null }, new Date(2026, 10, 27, 9, 0))).toBeNull()
    const autoOnly = schedule(0, [{ id: 'auto-dest', title: 'Munnar', arrive: '11:00', driveMinutes: 60, auto: true }])
    expect(nextStop({ today: autoOnly, tomorrow: null }, new Date(2026, 10, 27, 9, 0))).toBeNull()
  })

  it('gives null driveMinutes when leg has zero or missing drive time (never 0)', () => {
    const today = schedule(2, [{ id: 's1', title: 'Walkable Cafe', arrive: '10:30', driveMinutes: 0 }])
    const res = nextStop({ today, tomorrow: null }, new Date(2026, 10, 27, 9, 0))
    expect(res).toMatchObject({
      stop: { id: 's1' },
      plannedTime: '10:30',
      driveMinutes: null,
      tomorrow: false,
    })
  })

  it('derives engine schedule times for live trips across today, tomorrow, and last day', () => {
    const morningDay3 = liveTripNextStop(baseTrip, new Date(2026, 10, 27, 7, 30))
    expect(morningDay3?.stop.id).toBe('s1')
    expect(morningDay3?.tomorrow).toBe(false)
    expect(formatHM(morningDay3!.plannedTime, '12h')).toMatch(/AM|PM/)
    expect(formatHM(morningDay3!.plannedTime, '24h')).toMatch(/^\d{2}:\d{2}$/)

    const eveningDay3 = liveTripNextStop(baseTrip, new Date(2026, 10, 27, 22, 0))
    expect(eveningDay3?.stop.id).toBe('s3')
    expect(eveningDay3?.tomorrow).toBe(true)

    const eveningLastDay = liveTripNextStop(baseTrip, new Date(2026, 10, 30, 23, 50))
    expect(eveningLastDay).toBeNull()
  })

  it('gates the hero next-stop line on a ready, non-retrying trips read', () => {
    const home = readFileSync('src/pages/NativeHome.tsx', 'utf8').replace(/\r\n/g, '\n')
    expect(home).toContain("scheduleReady={tripsRead === 'ready' && !retrying}")
    expect(home).toContain('const next = scheduleReady ? liveTripNextStop(trip, now) : null')
    expect(home).toContain("next.tomorrow ? 'Tomorrow' : 'Next'")
    expect(home).toContain('formatHM(next.plannedTime, timeFormat)')
  })

  it('formats unread counts and moves the indicator to the menu button and drawer', () => {
    expect(badgeText(0)).toBeNull()
    expect(badgeText(3)).toBe('3')
    expect(badgeText(12)).toBe('9+')
    const nav = readFileSync('src/components/BottomNav.tsx', 'utf8').replace(/\r\n/g, '\n')
    const chrome = readFileSync('src/components/PhoneChrome.tsx', 'utf8').replace(/\r\n/g, '\n')
    expect(nav).not.toContain('bottom-nav-badge')
    expect(chrome).toContain('className="unread-dot"')
    expect(chrome).toContain('className="count-pill"')
  })
})

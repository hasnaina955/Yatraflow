// #1385: a recorded road figure for the drive into a stop replaces the estimate.
import { describe, expect, it } from 'vitest'
import { buildJourney, originOf, simulateDay } from '../src/lib/engine'
import { haversineKm } from '../src/lib/geo'
import { rideLeg } from '../src/components/storefront/ride/RideTimeline'
import { seedData } from '../src/data/seed'
import type { ItineraryStop, Trip } from '../src/data/types'

const HOME = { lat: 31.104, lng: 77.1708 }
const RAMPUR = { lat: 31.4516, lng: 77.6386 }
const SANGLA = { lat: 31.4259, lng: 78.2637 }
const CHITKUL = { lat: 31.3518, lng: 78.4359 }

const straight = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.round(haversineKm(a.lat, a.lng, b.lat, b.lng))

function stop(id: string, at: { lat: number; lng: number }, orderInDay: number, more: Partial<ItineraryStop> = {}): ItineraryStop {
  return {
    ...seedData.trips[0].days[0].stops[0],
    id, title: id, locationName: id, category: 'nature', auto: false,
    lat: at.lat, lng: at.lng, orderInDay, status: 'confirmed', visitMinutes: 60, transportCostInrTotal: 0,
    legDistanceKm: undefined, legTravelMinutes: undefined,
    ...more,
  }
}

const toRampur = { km: 130, minutes: 240, straightKm: straight(HOME, RAMPUR) }
const toSangla = { km: 72, minutes: 135, straightKm: straight(RAMPUR, SANGLA) }

function makeTrip(days: ItineraryStop[][], more: Partial<Trip> = {}): Trip {
  return {
    ...structuredClone(seedData.trips[0]),
    transportMode: 'car',
    roundTrip: false,
    startLocation: 'Shimla',
    startLocationCoords: HOME,
    destinations: ['Sangla'],
    destinationCoords: [SANGLA],
    days: days.map((stops, index) => ({ id: `d${index}`, index, title: `Day ${index + 1}`, stops })),
    ...more,
  } as Trip
}

const rampur = () => stop('Rampur', RAMPUR, 0, { drive: toRampur })
const sangla = () => stop('Sangla', SANGLA, 1, { drive: toSangla })
const driveOf = (trip: Trip, day = 0) => buildJourney(trip, trip.days[day]).driveMinutes

describe('recorded drive into a stop (#1385)', () => {
  it('replaces the estimate for the leg, the day total and the distance', () => {
    const trip = makeTrip([[rampur(), sangla()]])
    const journey = buildJourney(trip, trip.days[0])
    expect(journey.points.map(p => p.legIn?.durationMinutes ?? 0)).toEqual([0, 240, 135])
    expect(journey.driveMinutes).toBe(375)
    expect(journey.distanceKm).toBe(202)
  })

  it('stops applying when the stops around it change', () => {
    // Sangla now follows Chitkul, not Rampur, so its recorded drive is stale.
    const trip = makeTrip([[stop('Chitkul', CHITKUL, 0), sangla()]])
    const without = makeTrip([[stop('Chitkul', CHITKUL, 0), stop('Sangla', SANGLA, 1)]])
    expect(driveOf(trip)).toBe(driveOf(without))
  })

  it('counts the first drive when the start point is hidden from a public reader', () => {
    const trip = makeTrip([[rampur(), sangla()]], { startLocationCoords: undefined })
    expect(driveOf(trip)).toBe(375)
  })

  it('counts the first drive of a day that starts after a locked day', () => {
    const chitkul = stop('Chitkul', CHITKUL, 0, { drive: { km: 28, minutes: 60, straightKm: straight(SANGLA, CHITKUL) } })
    const trip = makeTrip([[rampur()], [], [chitkul]], { startLocationCoords: undefined })
    trip.days[1].locked = true
    expect(simulateDay(trip.days[2], trip, CHITKUL, 2).totalTravelMinutes).toBe(60)
  })

  // A signed-out reader gets no start point. Their days must match the crew's.
  const dayTotals = (trip: Trip) => trip.days.map(d => simulateDay(d, trip, originOf(trip, d.index), d.index).totalTravelMinutes)
  const lunch = () => stop('Lunch', RAMPUR, 0, { category: 'food' })
  const reopen = (more: Partial<ItineraryStop>) => stop('Sangla again', SANGLA, 0, { drive: toSangla, ...more })

  it.each([
    ['an empty day sits before the recorded drive', () => [[rampur()], [], [sangla()]]],
    ['a lunch-only day sits before the recorded drive', () => [[rampur()], [lunch()], [sangla()]]],
    ['a day reopens where the last one ended, with a stale drive', () => [[rampur(), sangla()], [reopen({})]]],
    ['the reopening stop is an auto anchor', () => [[rampur(), sangla()], [reopen({ auto: true, visitMinutes: 0 })]]],
  ])('gives a public reader the crew totals when %s', (_name, days) => {
    const crew = dayTotals(makeTrip(days()))
    const reader = dayTotals(makeTrip(days(), { startLocationCoords: undefined }))
    expect(reader).toEqual(crew)
  })

  it('uses the recorded drive on a departure day that only reaches the next stop', () => {
    const trip = makeTrip([[], [rampur()]], { destinations: ['Rampur'], destinationCoords: [RAMPUR] })
    expect(dayTotals(trip)).toEqual([240, 0])
  })

  it('does not add a drive when the reader has the start point and it is the stop itself', () => {
    const trip = makeTrip([[rampur()]], { startLocationCoords: RAMPUR })
    expect(driveOf(trip)).toBe(0)
  })

  it('does not read an auto first stop with a recorded drive as the start anchor', () => {
    const trip = makeTrip([[stop('Rampur', RAMPUR, 0, { auto: true, visitMinutes: 0, drive: toRampur }), sangla()]], { startLocationCoords: undefined })
    expect(driveOf(trip)).toBe(375)
  })

  it('takes a departure drive only from the next stop, not from a later visit', () => {
    const far = { km: 300, minutes: 600, straightKm: straight(SANGLA, RAMPUR) }
    const again = () => stop('Rampur again', RAMPUR, 0, { drive: far })
    const more = { destinations: ['Rampur'], destinationCoords: [RAMPUR] }
    const trip = makeTrip([[], [stop('Rampur', RAMPUR, 0)], [sangla()], [again()]], more)
    const plain = makeTrip([[], [stop('Rampur', RAMPUR, 0)]], more)
    expect(driveOf(trip)).toBe(driveOf(plain))
  })

  it('does not repeat a very short drive when the next day reopens at that stop', () => {
    const short = { km: 14, minutes: 45, straightKm: 0 }
    const trip = makeTrip([[stop('Rampur', RAMPUR, 0)], [stop('Rampur again', RAMPUR, 0, { drive: short })]])
    expect(driveOf(trip, 1)).toBe(0)
  })

  it('ignores a malformed figure', () => {
    const plain = driveOf(makeTrip([[stop('Rampur', RAMPUR, 0)]]))
    for (const bad of [{ ...toRampur, minutes: -1 }, { ...toRampur, km: Number.NaN }, { ...toRampur, minutes: '240' }, { ...toRampur, minutes: 1e308 }, { ...toRampur, km: 1e9 }, {}, null]) {
      const trip = makeTrip([[stop('Rampur', RAMPUR, 0, { drive: bad as unknown as ItineraryStop['drive'] })]])
      expect(driveOf(trip)).toBe(plain)
    }
  })

  it('shows as a stated figure on the public row, over an older saved leg', () => {
    const trip = makeTrip([[stop('Rampur', RAMPUR, 0, { drive: toRampur, legDistanceKm: 80, legTravelMinutes: 100 })]])
    const point = buildJourney(trip, trip.days[0]).points[1]
    expect(rideLeg(point.stop, point.legIn)).toEqual({ km: 130, minutes: 240, approx: false })
  })
})

import { describe, expect, it } from 'vitest'
import { seedData } from '../src/data/seed'
import type { ItineraryDay, ItineraryStop, Trip } from '../src/data/types'
import { airportByIata } from '../src/lib/air'
import { computeTotals, legKey } from '../src/lib/engine'
import { prepareSmartDayFit, smartDayFit, type SmartDayFitInput } from '../src/lib/smartDayFit'
import type { PlaceHit } from '../src/lib/providers/hits'

const origin = { lat: 10, lng: 76 }
const cafe = { lat: 10.1, lng: 76 }
const end = { lat: 10.2, lng: 76 }
const farther = { lat: 10.3, lng: 76 }
const hit: PlaceHit = { id: 'cafe', kind: 'poi', name: 'Cafe', latitude: cafe.lat, longitude: cafe.lng }
const leg = (minutes: number) => ({ durationMinutes: minutes, distanceKm: minutes / 2 })
const roads = {
  [legKey(origin, end)]: leg(60),
  [legKey(origin, cafe)]: leg(30),
  [legKey(cafe, end)]: leg(40),
  [legKey(end, farther)]: leg(15),
  [legKey(farther, origin)]: leg(75),
  [legKey(end, origin)]: leg(60),
  [legKey(cafe, origin)]: leg(30),
}

function stop(id: string, place: typeof origin, override: Partial<ItineraryStop> = {}): ItineraryStop {
  return {
    ...place, id, title: id, locationName: id, category: 'sightseeing', status: 'confirmed',
    priority: 'nice-to-have', orderInDay: 1, visitMinutes: 30,
    entryFeeInrPerPerson: 0, transportCostInrTotal: 0, ...override,
  }
}

function day(index: number, stops: ItineraryStop[], startTime = '11:00'): ItineraryDay {
  return { id: 'day' + index, startTime, index, stops: stops.map((s, i) => ({ ...s, orderInDay: i + 1 })) }
}

const lunch = stop('lunch', cafe, { category: 'food', slotKey: 'lunch', visitMinutes: 20 })
const museum = stop('museum', end)
const pick = { stopId: 'lunch', detourMin: 10, hit }

function scenario(existing = museum, extra = lunch, start = '11:00', options: Partial<Trip> = {}): SmartDayFitInput {
  const trip: Trip = {
    ...seedData.trips[0], startDate: '2026-12-14', startLocationCoords: origin,
    destinationCoords: [], destinations: [], transportMode: 'car', fuelEconomyKmL: undefined,
    travellers: 2, budgetPerPersonInr: 50000, travelStyle: 'balanced', roundTrip: false,
    expenses: [], flights: [], fixedCommitments: [], days: [day(0, [existing], start)], ...options,
  }
  const proposedTrip = { ...trip, days: [day(0, [extra, existing], start)] }
  return { trip, proposedTrip, dayIndex: 0, picks: [{ ...pick, stopId: extra.id }], legCorrections: roads }
}

describe('Smart day feasibility against the proposed itinerary', () => {
  it('uses the changed road legs once, includes visit and buffer, and keeps the source intact', () => {
    const input = scenario()
    const original = structuredClone(input)
    const result = smartDayFit(input)
    expect(result).toMatchObject({
      ok: true, addedDriveMinutes: 10, addedMinutes: 45, addedCostInr: 45, totalCostInr: 315,
      endMin: 810, slackMinutes: 390, detourMinutes: 10, unverifiedHours: ['lunch'],
    })
    expect(result.ok && result.arrivals.get('lunch')).toBe(690)
    expect(result.ok && result.arrivals.get('museum')).toBe(765)
    expect(input).toEqual(original)
  })

  it('evaluates independent batches against the same base and charges only selected detours', () => {
    const input = scenario()
    const fit = prepareSmartDayFit({ ...input, plannedDetourMin: 25 })
    const snack = stop('snack', cafe)
    const proposedTrip = { ...input.trip, days: [day(0, [lunch, snack, museum])] }
    const picks = [pick, { stopId: snack.id, detourMin: 11 }]
    expect(fit({ proposedTrip, picks })).toEqual({ ok: false, reason: 'detour-budget' })
    expect(fit(input)).toMatchObject({ ok: true, addedMinutes: 45 })
    const within = fit({ proposedTrip, picks: [pick, { ...picks[1], detourMin: 10 }] })
    expect(within).toMatchObject({ ok: true, addedMinutes: 90, detourMinutes: 20 })
  })

  it.each([null, Number.NaN, Infinity, -1])('refuses unknown or broken detour evidence %s', detourMin => {
    const input = scenario()
    expect(smartDayFit({ ...input, picks: [{ ...pick, detourMin }] })).toEqual({ ok: false, reason: 'unknown-detour' })
    expect(smartDayFit({ ...input, plannedDetourMin: detourMin })).toEqual({ ok: false, reason: 'unknown-detour' })
  })

  it('rejects a spur whose measured driving alone exceeds the allowance', () => {
    const input = scenario()
    input.legCorrections = { ...roads, [legKey(cafe, end)]: leg(90) }
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'detour-budget' })
  })

  it('rounds up the final clock once, then derives the remaining whole minutes from it', () => {
    const input = scenario()
    input.legCorrections = { ...roads, [legKey(cafe, end)]: leg(40.2) }
    expect(smartDayFit(input)).toMatchObject({ ok: true, endMin: 811, slackMinutes: 389 })
  })

  it('allows a finish exactly at day end despite floating point noise on fractional legs', () => {
    const input = scenario(museum, stop('pause', cafe), '17:20')
    input.legCorrections = { ...roads, [legKey(origin, cafe)]: leg(30.2), [legKey(cafe, end)]: leg(39.8 + 1e-12) }
    expect(smartDayFit(input)).toMatchObject({ ok: true, endMin: 1200, slackMinutes: 0 })
    input.legCorrections[legKey(cafe, end)] = leg(39.81)
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'day-end' })
  })

  it('rejects a false shortcut when two estimates displace a measured road', () => {
    const input = scenario(museum, stop('pause', cafe))
    input.legCorrections = { [legKey(origin, end)]: leg(180) }
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'route' })
    input.legCorrections = { ...roads, [legKey(origin, end)]: leg(75) }
    expect(smartDayFit(input)).toMatchObject({ ok: true, addedDriveMinutes: -5, addedMinutes: 40 })
  })

  it('requires a measured road on both sides of a proposed shortcut', () => {
    const input = scenario(museum, stop('gallery', cafe, { visitMinutes: 60 }), '16:50')
    input.picks = [{ stopId: 'gallery', detourMin: 0 }]
    for (const estimated of [legKey(origin, cafe), legKey(cafe, end)]) {
      input.legCorrections = {
        [legKey(origin, end)]: leg(120), [legKey(origin, cafe)]: leg(20), [legKey(cafe, end)]: leg(20),
        [estimated]: { ...leg(20), estimated: true },
      }
      expect(smartDayFit(input)).toEqual({ ok: false, reason: 'route' })
    }
  })

  it('reserves only the extra detour beyond the preview drive and retains the preview clocks', () => {
    const input = scenario(museum, stop('gallery', cafe, { visitMinutes: 60 }), '16:48')
    input.picks = [{ stopId: 'gallery', detourMin: 34 }]
    // The 70-minute drive and 120 minutes of dwell leave two minutes.
    // The existing road takes 60 minutes, so another 24 minutes are needed.
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'day-end' })
    input.picks = [{ stopId: 'gallery', detourMin: 12 }]
    expect(smartDayFit(input)).toMatchObject({
      ok: true, endMin: 1198, addedDriveMinutes: 10, addedMinutes: 85, reservedMinutes: 2, slackMinutes: 0,
    })
    input.picks = [{ stopId: 'gallery', detourMin: 13 }]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'day-end' })
  })

  it('keeps the reserve before closing, boarding and the next morning', () => {
    const input = scenario()
    input.picks = [{ ...pick, detourMin: 11 }]
    input.proposedTrip.days[0].stops[0].closeTime = '11:50'
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'hours' })
    delete input.proposedTrip.days[0].stops[0].closeTime
    input.trip.fixedCommitments.push({
      id: 'ticket', type: 'train-departure', title: 'Rail', dayIndex: 0, stopId: 'museum', time: '13:30',
    })
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'commitment' })
    input.trip.fixedCommitments.pop()
    const tomorrow = day(1, [stop('sunrise', farther)], '00:01')
    input.trip.days.push(tomorrow)
    input.proposedTrip.days.push(tomorrow)
    input.trip.days[0].startTime = input.proposedTrip.days[0].startTime = '14:31'
    input.proposedTrip.days[0].stops[0].slotKey = undefined
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'rest' })
  })

  it('checks actual arrival, not an earlier independent estimate, on the second stop of a batch', () => {
    const input = scenario()
    const other = stop('other', cafe)
    input.proposedTrip.days = [day(0, [other, lunch, museum])]
    input.picks = [{ ...pick, windowMin: [690, 734] }, { stopId: 'other', detourMin: 0 }]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'window' })
    input.picks = [{ ...pick, windowMin: [690, 735] }, { stopId: 'other', detourMin: 0 }]
    expect(smartDayFit(input)).toMatchObject({ ok: true })
  })

  it('resolves Monday split hours for the full visit and allows the buffer after closing', () => {
    const input = scenario()
    const covered: PlaceHit = {
      ...hit, openTime: '06:00', closeTime: '08:00',
      hours: { basis: 'pattern', pattern: [
        { startDay: 1, startMin: 360, endMin: 480 },
        { startDay: 1, startMin: 690, endMin: 710 },
      ] },
    }
    input.picks = [{ ...pick, hit: covered }]
    expect(smartDayFit(input)).toMatchObject({ ok: true, unverifiedHours: [] })
    input.proposedTrip.days[0].stops[0].visitMinutes++
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'hours' })
  })

  it('keeps a known closing conflict when the provider has no weekday pattern', () => {
    const input = scenario(museum, { ...lunch, closeTime: '11:31' })
    input.picks = [{ ...pick, hit: { ...hit, hours: { basis: 'none' } } }]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'hours' })
  })

  it('honours an observed holiday even when the weekly pattern would fit', () => {
    const input = scenario()
    input.picks = [{ ...pick, hit: { ...hit, hours: {
      basis: 'both', pattern: [{ startDay: 1, startMin: 600, endMin: 720 }],
      observed: { dates: ['2026-12-14'], intervals: [] },
    } } }]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'hours' })
  })

  it('blocks an early arrival, and only blocks a prior hours conflict when it gets worse', () => {
    expect(smartDayFit(scenario(museum, { ...lunch, openTime: '11:31' }))).toEqual({ ok: false, reason: 'hours' })
    expect(smartDayFit(scenario({ ...museum, openTime: '13:00', closeTime: '15:00' }))).toMatchObject({ ok: true })
    expect(smartDayFit(scenario({ ...museum, openTime: '09:00', closeTime: '12:15' }))).toEqual({ ok: false, reason: 'hours' })
  })

  it('keeps a full 45-minute boarding margin and blocks an unproven trip after the station', () => {
    const booking = { id: 'ticket', type: 'train-departure' as const, title: 'Rail', dayIndex: 0,
      stopId: 'museum', time: '14:30', boardingTime: '13:29' }
    expect(smartDayFit(scenario(museum, lunch, '11:00', { fixedCommitments: [booking] })))
      .toEqual({ ok: false, reason: 'commitment' })
    const safe = scenario(museum, lunch, '11:00', { fixedCommitments: [{ ...booking, boardingTime: '13:30' }] })
    expect(smartDayFit(safe)).toMatchObject({ ok: true })
    safe.proposedTrip.days[0] = day(0, [museum, stop('shop', farther)])
    safe.picks = [{ stopId: 'shop', detourMin: 15 }]
    expect(smartDayFit(safe)).toEqual({ ok: false, reason: 'commitment' })
  })

  it('protects an unchanged station arrival even when a later stop was already on the route', () => {
    const station = stop('station', cafe, { visitMinutes: 10 })
    const gallery = stop('gallery', end, { visitMinutes: 60 })
    const destination = stop('destination', farther)
    const input = scenario(station, gallery, '09:00', { fixedCommitments: [{
      id: 'ticket', type: 'train-departure', title: 'Rail', dayIndex: 0,
      stopId: station.id, time: '11:30', boardingTime: '11:00',
    }] })
    input.trip.days = [day(0, [station, destination], '09:00')]
    input.proposedTrip.days = [day(0, [station, gallery, destination], '09:00')]
    input.picks = [{ stopId: gallery.id, detourMin: 0 }]
    input.legCorrections = {
      [legKey(origin, cafe)]: leg(15), [legKey(cafe, end)]: leg(15),
      [legKey(cafe, farther)]: leg(105), [legKey(end, farther)]: leg(90),
    }
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'commitment' })
  })

  it('requires a measured return to the station before the boarding margin', () => {
    const station = stop('station', cafe, { visitMinutes: 10 })
    const gallery = stop('gallery', end, { visitMinutes: 60 })
    const back = stop('return', cafe, { category: 'travel', visitMinutes: 0 })
    const input = scenario(station, gallery, '09:00', { fixedCommitments: [{
      id: 'ticket', type: 'train-departure', title: 'Rail', dayIndex: 0,
      stopId: station.id, time: '12:40', boardingTime: '12:10',
    }] })
    input.trip.days = [day(0, [station, back], '09:00')]
    input.proposedTrip.days = [day(0, [station, gallery, back], '09:00')]
    input.picks = [{ stopId: gallery.id, detourMin: 30 }]
    input.legCorrections = {
      [legKey(origin, cafe)]: leg(15), [legKey(cafe, end)]: leg(15), [legKey(end, cafe)]: leg(15),
    }
    const result = smartDayFit(input)
    expect(result.ok && result.arrivals.get(back.id)).toBe(685)
    input.legCorrections[legKey(end, cafe)] = { ...leg(15), estimated: true }
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'commitment' })
    input.legCorrections[legKey(end, cafe)] = leg(16)
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'commitment' })
  })

  it.each([undefined, 'breakfast', 'lunch'] as const)('protects a named lunch with slot %s', slotKey => {
    const meal = stop('meal', end, { title: 'Lunch at the lake', category: 'food', slotKey })
    const input = scenario(meal, stop('gallery', cafe, { visitMinutes: 60 }), '12:35')
    input.legCorrections = { ...roads, [legKey(origin, end)]: leg(65), [legKey(cafe, end)]: leg(35) }
    input.picks = [{ stopId: 'gallery', detourMin: 0 }]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'window' })
    input.trip.days[0].startTime = input.proposedTrip.days[0].startTime = '12:10'
    expect(smartDayFit(input)).toMatchObject({ ok: true })
  })

  it('does not assign a fixed meal window to an unnamed food stop', () => {
    const restaurant = stop('meal', end, { title: 'Garden cafe', category: 'food' })
    expect(smartDayFit(scenario(restaurant, stop('gallery', cafe, { visitMinutes: 60 }), '12:35')))
      .toMatchObject({ ok: true })
  })

  it('protects airport check-in from a visit before the flight', () => {
    const input = scenario(stop('arrival', { lat: 28.5, lng: 77.15 }), stop('pause', cafe), '11:00', {
      transportMode: 'flight',
      flights: [{ id: 'flight', fromAirport: 'COK', toAirport: 'DEL', dayIndex: 0, departAt: '13:30', arriveAt: '16:30' }],
    })
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'flight' })
  })

  it('reserves preflight detours up to the exact airport check-in deadline', () => {
    const airport = airportByIata('COK')!
    const input = scenario(stop('arrival', { lat: 28.5, lng: 77.15 }), stop('pause', cafe), '10:00', {
      transportMode: 'flight',
      flights: [{ id: 'flight', fromAirport: 'COK', toAirport: 'DEL', dayIndex: 0, departAt: '13:30', arriveAt: '16:30' }],
    })
    input.legCorrections = {
      [legKey(origin, airport)]: leg(45), [legKey(origin, cafe)]: leg(15), [legKey(cafe, airport)]: leg(30),
    }
    // The engine arrives at 11:30. Ten more minutes would miss check-in.
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'flight' })
    input.trip.days[0].startTime = input.proposedTrip.days[0].startTime = '09:50'
    expect(smartDayFit(input)).toMatchObject({ ok: true, reservedMinutes: 10 })
    input.trip.days[0].startTime = input.proposedTrip.days[0].startTime = '09:51'
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'flight' })
  })

  it('does not charge a detour after landing against an earlier check-in', () => {
    const arrival = stop('arrival', { lat: 28.5, lng: 77.15 })
    const visit = stop('pause', { lat: 28.53, lng: 77.12 })
    const input = scenario(arrival, visit, '10:00', {
      transportMode: 'flight',
      flights: [{ id: 'flight', fromAirport: 'COK', toAirport: 'DEL', dayIndex: 0, departAt: '13:30', arriveAt: '16:30' }],
    })
    const delhi = airportByIata('DEL')!
    input.legCorrections = {
      [legKey(origin, airportByIata('COK')!)]: leg(45), [legKey(delhi, arrival)]: leg(30),
      [legKey(delhi, visit)]: leg(15), [legKey(visit, arrival)]: leg(15),
    }
    expect(smartDayFit(input)).toMatchObject({ ok: true, reservedMinutes: 10 })
  })

  it('charges each traveller for entry, protects the group limit and allows equal existing overspend', () => {
    const paid = { ...lunch, entryFeeInrPerPerson: 100 }
    const input = scenario(museum, paid, '11:00', { budgetPerPersonInr: 257 })
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'budget' })
    const atLimit = scenario(museum, paid, '11:00', { budgetPerPersonInr: 257.5 })
    expect(smartDayFit(atLimit)).toMatchObject({ ok: true, totalCostInr: 515, addedCostInr: 245 })
    const over = scenario(museum, { ...lunch, ...end }, '11:00', { budgetPerPersonInr: 100 })
    expect(smartDayFit(over)).toMatchObject({ ok: true, addedCostInr: 0 })
  })

  it('protects the final departure even when the clock rolls through midnight', () => {
    const tea = stop('tea', cafe)
    expect(smartDayFit(scenario(museum, tea, '17:30'))).toEqual({ ok: false, reason: 'day-end' })
    expect(smartDayFit(scenario(museum, { ...tea, visitMinutes: 1440 }))).toEqual({ ok: false, reason: 'day-end' })
  })

  it('includes an implicit home leg exactly once on the final day', () => {
    const input = scenario(museum, lunch, '11:00', { roundTrip: true })
    expect(smartDayFit(input)).toMatchObject({
      ok: true, endMin: 870, addedMinutes: 45, totalCostInr: computeTotals(input.proposedTrip, roads).totalCostInr,
    })
    const late = scenario(museum, stop('pause', cafe), '17:00', { roundTrip: true })
    expect(smartDayFit(late)).toEqual({ ok: false, reason: 'day-end' })
  })

  it('does not recommend a stop by deleting the engine-generated destination', () => {
    const start = stop('origin', origin, { auto: true, visitMinutes: 0 })
    const input = scenario(start, stop('gallery', cafe), '11:00', { destinations: ['Town'], destinationCoords: [end] })
    input.proposedTrip.days[0] = day(0, [start, stop('gallery', cafe)])
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'route' })
  })

  it('checks the next morning even when the days are stored out of order', () => {
    const input = scenario(museum, stop('pause', cafe), '17:00')
    const tomorrow = day(1, [stop('sunrise', farther)], '02:30')
    input.trip.days.unshift(tomorrow)
    input.proposedTrip.days.unshift(tomorrow)
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'rest' })
  })

  it('includes the next day’s shorter road in the trip delta but keeps today’s finish', () => {
    const input = scenario()
    const tomorrow = day(1, [stop('breakfast', farther)])
    input.trip.days.push(tomorrow)
    input.proposedTrip.days = [day(0, [museum, stop('shop', farther)]), tomorrow]
    input.picks = [{ stopId: 'shop', detourMin: 15 }]
    expect(smartDayFit(input)).toMatchObject({
      ok: true, endMin: 825, addedDriveMinutes: 0, addedMinutes: 45, addedCostInr: 0,
    })
  })

  it('protects tomorrow’s opening hours when a new last stop changes its starting point', () => {
    const input = scenario()
    const tomorrow = day(1, [stop('sunrise', farther, { openTime: '11:10', closeTime: '12:00' })])
    input.trip.days.push(tomorrow)
    input.proposedTrip.days = [day(0, [museum, stop('shop', farther)]), tomorrow]
    input.picks = [{ stopId: 'shop', detourMin: 15 }]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'hours' })
  })

  it('protects an existing return journey even if adding a sight would erase the drive home', () => {
    const anchor = stop('base', end, { auto: true, visitMinutes: 0 })
    const input = scenario(museum, lunch, '11:00', { roundTrip: true, destinationCoords: [end], destinations: ['Town'] })
    input.trip.days.push(day(1, [anchor]))
    input.dayIndex = 1
    input.picks = [{ stopId: 'shop', detourMin: 5 }]
    input.proposedTrip.days = [input.trip.days[0], day(1, [anchor, stop('shop', cafe)])]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'route' })
  })

  it('does not schedule a long detour on a day where the party has reached its driving limit', () => {
    const input = scenario(museum, stop('pause', cafe), '06:00', {
      travelStyle: 'relaxed', transportMode: 'motorcycle', hasVulnerable: true, driverCount: 1,
    })
    input.legCorrections = {
      [legKey(origin, end)]: leg(350),
      [legKey(origin, cafe)]: leg(180),
      [legKey(cafe, end)]: leg(195),
    }
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'drive-limit' })
  })

  it('ignores a rejected stop but excludes a seventh actual activity', () => {
    const input = scenario()
    const extras = Array.from({ length: 5 }, (_, i) => stop('museum-' + i, end, { visitMinutes: 5 }))
    input.trip.days = [day(0, [museum, ...extras])]
    input.proposedTrip.days = [day(0, [lunch, museum, ...extras])]
    expect(smartDayFit(input)).toEqual({ ok: false, reason: 'density' })
    input.trip.days[0].stops[1].status = 'rejected'
    input.proposedTrip.days[0].stops[2].status = 'rejected'
    expect(smartDayFit(input)).toMatchObject({ ok: true })
  })

  it('rejects pending coordinates and invalid stop costs', () => {
    expect(smartDayFit(scenario(museum, { ...lunch, lat: 0, lng: 0 }))).toEqual({ ok: false, reason: 'invalid' })
    expect(smartDayFit(scenario(museum, { ...lunch, entryFeeInrPerPerson: NaN }))).toEqual({ ok: false, reason: 'invalid' })
  })
})

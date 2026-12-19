import type { FixedCommitment, ItineraryDay, Trip } from '../data/types'
import {
  AIRPORT_CHECKIN_MIN, buildJourney, coLocates, computeTotals, flightForDay, getAssumptions, hmToMinutes, legKey, visitHours,
  type LegEstimate,
} from './engine'
import { dayDetourBudgetForDay } from './detourBudget'
import { namedMealOf } from './daySlots'
import { visitDateForDay } from './hoursContext'
import type { PlaceHit } from './providers/hits'
import { savedVisitHours, scheduledOpeningVerdict } from './hours'
import { BREAKFAST_WINDOW, DINNER_WINDOW, LUNCH_WINDOW, wheelCapHoursForParty } from './ridePlan'
import { validHM } from './timefmt'

export interface SmartDayFitPick {
  /** ID allocated by the writer for this proposed stop. */
  stopId: string
  /** Slot windows constrain arrival. Venue hours must cover the entire visit. */
  windowMin?: readonly [number, number] | null
  /** Round trip to the place, already in minutes. */
  detourMin: number | null
  hit?: PlaceHit
}

export interface SmartDayFitInput {
  trip: Trip
  dayIndex: number
  legCorrections?: Record<string, LegEstimate>
  /** Earlier planned detours on this day. Null means the amount is unknown. */
  plannedDetourMin?: number | null
  proposedTrip: Trip
  picks: readonly SmartDayFitPick[]
}

export type SmartDayFitReason =
  | 'invalid' | 'unknown-detour' | 'detour-budget' | 'day-end' | 'rest'
  | 'drive-limit' | 'route' | 'hours' | 'window' | 'commitment' | 'flight'
  | 'density' | 'budget'

export type SmartDayFitResult =
  | { ok: false; reason: SmartDayFitReason }
  | {
    ok: true
    /** Whole-trip change, including affected adjacent days and the ride home. */
    addedMinutes: number
    addedDriveMinutes: number
    /** Whole-group estimate across the trip. Unpriced meals and fees are excluded. */
    addedCostInr: number
    totalCostInr: number
    slackMinutes: number
    /** Estimated detours for new picks only. */
    detourMinutes: number
    /** Extra time held out of slack, beyond the drive in the preview. */
    reservedMinutes: number
    endMin: number
    arrivals: ReadonlyMap<string, number>
    unverifiedHours: readonly string[]
  }

type Baseline = Omit<SmartDayFitInput, 'proposedTrip' | 'picks'>
type Proposal = Pick<SmartDayFitInput, 'proposedTrip' | 'picks'>

// Match the engine's thin connection and short night warning thresholds.
const CONNECTION_MIN = 45
const NIGHT_REST_MIN = 7 * 60
// Summing fractional legs in a different order can add a few trillionths
// of a minute. Drop only that noise before applying a limit or rounding up.
const TIME_EPSILON = 1e-8

function schedule(trip: Trip, day: ItineraryDay, corrections?: Record<string, LegEstimate>) {
  const journey = buildJourney(trip, day, corrections)
  const start = hmToMinutes(journey.startTime) + (journey.startDayOffset ?? 0) * 1440
  // Walk the engine's resolved points. Clock labels wrap at midnight, even on
  // a journey longer than 24 hours. Dwell already includes each stop's buffer.
  let cursor = start
  const arrivals = new Map<string, number>()
  let flightDeparture: number | undefined
  for (const point of journey.points) {
    if (point.legIn?.kind === 'air') flightDeparture = cursor
    cursor += point.legIn?.durationMinutes ?? 0
    arrivals.set(point.stop.id, Math.round(cursor))
    cursor += point.dwellMinutes
  }
  return { day, journey, arrivals, start, flightDeparture, end: cursor, drive: journey.driveMinutes }
}

type Schedule = ReturnType<typeof schedule>

function tripSchedule(trip: Trip, corrections?: Record<string, LegEstimate>) {
  const days = [...trip.days].sort((a, b) => a.index - b.index).map(day => schedule(trip, day, corrections))
  const totals = computeTotals(trip, corrections)
  // On a round trip computeTotals can own an implicit ride home. Use the
  // residual so a return already included in a journey costs no extra time.
  const last = days[days.length - 1]
  if (last) {
    const implicit = Math.max(0, totals.totalTravelMinutes - days.reduce((sum, d) => sum + d.drive, 0))
    last.drive += implicit
    last.end += implicit
  }
  return {
    days, totalCostInr: totals.totalCostInr, totalDrive: totals.totalTravelMinutes,
    totalMinutes: totals.totalTravelMinutes + days.reduce((sum, d) => sum + d.journey.dwellMinutes, 0),
  }
}

function clock(hm?: string) {
  const valid = typeof hm === 'string' ? validHM(hm.trim().padStart(5, '0')) : undefined
  return valid ? hmToMinutes(valid) : undefined
}

function mealWindow(key: string | undefined) {
  if (key === 'breakfast') return BREAKFAST_WINDOW
  if (key === 'lunch') return LUNCH_WINDOW
  if (key === 'dinner') return DINNER_WINDOW
}

function missesWindow(min: number, window: readonly [number, number]) {
  return Math.max(0, window[0] - min, min - window[1])
}

// An arrival alone cannot prove that the traveller stays for boarding.
// The road must end at the station, or a booked flight must take over.
function protectsDeparture(
  trip: Trip, fixed: FixedCommitment, deadline: number, before: Schedule, after: Schedule,
  delays: ReadonlyMap<string, number>, corrections?: Record<string, LegEstimate>,
) {
  const points = after.journey.points
  const at = points.findIndex(p => p.stop.id === fixed.stopId)
  const onward = points[at + 1]?.legIn
  if (fixed.type === 'flight-departure' && onward?.kind === 'air' &&
    trip.flights?.some(f => f.id === onward.flightId && clock(f.departAt) === clock(fixed.time)) &&
    after.flightDeparture === clock(fixed.time)) return true
  // An implicit ride home also takes the traveller away from the station.
  if (after.drive > after.journey.driveMinutes + TIME_EPSILON) return false
  if (at === points.length - 1) return true

  // A return must be a real stop already on the itinerary, at the same pin.
  // A nearby attraction or a new suggestion cannot stand in for the station.
  const station = points[at]
  const last = points[points.length - 1]
  if (last.synthesized || !before.arrivals.has(last.stop.id) ||
    station.lat !== last.lat || station.lng !== last.lng) return false
  const arrival = after.arrivals.get(last.stop.id)
  if (arrival == null || arrival + (delays.get(last.stop.id) ?? 0) > deadline - CONNECTION_MIN) return false
  for (let i = at + 1; i < points.length; i++) {
    const leg = corrections?.[legKey(points[i - 1], points[i])]
    if (!leg || leg.estimated || points[i].legIn?.kind === 'air') return false
  }
  return true
}

function checkExisting(
  trip: Trip, before: Schedule, after: Schedule, delays?: ReadonlyMap<string, number>,
  corrections?: Record<string, LegEstimate>,
): SmartDayFitReason | null {
  const oldEnd = before.journey.points[before.journey.points.length - 1]
  const newEnd = after.journey.points[after.journey.points.length - 1]
  // A new non-halt may suppress an engine-generated destination. A shorter
  // plan that no longer gets home or reaches the next base is not a saving.
  if (oldEnd.kind === 'destination' && !coLocates(oldEnd, newEnd)) return 'route'
  if (before.flightDeparture != null && after.flightDeparture == null) return 'flight'
  if (after.journey.flightWarnings?.length && (!before.journey.flightWarnings?.length ||
    (after.flightDeparture ?? Infinity) > (before.flightDeparture ?? -Infinity))) return 'flight'
  if (after.flightDeparture != null && delays?.size) {
    const departure = clock(flightForDay(trip, after.day.index)?.departAt)
    const points = after.journey.points
    const checkIn = points[points.findIndex(p => p.legIn?.kind === 'air') - 1]
    const delay = delays.get(checkIn.stop.id) ?? 0
    if (departure != null && delay > 0) {
      // At an airport stop, the engine folds the wait for takeoff into dwell.
      // Count the visit and buffer before check-in, then only detours so far.
      const visit = checkIn.kind === 'visit' || checkIn.kind === 'halt'
        ? checkIn.stop.visitMinutes + getAssumptions(trip).bufferMinutesPerStop : 0
      const arrival = after.arrivals.get(checkIn.stop.id)
      if (arrival == null || arrival + visit + delay > departure - AIRPORT_CHECKIN_MIN) return 'flight'
    }
  }
  for (const stop of before.day.stops) {
    if (stop.status === 'rejected') continue
    const oldMin = before.arrivals.get(stop.id)
    const min = after.arrivals.get(stop.id)
    if (oldMin == null || min == null) return 'invalid'
    const delay = delays?.get(stop.id) ?? 0
    if (min === oldMin && !delay) continue
    const current = savedVisitHours(stop, trip.startDate, after.day.index, min, stop.visitMinutes + delay)
    if (current?.state === 'closed') {
      const prior = savedVisitHours(stop, trip.startDate, before.day.index, oldMin)
      if (prior?.state !== 'closed' || (current.missMin ?? Infinity) > (prior.missMin ?? Infinity)) return 'hours'
    } else if (!current) {
      const was = visitHours(oldMin, stop.visitMinutes, stop.openTime, stop.closeTime)
      const now = visitHours(min, stop.visitMinutes + delay, stop.openTime, stop.closeTime)
      if (now.early > was.early || now.late > was.late) return 'hours'
    }
    // A named meal takes precedence over a stale slot. A restaurant name
    // alone carries no commitment to eat a particular meal there.
    const window = mealWindow(namedMealOf(stop) ?? stop.slotKey)
    if (window && Math.max(missesWindow(min, window), missesWindow(min + delay, window)) >
      missesWindow(oldMin, window)) return 'window'
  }
  for (const fixed of trip.fixedCommitments) {
    if (fixed.dayIndex !== before.day.index || fixed.type === 'hotel-checkin') continue
    const deadline = clock(fixed.boardingTime) ?? clock(fixed.time)
    const oldMin = fixed.stopId && before.arrivals.get(fixed.stopId)
    const min = fixed.stopId && after.arrivals.get(fixed.stopId)
    if (!fixed.stopId || deadline == null || typeof oldMin !== 'number' || typeof min !== 'number') {
      // No location means there is no proof that a changed schedule can
      // still make the booking. Never use the last stop as a proxy.
      if (Math.abs(after.end - before.end) > TIME_EPSILON || after.day.stops.length !== before.day.stops.length) return 'commitment'
      continue
    }
    const latest = min + (delays?.get(fixed.stopId) ?? 0)
    if (latest > oldMin && deadline - latest < CONNECTION_MIN) return 'commitment'

    const departure = fixed.type === 'train-departure' || fixed.type === 'flight-departure' || fixed.boardingTime
    if (departure && delays && !protectsDeparture(trip, fixed, deadline, before, after, delays, corrections)) return 'commitment'
  }
  return null
}

function finiteNonnegative(value: number | null): value is number {
  return value != null && Number.isFinite(value) && value >= 0
}

function failure(reason: SmartDayFitReason): SmartDayFitResult {
  return { ok: false, reason }
}

/** Prepare one immutable base schedule for a bounded search over proposals. */
export function prepareSmartDayFit({
  trip, dayIndex, legCorrections, plannedDetourMin = 0,
}: Baseline): (proposal: Proposal) => SmartDayFitResult {
  const original = tripSchedule(trip, legCorrections)
  const target = original.days.findIndex(d => d.day.index === dayIndex)
  const limit = hmToMinutes(getAssumptions(trip).dayEnd)
  const date = visitDateForDay(trip.startDate, dayIndex)
  const budget = dayDetourBudgetForDay(trip, dayIndex)
  const hours = wheelCapHoursForParty({ ...trip, driverCount: Math.min(trip.driverCount ?? 1, trip.travellers) })
  const wheelLimit = hours == null ? Infinity : hours * 60

  return ({ proposedTrip, picks }) => {
    if (target < 0 || trip.id !== proposedTrip.id || !picks.length ||
      proposedTrip.days.length !== trip.days.length ||
      new Set(picks.map(p => p.stopId)).size !== picks.length) return failure('invalid')
    if (!finiteNonnegative(plannedDetourMin)) return failure('unknown-detour')
    let detourMinutes = 0
    for (const pick of picks) {
      if (!finiteNonnegative(pick.detourMin)) return failure('unknown-detour')
      detourMinutes += pick.detourMin
    }
    if (plannedDetourMin + detourMinutes > budget + TIME_EPSILON) return failure('detour-budget')
    const base = original.days[target]
    const stops = proposedTrip.days.find(d => d.index === dayIndex)?.stops
    if (!stops || stops.length !== base.day.stops.length + picks.length ||
      stops.some(s => s.status !== 'rejected' && (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)))) return failure('invalid')
    const proposed = tripSchedule(proposedTrip, legCorrections)
    const day = proposed.days[target]
    const dayDriveChange = day.drive - base.drive
    // The preview must keep the engine's actual totals and clocks. Reserve
    // only the detour that those legs do not cover. At each stop, allow for
    // the delay caused by detours up to that point, never by later visits.
    const reserve = Math.max(0, detourMinutes - Math.max(0, dayDriveChange))
    const delays = new Map<string, number>()
    let cumulative = 0
    if (reserve > TIME_EPSILON) {
      for (const point of day.journey.points) {
        cumulative += picks.find(p => p.stopId === point.stop.id)?.detourMin ?? 0
        delays.set(point.stop.id, Math.ceil(Math.min(cumulative, reserve) - TIME_EPSILON))
      }
    }
    const unverifiedHours: string[] = []
    for (const { stopId, windowMin, hit } of picks) {
      const stop = stops.find(s => s.id === stopId)
      const min = day.arrivals.get(stopId)
      if (!stop || stop.auto || base.arrivals.has(stopId) || min == null || min < 0 ||
        !finiteNonnegative(stop.visitMinutes) || !stop.visitMinutes ||
        Math.abs(stop.lat) > 90 || Math.abs(stop.lng) > 180 ||
        (stop.lat === 0 && stop.lng === 0) || !finiteNonnegative(stop.entryFeeInrPerPerson) ||
        !finiteNonnegative(stop.transportCostInrTotal)) return failure('invalid')
      const window = windowMin ?? mealWindow(stop.slotKey)
      const delay = delays.get(stopId) ?? 0
      if (window && (!window.every(Number.isFinite) || missesWindow(min, window) ||
        missesWindow(min + delay, window))) return failure('window')
      const duration = stop.visitMinutes + delay
      const provider = hit?.hours && hit.hours.basis !== 'none'
        ? scheduledOpeningVerdict(hit.hours, date, min, duration)
        : savedVisitHours(stop, trip.startDate, dayIndex, min, duration)
      if (provider) {
        if (provider.state === 'closed') return failure('hours')
        if (provider.state === 'unknown') unverifiedHours.push(stopId)
      } else {
        const result = visitHours(min, duration, hit?.openTime || stop.openTime, hit?.closeTime || stop.closeTime)
        if (result.early || result.late) return failure('hours')
        if (!result.known || hit?.hours?.basis === 'none') unverifiedHours.push(stopId)
      }
    }
    // Count the same timeline rows as the engine's over-packed warning.
    const activities = day.journey.points.filter(p =>
      (!p.synthesized || p.kind !== 'start') && !p.stop.id.startsWith('journey_air_'))
    if (activities.length > 6) return failure('density')

    // A new endpoint can change the first leg of the next day.
    // A new first stop can also change the previous day's destination.
    for (const [i, after] of proposed.days.entries()) {
      const before = original.days[i]
      if (before.day.id !== after.day.id || before.day.index !== after.day.index ||
        !finiteNonnegative(after.drive) || !Number.isFinite(after.end) ||
        !Number.isFinite(before.end) || clock(after.journey.startTime) == null) return failure('invalid')
      const extra = i === target ? reserve : 0
      const reason = checkExisting(trip, before, after, i === target ? delays : undefined, legCorrections)
      if (reason) return failure(reason)
      if (after.end + extra > Math.max(before.end, limit) + TIME_EPSILON) return failure('day-end')
      if (after.drive + extra > Math.max(before.drive, wheelLimit) + TIME_EPSILON) return failure('drive-limit')
      if (i > 0) {
        const prior = proposed.days[i - 1]
        const gap = (after.day.index - prior.day.index) * 1440
        const oldRest = gap + before.start - original.days[i - 1].end
        const rest = gap + after.start - prior.end - (i - 1 === target ? reserve : 0)
        if (rest < Math.min(oldRest, NIGHT_REST_MIN) - TIME_EPSILON) return failure('rest')
      }
    }
    const addedDriveMinutes = proposed.totalDrive - original.totalDrive
    // A new stop can replace a winding measured road with two faster
    // straight-line estimates. Do not count that as time freed for a visit.
    if (Math.min(addedDriveMinutes, dayDriveChange) < -TIME_EPSILON && picks.some(({ stopId }) => {
      const points = day.journey.points
      const idx = points.findIndex(point => point.stop.id === stopId)
      return [idx, idx + 1].some(i => {
        if (i <= 0 || !points[i]?.legIn || points[i].legIn?.kind === 'air') return false
        const correction = legCorrections?.[legKey(points[i - 1], points[i])]
        return correction ? correction.estimated === true : !!points[i].legIn?.durationMinutes
      })
    })) return failure('route')
    // Keep the day's allowance even if a shorter drive tomorrow cancels
    // some of today's added travel in the trip-wide total.
    if (plannedDetourMin + Math.max(dayDriveChange, addedDriveMinutes) > budget + TIME_EPSILON) return failure('detour-budget')
    const totalCostInr = proposed.totalCostInr
    const groupLimit = trip.budgetPerPersonInr * trip.travellers
    if (!Number.isFinite(totalCostInr) || !Number.isFinite(original.totalCostInr) ||
      !finiteNonnegative(groupLimit) || trip.travellers < 1) return failure('invalid')
    if (groupLimit > 0 && totalCostInr > Math.max(original.totalCostInr, groupLimit)) return failure('budget')

    const endMin = Math.ceil(day.end - TIME_EPSILON)
    const safeEnd = Math.ceil(day.end + reserve - TIME_EPSILON)
    return {
      ok: true, addedMinutes: Math.round(proposed.totalMinutes - original.totalMinutes), addedDriveMinutes: Math.round(addedDriveMinutes),
      totalCostInr, addedCostInr: totalCostInr - original.totalCostInr, detourMinutes,
      slackMinutes: Math.max(0, limit - safeEnd), endMin, reservedMinutes: safeEnd - endMin,
      arrivals: day.arrivals, unverifiedHours,
    }
  }
}

export function smartDayFit(input: SmartDayFitInput): SmartDayFitResult {
  return prepareSmartDayFit(input)(input)
}

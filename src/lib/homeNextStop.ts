// ============ Native Home: live-trip next stop (row 27b) ============
// Pure selection of the next stop on a live trip from the engine's day
// schedules (today + tomorrow). Never invents a time or a drive duration:
// missing clocks are skipped and zero/unmeasured legs omit drive minutes.
import type { ItineraryStop, Trip } from '../data/types'
import { hmToMinutes, originOf, simulateDay, type DaySchedule } from './engine'
import { validHM } from './timefmt'
import { countdownText } from './tripsPage'

export interface NextStop {
  stop: ItineraryStop
  /** Planned arrival clock ("HH:MM", 24h) from the engine schedule. */
  plannedTime: string
  /** Drive minutes from the previous stop or day origin, or null when unmeasured. */
  driveMinutes: number | null
  /** True when today's stops have all passed and this is tomorrow's first stop. */
  tomorrow: boolean
}

export interface LiveScheduleInput {
  today?: DaySchedule | null
  tomorrow?: DaySchedule | null
}

function stopLabel(stop: ItineraryStop | undefined): string {
  if (!stop) return ''
  return (stop.title || stop.locationName || '').trim()
}

function firstMatch(
  schedule: DaySchedule | null | undefined,
  minExclusive: number | null,
  tomorrow: boolean,
): NextStop | null {
  if (!schedule) return null
  for (let i = 0; i < schedule.activeStops.length; i++) {
    const stop = schedule.activeStops[i]
    if (!stop || stop.auto === true || stop.status === 'rejected') continue
    if (!stopLabel(stop)) continue
    const plannedTime = validHM(schedule.arrivalTimes[i])
    if (!plannedTime) continue
    if (minExclusive !== null && hmToMinutes(plannedTime) <= minExclusive) continue
    const leg = schedule.legs[i]
    const rawDrive = leg?.durationMinutes
    const rounded = typeof rawDrive === 'number' && Number.isFinite(rawDrive) ? Math.round(rawDrive) : 0
    const driveMinutes = rounded > 0 ? rounded : null
    return { stop, plannedTime, driveMinutes, tomorrow }
  }
  return null
}

/**
 * Pick the next stop from today's and tomorrow's engine schedules:
 *  - Before the first stop: today's first stop.
 *  - Between stops: first stop whose planned arrival is later than `now`.
 *  - After today's last stop: tomorrow's first stop (`tomorrow: true`).
 *  - Last day after last stop, or empty schedule: `null`.
 */
export function nextStop(
  schedule: LiveScheduleInput | DaySchedule | null | undefined,
  now: Date,
): NextStop | null {
  if (!schedule) return null
  const { today, tomorrow } = 'activeStops' in schedule
    ? { today: schedule, tomorrow: null }
    : schedule
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const todayNext = firstMatch(today, nowMinutes, false)
  if (todayNext) return todayNext
  return firstMatch(tomorrow, null, true)
}

/**
 * Derive today's and tomorrow's engine schedules for a live trip and pick the
 * next stop. Returns `null` when `now` is outside the trip's live day range
 * or no schedule stop applies.
 */
export function liveTripNextStop(trip: Trip, now: Date = new Date()): NextStop | null {
  const countdown = countdownText({ ...trip, endDate: trip.endDate || trip.startDate }, now)
  const dayNumber = Number(/^Day (\d+)/.exec(countdown ?? '')?.[1])
  if (!Number.isInteger(dayNumber) || dayNumber < 1) return null
  const todayIndex = dayNumber - 1
  const todayDay = trip.days.find(item => item.index === todayIndex)
  const tomorrowDay = trip.days.find(item => item.index === todayIndex + 1)
  const todaySchedule = todayDay
    ? simulateDay(todayDay, trip, originOf(trip, todayDay.index), todayDay.index)
    : null
  const tomorrowSchedule = tomorrowDay
    ? simulateDay(tomorrowDay, trip, originOf(trip, tomorrowDay.index), tomorrowDay.index)
    : null
  return nextStop({ today: todaySchedule, tomorrow: tomorrowSchedule }, now)
}

import type { ItineraryStop } from '../data/types'
import { isoAddDays, visitDateForDay } from './visitDate'
import type { PlaceHit } from './providers/hits'
import { openingVerdict, weekdayOfISO, type HoursVerdict, type OpeningInterval, type PlaceHours } from './openingIntervals'

/** The writer keeps a copy of the provider schedule and its original clocks.
 * A traveller can change or clear either clock in the existing stop editor. */
export function suggestedHours(hit: Pick<PlaceHit, 'hours' | 'openTime' | 'closeTime'>) {
  const clocks = { openTime: hit.openTime ?? '', closeTime: hit.closeTime ?? '' }
  if (!hit.hours || hit.hours.basis === 'none') return clocks
  return { ...clocks, hours: structuredClone(hit.hours), hoursClocks: clocks }
}

/** Journey minutes can run past midnight. Select dated observations using
 * the arrival date and let openingVerdict check the previous evening too. */
export function scheduledOpeningVerdict(
  hours: PlaceHours, date: string | null, arrivalMin: number, duration: number,
  onMatch?: (interval: OpeningInterval) => void,
): HoursVerdict {
  const offset = Math.floor(arrivalMin / 1440)
  return openingVerdict(hours, date && offset ? isoAddDays(date, offset) : date,
    arrivalMin - offset * 1440, duration, onMatch)
}

// The trip JSON can come from an older client or a shared import. An invalid
// interval must not turn the rest of its weekday into a known closure.
function validIntervals(intervals: OpeningInterval[]): boolean {
  return Array.isArray(intervals) && intervals.every(iv => iv &&
    Number.isInteger(iv.startDay) && iv.startDay >= 0 && iv.startDay <= 6 &&
    Number.isInteger(iv.startMin) && iv.startMin >= 0 && iv.startMin < 1440 &&
    (iv.endMin === null || (Number.isInteger(iv.endMin) && iv.endMin > iv.startMin && iv.endMin <= 7 * 1440)))
}

function validSchedule(hours: PlaceHours): boolean {
  const { pattern, observed, uncertainDays, basis } = hours
  if (basis !== 'pattern' && basis !== 'observed' && basis !== 'both') return false
  if (basis === 'observed' ? pattern != null : !pattern || !validIntervals(pattern)) return false
  if (basis === 'pattern' ? observed != null : !observed || !validIntervals(observed.intervals)) return false
  const dates = observed?.dates
  if (dates != null && (!Array.isArray(dates) || !dates.every((date, i) =>
    typeof date === 'string' && weekdayOfISO(date) != null && (!i || date >= dates[i - 1])))) return false
  return [uncertainDays, hours.closedDays].every(days => days == null || (Array.isArray(days) &&
    days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)))
}

/** Undefined delegates to the legacy clocks. An unknown verdict means the
 * saved schedule cannot answer for this date. Do not reuse another shift. */
export function savedVisitHours(
  stop: Pick<ItineraryStop, 'hours' | 'hoursClocks' | 'openTime' | 'closeTime' | 'visitMinutes'>,
  startDate: string | null | undefined, dayIndex: number, arrivalMin: number, duration = stop.visitMinutes,
): HoursVerdict | undefined {
  const { hours, hoursClocks } = stop
  if (!hours || hours.basis === 'none') return
  if (hoursClocks && ((stop.openTime ?? '') !== hoursClocks.openTime ||
      (stop.closeTime ?? '') !== hoursClocks.closeTime)) return
  if (!validSchedule(hours)) return { state: 'unknown', reason: 'incomplete saved opening hours' }
  return scheduledOpeningVerdict(hours, visitDateForDay(startDate, dayIndex), arrivalMin, duration)
}

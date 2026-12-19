// Adapt provider periods here. The planner and calculator share the pure interval model.
import { isoOfYMD, type OpeningInterval, type PlaceHours, type Weekday } from '../openingIntervals'
export { localISODate, openingVerdict, weekdayOfISO, type HoursVerdict, type OpeningInterval, type PlaceHours, type Weekday } from '../openingIntervals'

/** Provider-neutral raw period shape (structurally Google's OpeningHours.periods). */
export interface RawHoursPeriod {
  open?: {
    day?: number
    hour?: number
    minute?: number
    date?: { year?: number; month?: number; day?: number }
  }
  close?: { day?: number; hour?: number; minute?: number }
}

const MINUTES_PER_DAY = 1440

/**
 * Adapt raw provider periods into intervals (repair R2, progress review P2):
 * periods that fail validation are never guessed into intervals, and their
 * weekday is no longer silently readable as a closure.失败的归属:
 *  - a bad period whose weekday IS recoverable → that weekday is reported in
 *    `uncertain` (localized uncertainty);
 *  - a bad period with NO recoverable weekday (or no open at all) → `uncertain`
 *    is null, which the caller treats as "every weekday uncertain";
 *  - no bad periods at all → `uncertain` is [] (empty = fully trustworthy).
 * Returns intervals = undefined when no period survives.
 */
function intervalsFromPeriods(periods: RawHoursPeriod[] | undefined): { intervals: OpeningInterval[] | undefined; uncertain: Weekday[] } {
  if (!periods || periods.length === 0) return { intervals: undefined, uncertain: [] }
  const out: OpeningInterval[] = []
  const uncertainDays = new Set<Weekday>()
  let unattributableFailure = false
  const fail = (day: number | undefined | null): void => {
    if (day != null && Number.isInteger(day) && day >= 0 && day <= 6) uncertainDays.add(day as Weekday)
    else unattributableFailure = true
  }
  // absent-vs-zero guards (recheck P1): hour 0 is a VALID 00:00 time — `!hour`
  // would reject it. Only absent/non-integer/out-of-range values fail.
  const validHour = (h: number | undefined | null): h is number =>
    h != null && Number.isInteger(h) && h >= 0 && h <= 23
  for (const p of periods) {
    const open = p.open
    if (!open) { unattributableFailure = true; continue }
    const dayKnown = open.day != null && Number.isInteger(open.day) && open.day >= 0 && open.day <= 6
    if (!validHour(open.hour)) {
      fail(dayKnown ? open.day : null)
      continue
    }
    if (!dayKnown) { unattributableFailure = true; continue }
    const startDay = open.day as Weekday
    const openMinute = open.minute ?? 0
    if (!Number.isInteger(openMinute) || openMinute < 0 || openMinute > 59) {
      fail(startDay)
      continue
    }
    const startMin = open.hour * 60 + openMinute
    if (p.close == null) {
      // open-ended period (24/7 style) — no close time is stated, none invented
      out.push({ startDay, startMin, endMin: null })
      continue
    }
    const close = p.close
    if (!validHour(close.hour)) {
      fail(startDay)
      continue
    }
    const closeDay = close.day as Weekday | undefined
    const closeMinute = close.minute ?? 0
    if (!Number.isInteger(closeMinute) || closeMinute < 0 || closeMinute > 59) {
      fail(startDay)
      continue
    }
    const dayOffset = closeDay == null ? 0 : (((closeDay - startDay) % 7) + 7) % 7
    if (!Number.isInteger(dayOffset) || dayOffset < 0 || dayOffset > 6) {
      fail(startDay)
      continue
    }
    const endMin = dayOffset * MINUTES_PER_DAY + close.hour * 60 + closeMinute
    if (endMin <= startMin) {
      // Zero-length or malformed — the weekday's data is bad, not absent.
      fail(startDay)
      continue
    }
    out.push({ startDay: open.day as Weekday, startMin, endMin })
  }
  // null equivalent → all seven weekdays (caller cannot localize the damage)
  const uncertain = unattributableFailure ? ([0, 1, 2, 3, 4, 5, 6] as Weekday[]) : [...uncertainDays]
  return { intervals: out.length > 0 ? out : undefined, uncertain }
}

/**
 * Build PlaceHours from Google's two opening-hours sources. Preference for
 * verdicts is resolved inside openingVerdict: a dated observation wins for the
 * dates it covers, the weekly pattern answers everything else.
 *
 * Repair R2 (progress review P2): weekdays with malformed (attributable but
 * unparseable) periods are carried in `uncertainDays` — a valid Monday plus a
 * malformed Tuesday leaves Tuesday UNKNOWN instead of fabricating a confirmed
 * closure. A failure whose weekday cannot even be attributed taints every
 * weekday. Genuine complete-pattern closures still work (all periods parsed).
 */
export function placeHoursFromPeriods(
  regular: RawHoursPeriod[] | undefined,
  current: RawHoursPeriod[] | undefined,
  fetchedOn: string,
): PlaceHours | undefined {
  const parsedPattern = intervalsFromPeriods(regular)
  const parsedObserved = intervalsFromPeriods(current)
  const pattern = parsedPattern.intervals
  const observedIntervals = parsedObserved.intervals
  const uncertainDays = new Set<Weekday>([...parsedPattern.uncertain, ...parsedObserved.uncertain])
  let observedDates: string[] | undefined
  if (observedIntervals && current) {
    const dates = new Set<string>()
    for (const p of current) {
      const d = p.open?.date
      if (!d) continue
      const iso = isoOfYMD(d)
      if (iso) dates.add(iso)
    }
    if (dates.size > 0) observedDates = [...dates].sort()
  }
  if (!pattern && !observedIntervals) return undefined
  const basis: PlaceHours['basis'] = pattern && observedIntervals ? 'both' : pattern ? 'pattern' : 'observed'
  return {
    ...(pattern ? { pattern } : {}),
    ...(observedIntervals ? { observed: { intervals: observedIntervals, ...(observedDates ? { dates: observedDates } : {}) } } : {}),
    ...(uncertainDays.size > 0 ? { uncertainDays: [...uncertainDays].sort() as Weekday[] } : {}),
    basis,
    fetchedOn,
  }
}

// ============ The stop row's facts (pure) ============
// What a stop card and a travel row state, decided here so the rules can be
// pinned without a browser. A fact that is the default, or that the surface
// already says, is left out; a fact that differs from the norm is shown.

import { durationLabel } from '../../../lib/routeIq'
import { moveActive, type ListboxMove } from '../../../lib/listbox'

/**
 * A stop's time at the place: its visit, then the buffer the schedule adds after
 * it (`assumptions.bufferMinutesPerStop`). A visit of zero states no visit, so
 * only the buffer shows, because the schedule still holds those minutes. A
 * waypoint takes no buffer, so the caller passes zero for it. Null when neither
 * part is set.
 */
export function stopTimeFact(visitMinutes: number, bufferMinutes: number): string | null {
  const visit = visitMinutes > 0 ? durationLabel(visitMinutes) : null
  const buffer = bufferMinutes > 0 ? `${durationLabel(bufferMinutes)} buffer` : null
  if (visit && buffer) return `${visit} + ${buffer}`
  return visit ?? buffer
}

/** The stop fields the chip rules read. */
export interface DayStopFact {
  id: string
  priority: string
  status: string
  auto?: boolean
}

/** A planned stop is a stored stop the day keeps: not an anchor, not rejected. */
const isPlanned = (stop: DayStopFact) => stop.auto !== true && stop.status !== 'rejected'

/**
 * The "Must do" chip shows only when the day also has a planned stop that is
 * not must-do. If every planned stop is must-do, the label separates nothing.
 */
export function mustDoChipShown(stop: DayStopFact, dayStops: readonly DayStopFact[]): boolean {
  if (stop.priority !== 'must-do' || !isPlanned(stop)) return false
  return dayStops.some(other => other.id !== stop.id && isPlanned(other) && other.priority !== 'must-do')
}

/** A stop that is confirmed is the default, so it carries no status chip. Every
 *  other status keeps its chip. */
export function statusChipShown(status: string): boolean {
  return status !== 'confirmed'
}

const plainTitle = (title: string) => title.replace(/ \((start|end)\)$/, '').trim()

/**
 * A travel row names where the leg starts. The first leg of the day always does.
 * A later leg names its origin only when that origin is not the row above it,
 * which happens when a rejected row sits between the two stops.
 */
export function legOriginShown(input: { firstOfDay: boolean; origin: string; rowAbove: string | null }): boolean {
  if (input.firstOfDay || input.rowAbove == null) return true
  return plainTitle(input.origin) !== plainTitle(input.rowAbove)
}

/** A travel row names its mode only when the leg's mode differs from the trip's. */
export function legModeShown(legMode: string, tripMode: string): boolean {
  return legMode !== tripMode
}

/** The mode whose glyph a travel row draws. A rental car is still a car on the
 *  road, and its own key glyph names the booking, so the row draws the car. */
export function legGlyphMode(mode: string): string {
  return mode === 'rental' ? 'car' : mode
}

/** Move earlier and move later are disabled at the two ends of the day. */
export function moveEarlierLaterState(index: number, count: number): { earlierDisabled: boolean; laterDisabled: boolean } {
  return { earlierDisabled: index <= 0, laterDisabled: index >= count - 1 }
}

/**
 * The next item for arrow-key focus in a stop's menu. A disabled item takes no
 * focus, so the walk skips it. Returns -1 when no item can take focus.
 */
export function stopMenuNextIndex(disabled: readonly boolean[], current: number, move: ListboxMove): number {
  const enabled: number[] = []
  disabled.forEach((off, i) => { if (!off) enabled.push(i) })
  if (enabled.length === 0) return -1
  const at = enabled.indexOf(current)
  if (at < 0) return move === 'up' ? enabled[enabled.length - 1] : enabled[0]
  return enabled[moveActive(enabled.length, at, move)]
}

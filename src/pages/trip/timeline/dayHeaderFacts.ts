// ============ The day header's facts (pure) ============
// Each fact on a day header is stated once, on the surface that owns it: the
// stats line for what the day holds, the time bar key for the open day's time,
// and the fixed-times badge for a commitment that needs a reader's eye. These
// functions decide what shows, so the rules can be pinned without a browser.

import { durationLabel } from '../../../lib/routeIq'

/** One fact in a day header's stats line. */
export type DayStatToken = 'base' | 'visits' | 'stops' | 'distance' | 'drive' | 'at-stops'

/**
 * The stats line, in reading order. The window (start → end) follows it.
 *
 * A closed day states its drive time here. An open day states its drive in the
 * time bar key, so the figure appears once. A stay day has no time bar, so an
 * open stay day states its time at stops here instead.
 */
export function dayStatTokens(input: {
  stayDay: boolean
  open: boolean
  visitCount: number
  atStopsMinutes: number
}): DayStatToken[] {
  const { stayDay, open, visitCount, atStopsMinutes } = input
  if (stayDay) {
    const tokens: DayStatToken[] = ['base']
    if (visitCount > 0) tokens.push('visits')
    if (open && atStopsMinutes > 0) tokens.push('at-stops')
    return tokens
  }
  const tokens: DayStatToken[] = []
  if (visitCount > 0) tokens.push('stops')
  tokens.push('distance')
  if (!open) tokens.push('drive')
  return tokens
}

/** One part of the time bar: the bar segment class and the words the key shows. */
export interface BudgetKeyItem {
  cls: 'db-drive' | 'db-halt' | 'db-dwell' | 'db-wait' | 'db-free'
  text: string
}

/**
 * The time bar key. Each value is written with the same short form the stop
 * rows use (`18m`, `3h`). The drive is the whole ride (`journey.driveMinutes`),
 * not the part of it that fits the day window, so a long day is not understated.
 * An air day says "Travel", because a flight is not driven.
 */
export function budgetKeyItems(input: {
  driveMinutes: number
  halts: number
  stops: number
  wait: number
  free: number
  hasAirLeg: boolean
}): BudgetKeyItem[] {
  const items: BudgetKeyItem[] = []
  if (input.driveMinutes > 0) {
    items.push({ cls: 'db-drive', text: `${input.hasAirLeg ? 'Travel' : 'Driving'} ${durationLabel(input.driveMinutes)}` })
  }
  if (input.halts > 0) items.push({ cls: 'db-halt', text: `Halts ${durationLabel(input.halts)}` })
  if (input.stops > 0) items.push({ cls: 'db-dwell', text: `At stops ${durationLabel(input.stops)}` })
  if (input.wait > 0) items.push({ cls: 'db-wait', text: `Waiting ${durationLabel(input.wait)}` })
  items.push({ cls: 'db-free', text: `Free ${durationLabel(input.free)}` })
  return items
}

/** The bar's accessible name. It reads the same words as the key, so a screen
 *  reader and a sighted reader hear one set of numbers. */
export function budgetBarLabel(dayNumber: number, span: string, items: readonly BudgetKeyItem[]): string {
  return `Day ${dayNumber} time budget, ${span}: ${items.map(item => item.text).join(', ')}`
}

/** The fixed-times badge on the header shows on a closed day. On an open day it
 *  shows only when a commitment needs a reader's eye: a clash, an invalid clock,
 *  a tight spare or a link that is missing. */
export function fixedBadgeShown(input: {
  collapsed: boolean
  clashes: number
  invalid: number
  tight: boolean
  unlinked: number
}): boolean {
  return input.collapsed || input.clashes > 0 || input.invalid > 0 || input.tight || input.unlinked > 0
}

/** The count beside the Fixed times heading. It names only the states that
 *  need action, so a day whose commitments are all fine shows no badge. */
export function fixedTimesBadge(input: { clashes: number; invalid: number; tight: boolean }): { text: string; tone: 'risk' | 'tight' } | null {
  if (input.clashes > 0) {
    return { text: `${input.clashes} clash${input.clashes === 1 ? '' : 'es'}`, tone: 'risk' }
  }
  if (input.invalid > 0) return { text: `${input.invalid} invalid`, tone: 'tight' }
  if (input.tight) return { text: 'Tight', tone: 'tight' }
  return null
}

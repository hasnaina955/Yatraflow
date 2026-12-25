// ============ Timeline day header facts (simplify pass) ============
// Each day-header fact is stated once. These pins fix the rule for what the
// stats line, the time bar key and the fixed-times badge show.
import { describe, expect, it } from 'vitest'
import { budgetBarLabel, budgetKeyItems, dayStatTokens, fixedBadgeShown, fixedTimesBadge } from '../src/pages/trip/timeline/dayHeaderFacts'

describe('the stats line states each fact once (rule 4)', () => {
  it('a closed day states its stops, distance and drive; the window follows', () => {
    expect(dayStatTokens({ stayDay: false, open: false, visitCount: 3, atStopsMinutes: 0 }))
      .toEqual(['stops', 'distance', 'drive'])
  })

  it('an open day keeps its distance but leaves the drive to the time bar key', () => {
    expect(dayStatTokens({ stayDay: false, open: true, visitCount: 3, atStopsMinutes: 40 }))
      .toEqual(['stops', 'distance'])
  })

  it('a day with no stops does not claim a stop count', () => {
    expect(dayStatTokens({ stayDay: false, open: true, visitCount: 0, atStopsMinutes: 0 }))
      .toEqual(['distance'])
  })

  it('a stay day names its base, its visits and, when open, its time at stops', () => {
    expect(dayStatTokens({ stayDay: true, open: true, visitCount: 2, atStopsMinutes: 150 }))
      .toEqual(['base', 'visits', 'at-stops'])
  })

  it('a stay day states no time at stops when there is none, or when it is closed', () => {
    expect(dayStatTokens({ stayDay: true, open: true, visitCount: 0, atStopsMinutes: 0 })).toEqual(['base'])
    expect(dayStatTokens({ stayDay: true, open: false, visitCount: 2, atStopsMinutes: 150 }))
      .toEqual(['base', 'visits'])
  })
})

describe('the time bar key is the one place an open day states its time (rule 9)', () => {
  const base = { halts: 0, stops: 0, wait: 0, free: 0, hasAirLeg: false }

  it('reads the whole ride, not the part of it that fits the window', () => {
    // A 22h ride in a 13h window: the bar clamps, the key must not.
    const items = budgetKeyItems({ ...base, driveMinutes: 22 * 60, free: 0 })
    expect(items[0]).toEqual({ cls: 'db-drive', text: 'Driving 22h' })
  })

  it('writes every value in the stop-row form (18m, 3h, 4h 12m)', () => {
    const items = budgetKeyItems({ driveMinutes: 18, halts: 45, stops: 180, wait: 252, free: 240, hasAirLeg: false })
    expect(items.map(item => item.text)).toEqual([
      'Driving 18m', 'Halts 45m', 'At stops 3h', 'Waiting 4h 12m', 'Free 4h',
    ])
  })

  it('says Travel, not Driving, on a day with a flight', () => {
    const items = budgetKeyItems({ ...base, driveMinutes: 95, hasAirLeg: true })
    expect(items[0].text).toBe('Travel 1h 35m')
  })

  it('omits a value that is zero, but always keeps the free segment', () => {
    const items = budgetKeyItems({ ...base, driveMinutes: 0, free: 0 })
    expect(items.map(item => item.cls)).toEqual(['db-free'])
    expect(items[0].text).toBe('Free 0m')
  })

  it('gives the bar the same words as the key, so both readers hear one set of numbers', () => {
    const items = budgetKeyItems({ driveMinutes: 18, halts: 0, stops: 180, wait: 0, free: 240, hasAirLeg: false })
    expect(budgetBarLabel(2, '08:30 AM to 8:30 PM', items))
      .toBe('Day 2 time budget, 08:30 AM to 8:30 PM: Driving 18m, At stops 3h, Free 4h')
  })
})

describe('the fixed-times badge on the header names only a state that needs action (rule 6)', () => {
  const calm = { clashes: 0, invalid: 0, tight: false, unlinked: 0 }

  it('shows on a closed day, whatever the state', () => {
    expect(fixedBadgeShown({ ...calm, collapsed: true })).toBe(true)
  })

  it('hides on an open day when every commitment is fine', () => {
    expect(fixedBadgeShown({ ...calm, collapsed: false })).toBe(false)
  })

  it('shows on an open day for a clash, an invalid clock, a tight spare or an unlinked stop', () => {
    expect(fixedBadgeShown({ ...calm, collapsed: false, clashes: 1 })).toBe(true)
    expect(fixedBadgeShown({ ...calm, collapsed: false, invalid: 1 })).toBe(true)
    expect(fixedBadgeShown({ ...calm, collapsed: false, tight: true })).toBe(true)
    expect(fixedBadgeShown({ ...calm, collapsed: false, unlinked: 1 })).toBe(true)
  })
})

describe('the Fixed times count names only clash, invalid or tight (rule 19)', () => {
  it('shows no count when every commitment is on time', () => {
    expect(fixedTimesBadge({ clashes: 0, invalid: 0, tight: false })).toBeNull()
  })

  it('names a clash in the plural only when there is more than one', () => {
    expect(fixedTimesBadge({ clashes: 1, invalid: 0, tight: false })).toEqual({ text: '1 clash', tone: 'risk' })
    expect(fixedTimesBadge({ clashes: 2, invalid: 0, tight: false })).toEqual({ text: '2 clashes', tone: 'risk' })
  })

  it('names an invalid clock and a tight spare in the caution tone', () => {
    expect(fixedTimesBadge({ clashes: 0, invalid: 1, tight: true })).toEqual({ text: '1 invalid', tone: 'tight' })
    expect(fixedTimesBadge({ clashes: 0, invalid: 0, tight: true })).toEqual({ text: 'Tight', tone: 'tight' })
  })
})

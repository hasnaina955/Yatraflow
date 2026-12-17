import { describe, expect, it } from 'vitest'
import type { JourneyRow } from '../src/lib/journeyProjection'
import { alsoInWindow, gapWindowPick, mealFitLabel, type WindowPick } from '../src/pages/trip/map/placeWindows'

function pick(id: string, patch: Partial<JourneyRow> = {}, category = 'food'): WindowPick {
  const row = {
    key: id, tripId: 'trip', dayIndex: 0, slotKey: 'dinner', stopId: null,
    hit: { id, name: id, source: 'osm', latitude: 15, longitude: 74, category },
    ...patch,
  } as JourneyRow
  return { row, window: [1080, 1200], fits: true }
}

describe('meal fit chip', () => {
  it.each(['breakfast', 'lunch', 'dinner'] as const)('names a confirmed %s fit for a food pick', slotKey => {
    expect(mealFitLabel(pick('Cafe', { slotKey }))).toBe(`Fits ${slotKey}`)
  })

  it('requires a known fit, a real window and the right category and slot', () => {
    const cafe = pick('Cafe')
    expect(mealFitLabel(null)).toBeNull()
    expect(mealFitLabel({ ...cafe, fits: false })).toBeNull()
    expect(mealFitLabel({ ...cafe, window: null })).toBeNull()
    expect(mealFitLabel({ ...cafe, window: [1200, 1080] })).toBeNull()
    expect(mealFitLabel(pick('Museum', {}, 'museum'))).toBeNull()
    expect(mealFitLabel(pick('Cafe', { slotKey: 'stay' }))).toBeNull()
  })

  it('uses the add preview arrival when the engine places a pick on the day', () => {
    const row = pick('Cafe', { windowMin: [1080, 1200], inWindow: false }).row
    expect(mealFitLabel(gapWindowPick(row))).toBeNull()
    expect(mealFitLabel(gapWindowPick(row, 1140))).toBe('Fits dinner')
    expect(mealFitLabel(gapWindowPick({ ...row, inWindow: true }, 1201))).toBeNull()
  })
})

describe('also in this window', () => {
  it('keeps only distinct, unplanned fits in the same trip, day, window, and scope', () => {
    const selected = pick('Cafe')
    const first = pick('First')
    const last = pick('Last')
    const out = alsoInWindow(selected, [selected, first, first, pick('Far'), pick('Planned', { stopId: 'stop' }),
      pick('Day 2', { dayIndex: 1 }), pick('Other trip', { tripId: 'other' }), pick('Lunch', { slotKey: 'lunch' }),
      { ...pick('Other time'), window: [1080, 1170] }, { ...pick('No fit'), fits: false }, last], row => row.key !== 'Far')
    expect(out).toEqual([first.row, last.row])
  })

  it('distinguishes a known window without alternatives from an unknown window', () => {
    const selected = pick('Cafe')
    expect(alsoInWindow(selected, [selected], () => true)).toEqual([])
    expect(alsoInWindow({ ...selected, window: null }, [], () => true)).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MapPickCard } from '../src/components/map/MapPickCard'
import { stayReachText } from '../src/components/map/lenses/StayDeck'
import type { Trip } from '../src/data/types'
import type { JourneyRow } from '../src/lib/journeyProjection'
import { alsoInWindow, alsoPickLine, gapWindowPick, mealFitLabel, type AlsoPickDetail, type WindowPick } from '../src/pages/trip/map/placeWindows'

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

describe('also in this window detail line', () => {
  const trip = { startDate: '2026-11-16', days: [] } as unknown as Trip
  const renderCard = (alsoPicks: readonly JourneyRow[] | null, alsoPickDetail?: (row: JourneyRow) => AlsoPickDetail | null) =>
    renderToStaticMarkup(createElement(MapPickCard, {
      hit: pick('Main').row.hit,
      trip,
      dayIndex: 0,
      detourMin: null,
      reason: null,
      added: false,
      editable: true,
      busy: false,
      shortlisted: false,
      alsoPicks,
      ...(alsoPickDetail ? { alsoPickDetail } : {}),
      onOpenAlsoPick: () => {},
      onAdd: () => {},
      onShortlist: () => {},
      onClose: () => {},
      onDirections: () => {},
    }))

  it('formats stay reach text and omits non-finite values', () => {
    expect(stayReachText({ walkMin: 9, driveMin: 4 })).toBe('9 min walk')
    expect(stayReachText({ walkMin: 18, driveMin: 8 })).toBe('8 min drive')
    expect(stayReachText({ walkMin: Number.NaN, driveMin: Number.NaN })).toBeNull()
    expect(stayReachText(null)).toBeNull()
  })

  it('joins only known detail parts and returns null when none exist', () => {
    expect(alsoPickLine({ shortlisted: true, reach: '4 min drive', hours: 'Open till 9:00 PM' })).toBe('Shortlisted · 4 min drive · Open till 9:00 PM')
    expect(alsoPickLine({ reach: '9 min walk', hours: null })).toBe('9 min walk')
    expect(alsoPickLine({ reach: '  ', hours: undefined, shortlisted: false })).toBeNull()
  })

  it('shows pin letter, shortlist mark, reach and known hours without inventing missing fields', () => {
    const market = pick('Market', {
      detourMin: null,
      hit: { id: 'm', name: 'Kumily spice market', source: 'osm', kind: 'poi', latitude: 9.6, longitude: 77.16, category: 'shopping', closeTime: '21:00' },
    }).row
    const viewpoint = pick('View', {
      detourMin: null,
      hit: { id: 'v', name: 'Boat landing viewpoint', source: 'osm', kind: 'poi', latitude: 9.6, longitude: 77.17, category: 'viewpoint' },
    }).row
    const unknown = pick('Plain', {
      detourMin: null,
      hit: { id: 'u', name: 'Unnamed trail', source: 'osm', kind: 'poi', latitude: 9.6, longitude: 77.18, category: 'nature' },
    }).row
    const details = new Map<string, AlsoPickDetail>([
      [market.key, { letter: 'B', reach: '9 min walk' }],
      [viewpoint.key, { letter: null, reach: '4 min drive', shortlisted: true }],
      [unknown.key, { letter: null, reach: null, shortlisted: false }],
    ])
    const html = renderCard([market, viewpoint, unknown], row => details.get(row.key) ?? null)
    expect(html).toContain('mv2-lens-also-row has-lead')
    expect(html).toContain('mv2-lens-also-letter">B</span>')
    expect(html).toContain('9 min walk · Open till 9:00 PM')
    expect(html).toContain('Shortlisted · 4 min drive')
    expect(html).toContain('Unnamed trail')
    expect(html).not.toContain('Unknown')
    expect(html).not.toContain('Hours unavailable ·')
    expect((html.match(/mv2-lens-also-line/g) ?? []).length).toBe(2)
  })

  it('uses detour display for gap rows and omits the detail line when detour and hours are unknown', () => {
    const onRoute = pick('Route', { detourMin: 0.2 }).row
    const extra = pick('Extra', { detourMin: 6 }).row
    const unknown = pick('NoFact', { detourMin: null }).row
    const html = renderCard([onRoute, extra, unknown])
    expect(html).toContain('On route')
    expect(html).toContain('+6 min')
    expect(html).not.toContain('has-lead')
    expect((html.match(/mv2-lens-also-line/g) ?? []).length).toBe(2)
  })

  it('keeps null (hidden) and empty (no other picks) distinct', () => {
    expect(renderCard(null)).not.toContain('Also in this window')
    expect(renderCard([])).toContain('No other picks in this window.')
  })
})

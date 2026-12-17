import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FixedCommitment } from '../src/data/types'
import type { JourneyRow } from '../src/lib/journeyProjection'
import { gapCells } from '../src/components/map/lenses/GapDeck'
import { firstMapDeadline, MapPlanNav, MapPlanSummary } from '../src/pages/trip/map/MapPlanSummary'

const boat: FixedCommitment = { id: 'ticket', title: 'Boat', dayIndex: 2, type: 'other', time: '15:30', boardingTime: '15:00' }
const noop = () => {}
const base = { meal: false, clock: (minute: number) => String(minute), day: 3, stopCount: 0, deadline: null, onDay: noop, onFind: noop }

describe('Map day overview', () => {
  it('sorts by real deadlines within the selected day and skips invalid times', () => {
    const locks = [
      { ...boat, id: 'previous', dayIndex: 1, boardingTime: '08:00' },
      { ...boat, id: 'later', title: 'Event', time: '15:15', boardingTime: '' },
      { ...boat, id: 'bad', time: '28:00', boardingTime: '' }, boat,
    ]
    expect(firstMapDeadline(locks, 2)).toEqual({ title: 'Boat', minute: 900, hasBoarding: true })
    expect(firstMapDeadline(locks, 3)).toBeNull()
    expect(firstMapDeadline(locks.slice(1, 3), 2)).toEqual({ title: 'Event', minute: 915, hasBoarding: false })
  })

  it('offers a meal search beside a real boarding time before any place is selected', () => {
    const html = renderToStaticMarkup(createElement(MapPlanSummary, {
      ...base, meal: true, gap: { label: 'Lunch', startMin: 690, endMin: 870 }, deadline: firstMapDeadline([boat], 2),
    }))
    expect(html).toContain('Find lunch')
    expect(html).toContain('690 – 870')
    expect(html).toContain('Board by 900')
    expect(html).not.toContain('Add as')
  })

  it('gives the empty day an action without inventing a meal or a booking', () => {
    const html = renderToStaticMarkup(createElement(MapPlanSummary, base))
    expect(html).toContain('No stops planned')
    expect(html).toContain('Find places')
    expect(html).not.toContain('Fixed')
    expect(renderToStaticMarkup(createElement(MapPlanSummary, { ...base, stopCount: 1 }))).toContain('1 planned stop<')
  })

  it('keeps one selected view and distinguishes alerts from a normal route check', () => {
    const nav = (issues: number, alert: string | null = null) => renderToStaticMarkup(createElement(MapPlanNav, {
      active: 'places', issues, alert, onDay: noop, onPlaces: noop, onIssues: noop,
    }))
    expect(nav(0)).toContain('Route check')
    expect(nav(0)).not.toContain('data-alert')
    expect(nav(1)).toContain('1 issue<')
    expect(nav(2)).toContain('2 issues<')
    expect(nav(0, 'Check travel time')).toContain('aria-description="Check travel time"')
    expect(nav(1).match(/aria-pressed="true"/g)).toHaveLength(1)
  })

  it('uses the drive estimate only when the gap has no arrival and shares its detour rule', () => {
    const cell = (row: Partial<JourneyRow>) => gapCells(row as JourneyRow, min => String(min), () => '12:48 PM')
    expect(cell({ detourMin: 0 }).map(item => item.value)).toEqual(['12:48 PM', 'On route', null])
    expect(cell({ arriveMin: 0 })[0].value).toBe('0')
    expect(cell({ arriveLabel: '12:52 PM' })[0].value).toBe('12:52 PM')
  })
})

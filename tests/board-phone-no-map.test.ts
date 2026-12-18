// ============ Board on a phone: no map behind the columns (row 02.4) ============
// Owner decision, 28 Nov: below tablet width the Board is columns only. The map
// is the heaviest child, so it is not mounted (and not downloaded) on a phone.
// The rule is a pure helper; the render tests prove the wrapper is absent below
// the breakpoint and present above it; the source guards pin the lazy chunk and
// the phone CSS, which have no DOM-free seam.
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Trip } from '../src/data/types'
import { BoardView } from '../src/components/BoardView'
import { computeHealth, computeTotals } from '../src/lib/engine'
import { BOARD_PHONE_QUERY, boardIsPhone, boardPeekActive, showBoardMap } from '../src/lib/boardLayout'

vi.mock('../src/components/TripMap', () => ({ TripMap: () => null }))
// #791: road measurement is off while the app uses OpenFreeMap. Tests that
// need a measured road switch it on for their own case.
const roadPolicy = vi.hoisted(() => ({ enabled: false }))
vi.mock('../src/lib/appRoadPolicy', () => ({
  appRoadMeasurementEnabled: () => roadPolicy.enabled,
  allowedAppRoadResult: <T,>(result: T): T | undefined => (roadPolicy.enabled ? result : undefined),
}))
vi.mock('../src/components/StopEditor', () => ({ StopEditor: () => null }))
vi.mock('../src/components/useStopConflict', () => ({ useStopConflict: () => ({}) }))
vi.mock('../src/store/store', async importOriginal => ({
  ...await importOriginal<typeof import('../src/store/store')>(),
  useDb: () => ({ decisions: [] }),
}))

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const trip: Trip = {
  id: 'trip', name: 'Coast trip', startLocation: 'Kochi', destinations: ['Munnar'],
  startDate: '2026-11-01', endDate: '2026-11-02', travellers: 2,
  transportMode: 'car', budgetPerPersonInr: 20000, travelStyle: 'balanced',
  days: [0, 1].map(index => ({
    id: `day-${index}`, index, stops: [{
      id: `stop-${index}`, title: `Stop ${index}`, category: 'sightseeing', locationName: `Place ${index}`,
      lat: 10 + index, lng: 76, visitMinutes: 60, entryFeeInrPerPerson: 0,
      transportCostInrTotal: 0, priority: 'must-do', status: 'confirmed', orderInDay: 0,
    }],
  })),
  fixedCommitments: [], expenses: [], coverEmoji: '', visibility: 'private', createdAt: 1, updatedAt: 1,
}

/** Render the Board as a viewport of `width` px would: the stub answers the
 *  Board's phone query from the width and every other query with `false`. */
function renderAt(width: number, editable = true) {
  vi.stubGlobal('window', {
    matchMedia: (query: string) => ({
      matches: query === BOARD_PHONE_QUERY ? width <= 720 : false,
      addEventListener: () => {}, removeEventListener: () => {},
    }),
  })
  return renderToStaticMarkup(createElement(BoardView, {
    trip, editable, applyChange: () => {}, onOpenOverview: () => {}, onOpenTimeline: () => {},
    health: computeHealth(trip), totals: computeTotals(trip),
  }))
}

afterEach(() => { vi.unstubAllGlobals() })

describe('the show-map rule', () => {
  it('uses the repo phone width: 720px and below is a phone, 721px is a tablet', () => {
    expect(BOARD_PHONE_QUERY).toBe('(max-width: 720px)')
  })

  it('mounts the map only from tablet width up', () => {
    expect(showBoardMap(true)).toBe(false)
    expect(showBoardMap(false)).toBe(true)
  })

  it('ignores a peek request on a phone and honours it above', () => {
    expect(boardPeekActive(true, true)).toBe(false)
    expect(boardPeekActive(true, false)).toBe(true)
    expect(boardPeekActive(false, false)).toBe(false)
  })

  it('reads the live viewport, and reads as tablet where there is no window', () => {
    expect(boardIsPhone()).toBe(false)
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    expect(boardIsPhone()).toBe(true)
    vi.stubGlobal('window', {})
    expect(boardIsPhone()).toBe(false)
  })
})

describe('the Board render', () => {
  it.each([320, 720, 721, 1440])('links each stop to Timeline at %ipx and reserves edits for editors', width => {
    const editor = renderAt(width)
    const viewer = renderAt(width, false)
    for (const index of [0, 1]) {
      const stop = `Stop ${index}`
      for (const html of [editor, viewer]) {
        expect(html).toContain(`aria-label="Show ${stop} in Timeline"`)
      }
      const group = editor.match(new RegExp(`aria-label="Actions for ${stop}" aria-controls="([^"]+)" aria-expanded="false"`))
      expect(group).toBeTruthy()
      expect(editor).toContain(`id="${group?.[1]}" class="stop-actions board-stop-actions" role="group" aria-label="Stop actions for ${stop}"`)
      expect(editor).toContain(`aria-label="Delete ${stop}"`)
    }
    expect(editor).toContain('<span>Move day</span>')
    expect(viewer).not.toContain('board-actions-toggle')
    expect(viewer).not.toContain('board-stop-actions')
    expect(viewer).not.toContain('aria-label="Delete ')
  })

  it('does not render the map wrapper at 390px or 720px', () => {
    for (const width of [390, 720]) {
      const html = renderAt(width)
      expect(html, `${width}px`).not.toContain('board-map')
      expect(html, `${width}px`).toContain('board-cols')
    }
  })

  it('renders the map wrapper at 721px, 820px and 1440px', () => {
    for (const width of [721, 820, 1440]) {
      expect(renderAt(width), `${width}px`).toContain('board-map')
    }
  })

  it('drops the peek toggle and Fit route on a phone, and keeps them on a tablet', () => {
    const phone = renderAt(390)
    expect(phone).not.toContain('View map')
    expect(phone).not.toContain('Fit route')
    expect(phone).toContain('Add a stop')
    const tablet = renderAt(820)
    expect(tablet).toContain('View map')
    expect(tablet).toContain('Fit route')
  })

  it('shows no empty route panel on a phone when the road is fine', () => {
    roadPolicy.enabled = true
    try {
      expect(renderAt(390)).not.toContain('board-info')
      expect(renderAt(820)).toContain('board-info')
    } finally {
      roadPolicy.enabled = false
    }
  })

  it('labels the road as an estimate on a phone while measurement is off (#791)', () => {
    expect(renderAt(390)).toContain('Road: not measured')
  })

  it('words the day button for a board with no map', () => {
    expect(renderAt(390)).toContain('title="Highlight Day 1"')
    expect(renderAt(820)).toContain('title="Focus the map on Day 1"')
  })
})

describe('the wiring that keeps the map off a phone', () => {
  const board = read('../src/components/BoardView.tsx')
  const css = read('../src/styles/components/board-04.css')

  it('loads the map as a lazy chunk, so a phone never requests its code', () => {
    expect(board).toMatch(/React\.lazy\(\(\) => import\('\.\/TripMap'\)/)
    expect(board).not.toMatch(/import \{ TripMap \} from '\.\/TripMap'/)
  })

  it('mounts the map behind the rule, and follows the viewport live', () => {
    expect(board).toMatch(/\{showMap && \(\s*<div className="board-map">/)
    expect(board).toMatch(/useMedia\(BOARD_PHONE_QUERY, boardIsPhone\(\)\)/)
  })

  it('has no phone rule for the removed map', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 720px) {'), css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(phone).not.toMatch(/\.board-map\s*\{/)
  })

  it('scroll-snaps one 88% column at a time on a phone, with the head kept in view', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 720px) {'), css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(phone).toMatch(/scroll-snap-type:\s*x mandatory/)
    expect(phone).toMatch(/\.board-col\s*\{[^}]*flex:\s*0 0 88%/)
    expect(phone).toMatch(/scroll-snap-align:\s*start/)
    expect(phone).toMatch(/\.board-col-stops\s*\{[^}]*flex:\s*1 1 auto/)
    // a live carry must not be snapped back
    expect(phone).toMatch(/:has\(\.board-col\.drag-live\)\s*\{\s*scroll-snap-type:\s*none/)
  })
})

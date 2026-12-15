import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n')
const CSS = read('src/styles/legacy/02-select-and-print.css')
const TSX = read('src/pages/trip/TimelineTab.tsx')
const day = read('src/pages/trip/timeline/DaySection.tsx')

describe('many-day Timeline ribbon layout and overflow', () => {
  it('gives desktop day cards a minimum width and horizontal scroll instead of squishing them', () => {
    const daysRule = /\.tl-ribbon-days\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? ''
    expect(daysRule).toMatch(/overflow-x:\s*auto/)
    expect(daysRule).toMatch(/scroll-snap-type:\s*x proximity/)

    const cardRule = /\.tl-ribbon-card\s*\{([^}]*)\}/.exec(CSS)?.[1] ?? ''
    expect(cardRule).toMatch(/flex:\s*1 0 112px/)
    expect(cardRule).toMatch(/min-width:\s*112px/)

    const metaRule = [...CSS.matchAll(/\.tl-ribbon-card-meta\s*\{([^}]*)\}/g)].map(m => m[1]).join('\n')
    expect(metaRule).toMatch(/max-width:\s*100%/)
    expect(metaRule).toMatch(/overflow:\s*hidden/)
  })

  it('hides the static spine and trailing margin when the desktop ribbon overflows', () => {
    expect(CSS).toMatch(/\.tl-ribbon-days\[data-overflow='true'\]\s*>\s*\.tl-ribbon-line,\s*\.tl-ribbon-days\[data-overflow='true'\]\s*>\s*\.tl-ribbon-line-end\s*\{\s*display:\s*none;\s*\}/)
    expect(CSS).toMatch(/\.tl-ribbon-days\[data-overflow='true'\]\s*>\s*\.tl-ribbon-card:last-of-type\s*\{\s*margin-inline-end:\s*0;\s*\}/)
  })

  it('tracks overflow and scrolls the current day card into view horizontally in TimelineTab', () => {
    expect(TSX).toContain("data-overflow={ribbonOverflows ? 'true' : undefined}")
    expect(TSX).toContain('ResizeObserver')
    expect(TSX).toContain('el.scrollTo({ left: targetLeft, behavior: scrollBehavior() })')
  })

  it('keeps the last explicit selection after the scroll settles, even below the sticky line', () => {
    const tracker = TSX.slice(TSX.indexOf('const resume = () =>'), TSX.indexOf('const ribbonDaysRef'))
    expect(tracker.slice(0, tracker.indexOf('const interrupt'))).not.toContain('selected = false')
    expect(tracker).toMatch(/const interrupt = \(\) => \{[^}]*selected = false/)
    expect(tracker).toMatch(/selectDestination\.current = index => \{\s*selected = true/)
    expect(tracker).toMatch(/if \(selected\) return\s+const line = stackRef\.current/)
    expect(TSX).toMatch(/const addTargetDay = reviewAll\s+\? \(currentDay \?\?/)
  })

  it('keeps deferred days available for focus, search and screen readers', () => {
    const preview = day.slice(day.indexOf('if (deferDetails && !visited && !inView)'), day.indexOf('const budgetWindow'))
    expect(preview).toContain('id={`day-card-${day.index}`}')
    expect(preview).toContain('onFocus={() => setVisited(true)}')
    expect(preview).toContain('{stop.title}')
    expect(day).toMatch(/\{fold\.mounted && \(\s*<SmoothCollapse open=\{!collapsed\}/)
    expect(TSX).toContain("reviewAll && !showAllDetails && typeof IntersectionObserver !== 'undefined'")
    expect(TSX).toContain('Load all day details')
    expect(TSX).toContain('selectDestination.current?.(focusDay)')
  })
})

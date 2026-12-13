import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n')
const CSS = read('src/styles/legacy/02-select-and-print.css')
const TSX = read('src/pages/trip/TimelineTab.tsx')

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
})

// ============ Issue #1248 — Cost per day chart layout ============
//
// Long trips crowded day numbers, dates, and rupee totals into one fixed 600px
// SVG box. The chart now keeps an 80px stationary Y-axis beside a horizontal
// scroll area that reserves 88px per day, keeps segment gaps inside each bar,
// and shows the active day split outside the scroll box.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const tab = read('../src/pages/trip/BudgetTab.tsx')
const css = read('../src/styles/pages/budget.css')
const code = tab.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('Issue #1248 — stationary axis and horizontal scroll plot', () => {
  it('renders a two-column frame with an 80px axis and a scrolling plot area', () => {
    expect(code).toContain('const AXIS_W = 80')
    expect(code).toContain('<div className="bud-plot-frame">')
    expect(code).toContain('<svg className="bud-axis-svg" width={AXIS_W} height={PLOT.h} viewBox={`0 0 ${AXIS_W} ${PLOT.h}`} aria-hidden="true">')
    expect(code).toContain('className="bud-plot-scroll"')
    expect(code).toContain('tabIndex={plotOverflows ? 0 : undefined}')
    expect(cssCode).toContain('.bud-grid > * { min-width: 0; }')
    expect(cssCode).toMatch(/\.bud-plot-frame \{\s*display: grid; grid-template-columns: 80px minmax\(0, 1fr\);/)
    expect(cssCode).toMatch(/\.bud-plot-scroll \{\s*min-width: 0; overflow-x: auto; overflow-y: hidden;/)
    expect(cssCode).toContain('.bud-plot { position: relative; width: max-content; }')
  })

  it('measures the scroll viewport and computes dynamic plotWidth with an 88px day floor', () => {
    expect(code).toContain('const DAY_COL_MIN_W = 88')
    expect(code).toContain('const MAX_BAR_W = 58')
    expect(code).toContain('new ResizeObserver(read)')
    expect(code).toContain('return Math.max(safeViewport, safeDays * DAY_COL_MIN_W)')
    expect(code).toContain('<svg className="bud-plot-svg" width={plotWidth} height={PLOT.h} viewBox={`0 0 ${plotWidth} ${PLOT.h}`} role="img"')
    expect(code).toContain('const chartBarW = Math.min(MAX_BAR_W, chartColW * 0.56)')
    expect(cssCode).not.toMatch(/\.bud-plot-svg \{[^}]*width:\s*100%/)
    expect(cssCode).not.toContain('.bud-plot { min-width: 540px; }')
  })

  it('aligns day hit targets with the plot area and drops the coarse 40px floor override', () => {
    expect(cssCode).toMatch(/\.bud-hits \{\s*position: absolute; inset: 26px 0 46px;\s*display: grid; grid-auto-flow: column; grid-auto-columns: minmax\(0, 1fr\);/)
    const coarse = cssCode.slice(cssCode.indexOf('@media (pointer: coarse)'))
    expect(coarse).not.toContain('.bud-hit')
    expect(coarse).not.toContain('min-width: 40px')
  })

  it('keeps the dashed target line clear of day 1 totals', () => {
    expect(code).toContain('<line className="bud-target-line" x1={0} x2={plotWidth} y1={chartTargetY} y2={chartTargetY} />')
    expect(code).not.toContain('bud-target-text')
    expect(code).not.toContain('targetHasTick')
    expect(cssCode).not.toContain('.bud-target-text')
  })
})

describe('Issue #1248 — bounded segment gaps and external detail panel', () => {
  it('fits stacked category gaps inside each bar height so segments do not hit the total label', () => {
    expect(code).toContain('function stackDaySegments(')
    expect(code).toContain('const effectiveGap = gapCount === 0 ? 0 : Math.min(gap, Math.max(0, (totalH - positive.length) / gapCount))')
    expect(code).toContain('const availH = totalH - gapCount * effectiveGap')
    expect(code).toContain('while (excess > 1e-6)')
    expect(code).toContain('const stacked = stackDaySegments(d.segments, d.totalInr, maxDay, PLOT.top, PLOT_H)')
    expect(code).not.toContain('cursor = y - 2')
  })

  it('places the active-day detail panel outside the scroll box and updates on hover, focus, and tap', () => {
    const plotFrameAt = code.indexOf('<div className="bud-plot-frame">')
    const hitsAt = code.indexOf('<div className="bud-hits">')
    const detailAt = code.indexOf('className="bud-day-detail"')
    expect(plotFrameAt).toBeGreaterThan(-1)
    expect(hitsAt).toBeGreaterThan(plotFrameAt)
    expect(detailAt).toBeGreaterThan(hitsAt)
    // Four closing tags close .bud-hits, .bud-plot, .bud-plot-scroll, and .bud-plot-frame before the detail panel.
    expect((code.slice(hitsAt, detailAt).match(/<\/div>/g) ?? []).length).toBe(4)
    expect(code.slice(plotFrameAt, detailAt)).not.toContain('bud-tip')
    expect(code).toContain('onMouseEnter={() => { setActiveDayIndex(d.dayIndex) }}')
    expect(code).toContain('onFocus={() => { setActiveDayIndex(d.dayIndex) }}')
    expect(code).toContain('onClick={() => { setActiveDayIndex(d.dayIndex) }}')
    expect(code).toContain("data-active={activeDay ? 'true' : 'false'}")
    expect(code).toContain("data-over={activeDayOver ? 'true' : 'false'}")
    expect(code).not.toMatch(/style=\{\{/)
  })

  it('preserves mobile and dark-mode stylesheet invariants without raw durations', () => {
    const phone = cssCode.slice(cssCode.indexOf('@media (max-width: 720px)'))
    expect(phone).toContain('.bud-tip { display: none; }')
    expect(cssCode).not.toMatch(/\d+ms/)
  })
})

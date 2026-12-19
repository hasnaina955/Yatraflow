// Store weekend planner layout contract (2026-12-08).
//
// The card used to place date, party and origin controls in one three-column
// block. The date column stacked three pills while the other columns held one
// row, which left a ragged vertical void on desktop. These source checks pin
// the two-band layout, the 44px stepper floor and the route-length kicker.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const css = read('src/styles/pages/creator.css')
const component = read('src/components/creator/StoreWeekend.tsx')

/** Return the bodies of every top-level selector or at-rule whose opening line
 *  is `<header> {`. Brace depth is tracked so nested rules are included. */
function blocks(source: string, header: string): string[] {
  const lines = source.split('\n')
  const target = `${header} {`
  const found: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== target) continue
    const out: string[] = []
    let depth = 1
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j]
      for (const ch of line) {
        if (ch === '{') depth++
        else if (ch === '}') depth--
      }
      if (depth === 0) {
        found.push(out.join('\n'))
        i = j
        break
      }
      out.push(line)
    }
  }
  return found
}

const block = (source: string, header: string): string | null => blocks(source, header)[0] ?? null
const px = (body: string | null, property: 'width' | 'height' | 'min-height'): number => {
  const source = body ?? ''
  if (property === 'width') return Number(/(?:^|[;\s])width:\s*(\d+)px/.exec(source)?.[1] ?? 0)
  if (property === 'height') return Number(/(?:^|[;\s])height:\s*(\d+)px/.exec(source)?.[1] ?? 0)
  return Number(/(?:^|[;\s])min-height:\s*(\d+)px/.exec(source)?.[1] ?? 0)
}

describe('StoreWeekend planner layout', () => {
  const whenRow = block(css, '.cr-weekend-when-row')
  const metaGrid = block(css, '.cr-weekend-meta-grid')
  const narrow = blocks(css, '@media (max-width: 640px)')
    .find(body => body.includes('.cr-weekend-when-row') && body.includes('.cr-weekend-meta-grid')) ?? null
  const narrowWhenRow = narrow ? block(narrow, '.cr-weekend-when-row') : null
  const narrowMetaGrid = narrow ? block(narrow, '.cr-weekend-meta-grid') : null

  it('places the date strip above a balanced party and origin grid', () => {
    expect(whenRow, 'missing .cr-weekend-when-row rule').not.toBeNull()
    expect(whenRow).toContain('grid-template-columns: repeat(3, minmax(0, 1fr))')
    expect(metaGrid, 'missing .cr-weekend-meta-grid rule').not.toBeNull()
    expect(metaGrid).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))')
    expect(component).toContain('className="cr-weekend-when-row"')
    expect(component).toContain('className="cr-weekend-meta-grid"')
  })

  it('opens the shared calendar with the copied route length and a start date from today', () => {
    expect(component).toContain('<DateRangeCalendar start={start} end={end}')
    expect(component).toContain('minDate: todayIso')
    expect(component).toContain('endForStart: day => endForSpan(day, span)')
    expect(component).toContain('onChange={({ startDate }) => { setStart(startDate) }}')
  })

  it('collapses both bands to one column below 640px', () => {
    expect(narrow, 'missing 640px weekend media block').not.toBeNull()
    expect(narrowWhenRow, 'missing narrow .cr-weekend-when-row rule').not.toBeNull()
    expect(narrowWhenRow).toContain('grid-template-columns: minmax(0, 1fr)')
    expect(narrowMetaGrid, 'missing narrow .cr-weekend-meta-grid rule').not.toBeNull()
    expect(narrowMetaGrid).toContain('grid-template-columns: minmax(0, 1fr)')
  })

  it('keeps the stepper buttons at the 44px floor with motion tokens', () => {
    const step = block(css, '.cr-weekend-step')
    expect(step, 'missing .cr-weekend-step rule').not.toBeNull()
    expect(px(step, 'width')).toBeGreaterThanOrEqual(44)
    expect(px(step, 'height')).toBeGreaterThanOrEqual(44)
    expect(px(step, 'min-height')).toBeGreaterThanOrEqual(44)
    expect(step).toContain('var(--motion-fast)')
    expect(step).not.toMatch(/\b\d+(?:\.\d+)?ms\b/)
  })
})

describe('StoreWeekend planner copy', () => {
  it('names the route once and shows the guide price and personal estimate before the action', () => {
    expect(component.match(/\{pub\.title\}/g)).toHaveLength(1)
    const summary = component.indexOf('aria-label="Trip summary"')
    const action = component.indexOf('onClick={copyRoute}')
    expect(summary).toBeGreaterThan(-1)
    expect(action).toBeGreaterThan(summary)
    const details = component.slice(summary, action)
    expect(details).toContain('<dt>Guide price</dt>')
    expect(details).toContain('<dt>Trip estimate per person</dt>')
  })

  it('names a weekend route only when the copied span is four days or fewer', () => {
    expect(component).toContain('const isWeekend = span <= 4')
    expect(component).toContain("const kickerLabel = isWeekend ? 'Make it your weekend' : 'Make this route yours'")
    expect(component).toContain('aria-label={kickerLabel}')
    expect(component).toContain('{kickerLabel}')
  })
})

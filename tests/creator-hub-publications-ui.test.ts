// Creator Hub publications layout contract (2026-12-08).
//
// The two defects this guards against: an <details> funnel exploding inside
// the narrow Views cell, and three action buttons stacked vertically so every
// row grew to ~145px. The fix replaces the <details> with an aria-expanded
// toggle plus a full-width SmoothCollapse drawer, and lays the actions out on
// one horizontal line. These checks read the source as text so they hold in
// the node test environment, where there is no DOM to render into.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const page = read('src/pages/CreatorHubPage.tsx')
const css = read('src/styles/pages/creator.css')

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

describe('CreatorHubPage publications source', () => {
  it('uses PubFunnelCollapse on the shared day-body-clip contract for the traffic drawer', () => {
    expect(page).toContain('function PubFunnelCollapse(')
    expect(page).toContain('day-body-clip')
    expect(page).toContain("motionTiming('--motion-slower')")
  })

  it('renders the full-width drawer as an aria-colspan cell and its funnel panel', () => {
    expect(page).toContain('role="cell" aria-colspan={8} className="cr-hub-pub-drawer"')
    expect(page).toContain('cr-hub-funnel-panel')
  })

  it('puts aria-expanded on the funnel toggle button', () => {
    expect(page).toMatch(/className="cr-hub-funnel-toggle"[\s\S]{0,200}aria-expanded=/)
  })

  it('no longer uses the cramped <details> funnel', () => {
    expect(page).not.toContain('<details className="cr-hub-route-funnel">')
  })
})

describe('creator.css publications layout', () => {
  const drawer = block(css, '.cr-hub-pub-drawer')
  const clipBefore = block(css, '.cr-hub-pub-drawer .day-body-clip-inner::before')
  const chevExpanded = block(css, '.cr-hub-funnel-toggle[aria-expanded="true"] .cr-hub-funnel-chev')
  const reducedMotion = blocks(css, '@media (prefers-reduced-motion: reduce)').find(b => b.includes('.cr-hub-funnel-chev')) ?? null
  const desktop = block(css, '@container hubpubs (min-width: 1068px)')
  const desktopActions = desktop ? block(desktop, '.cr-hub-publication .pub-row-actions') : null

  it('spans the drawer across the whole row', () => {
    expect(drawer, 'missing .cr-hub-pub-drawer rule').not.toBeNull()
    expect(drawer).toContain('grid-column: 1 / -1')
  })

  it('clears the day-section clip pseudo-element inside the drawer', () => {
    expect(clipBefore, 'missing .cr-hub-pub-drawer .day-body-clip-inner::before rule').not.toBeNull()
    expect(clipBefore).toContain('content: none')
  })

  it('rotates the chevron when the toggle is expanded', () => {
    expect(chevExpanded, 'missing expanded chevron rule').not.toBeNull()
    expect(chevExpanded).toContain('transform: rotate(180deg)')
  })

  it('uses motion tokens with no raw ms durations on the moving rules', () => {
    for (const header of [
      '.cr-hub-publication',
      '.cr-hub-funnel-toggle',
      '.cr-hub-funnel-chev',
    ]) {
      const ruleBodies = blocks(css, header)
      const body = ruleBodies.find(b => b.includes('transition:')) ?? null
      expect(body, `missing transitioned ${header} rule`).not.toBeNull()
      for (const b of ruleBodies) {
        expect(b, `${header} must not hard-code a duration in ms`).not.toMatch(/\b\d+(?:\.\d+)?ms\b/)
      }
      expect(body, `${header} must use a motion token`).toMatch(/var\(--motion-[a-z]+\)/)
    }
  })

  it('disables those transitions under reduced motion', () => {
    expect(reducedMotion, 'missing prefers-reduced-motion block').not.toBeNull()
    expect(reducedMotion).toContain('.cr-hub-funnel-chev')
    expect(reducedMotion).toContain('transition: none')
  })

  it('keeps desktop row actions on one horizontal line', () => {
    expect(desktop, 'missing 1068px container query').not.toBeNull()
    expect(desktopActions, 'missing desktop pub-row-actions rule').not.toBeNull()
    expect(desktopActions).toContain('flex-direction: row')
    expect(desktopActions).toContain('flex-wrap: nowrap')
  })
})

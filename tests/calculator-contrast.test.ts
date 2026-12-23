// ============ Calculator contrast, measured through the real cascade ============
// calculators/shared.css paints the calculator pages in two themes: the light block
// on :root, and the graphite block in the two dark selectors (the OS dark media
// query and the explicit data-theme="dark"). This test resolves each colour
// variable through those blocks, in document order, as the browser does, then
// measures the WCAG 2.x contrast ratio of each text-on-surface pair and each
// control-edge pair. Text needs 4.5:1 (WCAG 1.4.3). A control edge or focus ring
// needs 3:1 against the surface beside it (WCAG 1.4.11). The 404 page is measured
// the same way. Source reads turn CRLF into LF.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** Every `selector { body }` pair, comments removed. A rule nested in an @media
 *  wrapper is matched by its own selector, the last line before its brace. */
function blocksOf(css: string): { selector: string; body: string }[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({
    selector: (m[1].split('\n').pop() ?? '').trim(),
    body: m[2],
  }))
}

/** The hex colour variables the named selectors declare, in document order. */
function cascade(css: string, selectors: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const block of blocksOf(css)) {
    if (!selectors.includes(block.selector)) continue
    for (const d of block.body.matchAll(/--([\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*(?:;|$)/gm)) out[d[1]] = d[2].toUpperCase()
  }
  return out
}

/** Relative luminance and the WCAG 2.x contrast ratio. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const TEXT = 4.5
const EDGE = 3
const LIGHT_SELECTOR = ':root'
const DARK_SELECTORS = [':root:not([data-theme="light"])', ':root[data-theme="dark"]']

/** Text colour on the surface it is painted on. */
const TEXT_PAIRS: [string, string][] = [
  ['ink', 'bg'], ['ink', 'card'], ['ink', 'soft'], ['ink', 'teal-tint'],
  ['ink2', 'bg'], ['ink2', 'card'], ['ink2', 'soft'], ['ink2', 'teal-tint'],
  ['ink3', 'bg'], ['ink3', 'card'], ['ink3', 'soft'],
  ['teal', 'bg'], ['teal', 'card'], ['teal', 'soft'],
  ['teal-hover', 'bg'], ['teal-hover', 'card'], ['teal-hover', 'teal-tint'],
  ['on-teal', 'teal'], ['on-teal', 'teal-hover'],
  ['amber-ink', 'bg'], ['amber-ink', 'card'], ['amber-ink', 'soft'],
  ['warn-ink', 'warn-bg'],
]

/** A focus ring or a control's edge against the surface beside it. */
const EDGE_PAIRS: [string, string][] = [
  ['focus', 'bg'], ['focus', 'card'], ['focus', 'soft'],
  ['control', 'bg'], ['control', 'card'], ['control', 'soft'],
]

const sheet = read('calculators/shared.css')
const lightVars = cascade(sheet, [LIGHT_SELECTOR])
const darkVars = { ...lightVars, ...cascade(sheet, DARK_SELECTORS) }
const themes: Record<'light' | 'dark', Record<string, string>> = { light: lightVars, dark: darkVars }

describe('calculator contrast, measured through the cascade', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`every text pair reaches 4.5:1 in ${theme}`, () => {
      const v = themes[theme]
      for (const [text, surface] of TEXT_PAIRS) {
        expect(v[text], `--${text} is declared`).toBeDefined()
        expect(v[surface], `--${surface} is declared`).toBeDefined()
        expect(ratio(v[text], v[surface]), `${theme}: --${text} on --${surface}`).toBeGreaterThanOrEqual(TEXT)
      }
    })

    it(`every focus ring and control edge reaches 3:1 in ${theme}`, () => {
      const v = themes[theme]
      for (const [edge, surface] of EDGE_PAIRS) {
        expect(v[edge], `--${edge} is declared`).toBeDefined()
        expect(ratio(v[edge], v[surface]), `${theme}: --${edge} on --${surface}`).toBeGreaterThanOrEqual(EDGE)
      }
    })
  }

  it('the control edges draw with --control, so the boundary measured above is the one painted', () => {
    const controls = [
      'input[type=number]', '.home-field select', '.card-opt .body', '.seg', '.stepper button',
      '.quiz-option', '.theme-toggle', '.choices .opt',
    ]
    const blocks = blocksOf(sheet)
    for (const selector of controls) {
      const rules = blocks.filter(b => b.selector === selector)
      expect(rules.length, selector).toBeGreaterThan(0)
      expect(rules.some(b => /border:\s*1px solid var\(--control\)/.test(b.body)), selector).toBe(true)
    }
  })
})

describe('404 page contrast, measured through the cascade', () => {
  const page404 = read('public/404.html')
  const style = page404.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
  const [before, after = ''] = style.split('@media')
  const light = cascade(before, [LIGHT_SELECTOR])
  const dark = { ...light, ...cascade(after, [LIGHT_SELECTOR]) }

  it('declares the page ground and its text colours in both themes', () => {
    for (const v of [light, dark]) {
      expect(v.bg, '--bg').toBeDefined()
      expect(v.ink, '--ink').toBeDefined()
      expect(v.ink2, '--ink2').toBeDefined()
      expect(v.teal, '--teal').toBeDefined()
    }
  })

  it('body text, secondary text and links reach 4.5:1 on the page ground in both themes', () => {
    for (const [name, v] of [['light', light], ['dark', dark]] as const) {
      expect(ratio(v.ink, v.bg), `${name}: --ink on --bg`).toBeGreaterThanOrEqual(TEXT)
      expect(ratio(v.ink2, v.bg), `${name}: --ink2 on --bg`).toBeGreaterThanOrEqual(TEXT)
      expect(ratio(v.teal, v.bg), `${name}: --teal on --bg`).toBeGreaterThanOrEqual(TEXT)
    }
  })
})

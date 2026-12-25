import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import postcss, { type Root } from 'postcss'
import { DAY_COLORS } from '../src/lib/mapStyles/dayColors'

const read = (rel: string) =>
  readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const norm = (value: string) => value.replace(/\s+/g, ' ').trim()

function parseSheet(rel: string): Root {
  return postcss.parse(read(rel), { from: rel })
}

type Theme = 'light' | 'dark'

/** Collect custom properties that apply in each theme from tokens.css, in cascade order. */
function themeTokens(theme: Theme): Map<string, string> {
  const tokens = new Map<string, string>()
  const root = parseSheet('src/styles/tokens.css')
  root.walkRules(rule => {
    const sels = rule.selector.split(',').map(s => norm(s))
    const matches =
      theme === 'light'
        ? sels.some(s => s === ':root' || (s.startsWith(':root') && !s.includes("[data-theme='dark']")))
        : sels.some(s => s === ':root' || s === '[data-theme=\'dark\']' || s.startsWith(':root:where([data-theme=\'dark\'])') || s.startsWith(':root[data-theme=\'dark\']'))
    if (!matches) return
    // Only top-level token rules (not media-scoped or non-token selectors).
    if (rule.parent?.type !== 'root') return
    rule.walkDecls(decl => {
      if (decl.prop.startsWith('--')) tokens.set(decl.prop, decl.value.trim())
    })
  })
  return tokens
}

function resolveVar(value: string, tokens: Map<string, string>, depth = 0): string {
  if (depth > 12) return value
  return value.replace(/var\((--[a-zA-Z0-9-]+)(?:,\s*([^()]+))?\)/g, (_all, name: string, fallback: string | undefined) => {
    const v = tokens.get(name)
    if (v !== undefined) return resolveVar(v, tokens, depth + 1)
    if (fallback) return resolveVar(fallback.trim(), tokens, depth + 1)
    return ''
  })
}

type Rgb = [number, number, number]

function parseHexOrRgb(value: string): Rgb | null {
  const v = value.trim()
  if (v.startsWith('#')) {
    const h = v.slice(1)
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
    if (!/^[0-9a-fA-F]{6}$/.test(full)) return null
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
  }
  const m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  return null
}

function contrastRatio(fgRaw: string, bgRaw: string, tokens: Map<string, string>): number {
  const fg = parseHexOrRgb(resolveVar(fgRaw, tokens))
  const bg = parseHexOrRgb(resolveVar(bgRaw, tokens))
  expect(fg, `parseable foreground colour from ${fgRaw}`).not.toBeNull()
  expect(bg, `parseable background colour from ${bgRaw}`).not.toBeNull()
  const channel = (c: number) => {
    const x = c! / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  const lum = (rgb: Rgb) => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
  const l1 = lum(fg!)
  const l2 = lum(bg!)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

function splitSelectors(selectorList: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of selectorList) {
    if (ch === '(' || ch === '[') depth++
    if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) { out.push(norm(cur)); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(norm(cur))
  return out
}

function findRule(root: Root, selector: string): Record<string, string> | null {
  let found: Record<string, string> | null = null
  root.walkRules(rule => {
    if (rule.parent?.type !== 'root') return
    if (!splitSelectors(rule.selector).includes(selector)) return
    found = {}
    rule.walkDecls(decl => {
      ;(found as Record<string, string>)[decl.prop] = decl.value.trim()
    })
  })
  return found
}

describe('Create Trip unguided focus rings (#1354)', () => {
  const css13 = parseSheet('src/styles/legacy/13-phone-polish-and-guided-create.css')
  const css08 = parseSheet('src/styles/legacy/08-map-review.css')

  it('draws one ring on the exact-budget label outside guided mode and preserves guided input focus', () => {
    const exactRing = findRule(css08, '.ct-bud-exact:focus-within')
    expect(exactRing).not.toBeNull()
    expect(exactRing!['box-shadow']).toBe('var(--ring)')
    expect(findRule(css08, '.ct-bud-exact input')!['outline']).toBe('none')
    // Guided mode clears the label shadow and keeps its own single input outline.
    expect(findRule(css13, '.gcf .ct-bud-exact:focus-within')).toEqual({ 'box-shadow': 'none' })
    expect(findRule(css13, '.gcf :is(button, input, summary):focus-visible')).toMatchObject({
      outline: '2px solid var(--teal-deep)',
    })
  })

  it('strengthens preset and template focus with a single outline', () => {
    const rule = findRule(css13, '.trip-starter :is(.ct-pre, .tpl-card, .tpl-blank, .tpl-helper, .tpl-sug):focus-visible')
    expect(rule).toEqual({ outline: '3px solid var(--text)', 'outline-offset': '3px' })
    expect(findRule(css13, '.gcf :is(.ct-pre, .tpl-card, .tpl-blank, .tpl-helper, .tpl-sug):focus-visible')).toEqual({
      outline: '2px solid var(--teal-deep)',
      'outline-offset': '3px',
    })
    // The legacy rules keep outline: none so the single strengthened outline is the only focus outline.
    for (const sel of ['.tpl-card:focus-visible', '.tpl-blank:focus-visible', '.tpl-helper:focus-visible', '.tpl-sug:focus-visible', '.ct-pre:focus-visible']) {
      const legacy = findRule(css08, sel)
      expect(legacy?.outline, sel).toBe('none')
    }
  })

  it('keeps no double-length ring wrapper anywhere in src/styles and preserves Map V2 single outlines', () => {
    const files = [
      'src/styles/legacy/07-workspace-and-unlock.css',
      'src/styles/components/map-v2-rail.css',
      'src/styles/legacy/08-map-review.css',
      'src/styles/legacy/13-phone-polish-and-guided-create.css',
    ]
    for (const file of files) {
      expect(read(file)).not.toMatch(/\d+px\s+var\(--ring\)/)
    }
    const railCss = parseSheet('src/styles/components/map-v2-rail.css')
    expect(findRule(railCss, '.mv2-workspace :focus-visible')!.outline).toContain('2px solid var(--color-primary)')
    for (const sel of ['.mv2-workspace .lrow-sum:focus-visible', '.mv2-workspace .lrow-deck .lrow-sum:focus-visible']) {
      expect(findRule(railCss, sel)).toMatchObject({
        outline: 'none',
        'box-shadow': 'var(--ring)',
      })
    }
    for (const sel of ['.mv2-workspace .day-slot:focus-within', '.mv2-workspace .day-slot-fill:focus-visible']) {
      expect(findRule(railCss, sel)).toEqual({ 'box-shadow': 'none' })
    }
  })
})

describe('Label and action contrast pairs (#1354)', () => {
  it('receipt WhatsApp link label and glyph clear AA on the button fill in both themes', () => {
    const ed = parseSheet('src/landingV4/edition.css')
    const link = findRule(ed, '.yf-v4 .receipt .share a')!
    const glyph = findRule(ed, '.yf-v4 .receipt .share a .yf-glyph')!
    expect(glyph.color).toBe('inherit')
    for (const theme of ['light', 'dark'] as Theme[]) {
      const tokens = themeTokens(theme)
      const ratio = contrastRatio(link.color, link.background, tokens)
      expect(ratio, `${theme} WhatsApp label on share fill`).toBeGreaterThanOrEqual(4.5)
      const glyphRatio = contrastRatio(link.color, link.background, tokens)
      expect(glyphRatio, `${theme} WhatsApp glyph on share fill`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('creator best-month badge clears AA in both themes', () => {
    const crCss = parseSheet('src/styles/pages/creator.css')
    const rule = findRule(crCss, '.cr-store-months > span[data-best="true"]')!
    for (const theme of ['light', 'dark'] as Theme[]) {
      const tokens = themeTokens(theme)
      expect(contrastRatio(rule.color, rule.background, tokens), `${theme} best-month badge`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('timeline order number clears AA on its tint in both themes', () => {
    const sh = parseSheet('src/styles/legacy/06-shell-and-consistency.css')
    const base = findRule(sh, '.opt-order-n')!
    const dark = findRule(sh, "[data-theme='dark'] .opt-order-n")!
    const lightTokens = themeTokens('light')
    const darkTokens = themeTokens('dark')
    expect(contrastRatio(base.color, base.background, lightTokens)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(dark.color, base.background, darkTokens)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('Map day numbers and stop marks (#1354)', () => {
  const rail = parseSheet('src/styles/components/map-v2-rail.css')

  it('keeps all seven canonical DAY_COLORS unchanged', () => {
    expect([...DAY_COLORS]).toEqual(['#0D8D82', '#C27109', '#7D5EFC', '#E15279', '#228CC8', '#4A9539', '#CE5245'])
  })

  it('uses dark numeral ink on selected day pills with AA text and non-text focus contrast on all seven hues', () => {
    const pill = findRule(rail, ".mv2-day-strip > .mv2-day-pill[aria-pressed='true']")!
    expect(pill.background).toBe('var(--mv2-day-tone)')
    expect(pill['box-shadow']).toContain('var(--mv2-day-tone)')
    const pillFocus = findRule(rail, ".mv2-workspace .mv2-day-strip > .mv2-day-pill[aria-pressed='true']:focus-visible")!
    expect(pillFocus['outline-color']).toBe('var(--color-primary-foreground)')

    for (const theme of ['light', 'dark'] as Theme[]) {
      const tokens = themeTokens(theme)
      for (const hue of DAY_COLORS) {
        expect(contrastRatio(pill.color, hue, tokens), `${theme} selected day number on ${hue}`).toBeGreaterThanOrEqual(4.5)
        const focusTokens = new Map(tokens)
        focusTokens.set('--mv2-day-tone', hue)
        expect(contrastRatio(pillFocus['outline-color'], hue, focusTokens), `${theme} selected pill focus ring on ${hue}`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('uses dark numeral ink on numbered stop marks while keeping special marker variants and geometry', () => {
    const base = findRule(rail, '.mv2-stop-mark')!
    const numbered = findRule(rail, '.mv2-stop-mark.is-number')!
    expect(base.width).toBe('24px')
    expect(base.height).toBe('24px')
    expect(base['border-radius']).toBe('var(--radius-pill)')
    expect(numbered.background).toBe('var(--mv2-day-tone, #0D8D82)')
    for (const theme of ['light', 'dark'] as Theme[]) {
      const tokens = themeTokens(theme)
      for (const hue of DAY_COLORS) {
        expect(contrastRatio(numbered.color, hue, tokens), `${theme} numbered stop mark on ${hue}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    // Special marker variants keep their own rules after the base.
    expect(findRule(rail, '.mv2-stop-mark.is-stay')!['box-shadow']).toContain('var(--pw-marigold-500)')
    expect(findRule(rail, '.mv2-stop-mark.is-car')!.background).toBe('var(--pw-sunken)')
    expect(findRule(rail, '.mv2-stop-mark.is-lock')!.color).toBe('var(--pw-card)')
    expect(findRule(rail, '.mv2-stop-mark.is-risk')!.background).toBe('transparent')
    // Coarse pointer 44px target floor on day strip controls stays in place.
    const mobileFloor = read('src/styles/components/map-v2-rail.css')
    expect(mobileFloor).toContain('.mv2-workspace .mv2-day-strip > button { min-height: 44px; min-width: 44px; }')
  })
})

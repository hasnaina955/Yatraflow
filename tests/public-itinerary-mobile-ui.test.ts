// ============ Public itinerary — mobile navigation and day ribbon ============
// These pins read the mobile media queries in public-itinerary.css, so they
// judge code and not prose. Block comments are stripped before any scan.
// The mobile checks below map to the layout defects fixed on phones:
// sticky/clipped nav, clipped section tabs, crushed day tiles, tight rail gap.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(
  new URL('../src/styles/pages/public-itinerary.css', import.meta.url),
  'utf8',
)
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

const page = readFileSync(
  new URL('../src/pages/PublicItinerary.tsx', import.meta.url),
  'utf8',
).replace(/\r\n/g, '\n')

/** Bodies of every `@media (max-width: 720px)` block, braces balanced. */
function mobileMediaBodies(source: string): string[] {
  const blocks: string[] = []
  const re = /@media\s*\(max-width:\s*720px\)\s*\{/g
  let match: RegExpExecArray | null
  while ((match = re.exec(source))) {
    const open = match.index + match[0].length - 1
    let depth = 0
    let close = -1
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1
      else if (source[i] === '}') {
        depth -= 1
        if (depth === 0) {
          close = i
          break
        }
      }
    }
    if (close < 0) throw new Error('unclosed @media (max-width: 720px) block')
    blocks.push(source.slice(open + 1, close))
    re.lastIndex = close + 1
  }
  return blocks
}

/** Simple rule bodies (selector { declarations }) found in a CSS body. */
function ruleBodies(body: string): Array<{ selector: string; body: string }> {
  const rules: Array<{ selector: string; body: string }> = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(body))) {
    rules.push({ selector: match[1].trim(), body: match[2] })
  }
  return rules
}

const mediaBlocks = mobileMediaBodies(css)
const mobileRules = mediaBlocks.flatMap(ruleBodies)

/** Declaration body of the rule with an exact selector inside a mobile block. */
function declsFor(selector: string): string {
  const matches = mobileRules.filter((rule) => rule.selector === selector)
  expect(
    matches.length,
    `expected a "${selector}" rule inside @media (max-width: 720px)`,
  ).toBeGreaterThan(0)
  return matches.map((rule) => rule.body).join('\n')
}

describe('public itinerary mobile layout', () => {
  it('has at least one max-width: 720px media block', () => {
    expect(mediaBlocks.length).toBeGreaterThan(0)
  })

  it('puts .pi-navigation in flow on two rows (position: static, column)', () => {
    const decls = declsFor('.pi-navigation')
    expect(decls).toMatch(/position:\s*static\b/)
    expect(decls).toMatch(/flex-direction:\s*column\b/)
  })

  it('keeps section tabs scrollable and the ride row unclipped', () => {
    expect(declsFor('.pi-navigation .pi-sections')).toMatch(/overflow-x:\s*auto\b/)
    const ride = declsFor('.pi-navigation-ride')
    expect(ride).toMatch(/width:\s*100%/)
    expect(ride).toMatch(/justify-content:\s*space-between\b/)
  })

  it('scrolls short day tiles at 128px instead of crushing them', () => {
    const track = declsFor('.pi-ribbon-track.pi-ribbon-track--short')
    expect(track).toMatch(/grid-template-columns:\s*max-content\b/)
    expect(track).toMatch(/overflow-x:\s*auto\b/)
    expect(declsFor('.pi-ribbon-track--short .pi-ribbon-days > li')).toMatch(
      /flex:\s*0\s+0\s+128px\b/,
    )
  })

  it('gives the ride timeline rail a mobile column gap', () => {
    expect(declsFor('.pi-ride-timeline .pi-tl-row')).toMatch(
      /column-gap:\s*var\(--space-3\)/,
    )
  })

  it('gives wrapped hero fact chips vertical padding and bounded radius', () => {
    const facts = ruleBodies(css).find((rule) => rule.selector === '.pi-hero-facts li')?.body ?? ''
    expect(facts).toMatch(/padding:\s*var\(--space-3\)\s+var\(--space-6\)/)
    expect(facts).toMatch(/border-radius:\s*var\(--radius\)/)
    expect(facts).not.toMatch(/border-radius:\s*var\(--radius-pill\)/)
  })
})

describe('public itinerary desktop balance', () => {
  it('sets a 248px minimum on day-grid columns', () => {
    const daygrid = ruleBodies(css).find((rule) => rule.selector === '.pi-page .sf-daygrid')?.body ?? ''
    expect(daygrid).toMatch(
      /grid-template-columns:\s*repeat\(\s*auto-fit\s*,\s*minmax\(\s*248px\s*,\s*1fr\s*\)\s*\)/,
    )
  })

  it('spans a lone before-you-go card across both grid columns', () => {
    const onlyChild = ruleBodies(css).find((rule) => rule.selector === '.pi-before-notes:only-child')?.body ?? ''
    expect(onlyChild).toMatch(/grid-column:\s*1\s*\/\s*-1\b/)
  })

  it('renders travel tips and warnings as separate before-you-go cards', () => {
    const cards = page.match(/<div className="pi-card pi-before-notes">[\s\S]*?<\/div>/g) ?? []
    expect(cards).toHaveLength(2)
    const [tipsCard = '', warningsCard = ''] = cards
    expect(tipsCard).toContain('Travel tips')
    expect(tipsCard).not.toContain('Warnings & assumptions')
    expect(warningsCard).toContain('Warnings & assumptions')
    expect(warningsCard).not.toContain('Travel tips')
  })
})

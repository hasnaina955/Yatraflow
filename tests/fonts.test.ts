// ============ Brand font supply chain ============
// Source pins for the self-hosted fonts. A missing weight or a re-added CDN
// link must fail here, not at render time.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { readCssSource } from '../scripts/css-source-graph.mjs'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8')

const html = read('index.html')
const main = read('src/main.tsx')
const css = readCssSource('src/styles.css')

const brandFonts = read('src/brand-fonts.css')

describe('brand fonts ship from the bundle, not a CDN', () => {
  it('index.html carries no font CDN reference — no preconnect, no stylesheet', () => {
    expect(html).not.toContain('fonts.googleapis.com')
    expect(html).not.toContain('fonts.gstatic.com')
  })

  it.each([
    ['sora', 'Sora', 500],
    ['plus-jakarta-sans', 'Plus Jakarta Sans', 400],
  ] as const)('ships all scripts and weights of %s under its brand name', (slug, family, first) => {
    expect(main).toContain("import './brand-fonts.css'")
    const pkg = '@fontsource-variable/' + slug
    const vendor = read('node_modules/' + pkg + '/index.css').trim()
    // Keep Fontsource's coverage, including Latin Extended for rupees.
    expect(brandFonts).toContain(vendor.replaceAll(" Variable'", "'").replaceAll('url(./files/', 'url(' + pkg + '/files/'))
    expect(vendor).toContain(`font-family: '${family} Variable'`)
    const blocks = [...vendor.matchAll(/font-weight: (\d+) (\d+);/g)]
    expect(blocks.length).toBeGreaterThan(1)
    for (const [, min, max] of blocks) {
      expect(Number(min)).toBeLessThanOrEqual(first)
      expect(Number(max)).toBeGreaterThanOrEqual(800)
    }
    expect(vendor).toContain('U+20AD-20C0')
  })

  it('styles.css keeps the family names the vendored @font-face rules declare', () => {
    expect(css).toContain("'Sora'")
    expect(css).toContain("'Plus Jakarta Sans'")
  })
})

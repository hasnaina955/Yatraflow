import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CALCULATOR_SLUGS, FEATURED_GUIDES, featuredGuide, guidesForCalculator } from '../src/lib/featuredGuides.js'
import { GUIDE_KEYWORD_ADDRESSES, extractGuideId, guidePath, isPublicGuideId } from '../src/lib/guideAddress.js'
import { moreLinksHTML, renderBodyHTML } from '../api/_publicBody.js'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const manifest = JSON.parse(read('../calculators/manifest.json'))

describe('featured guides', () => {
  it('gives each guide its keyword address, which resolves to its own id', () => {
    const ids = new Set<string>()
    for (const guide of FEATURED_GUIDES) {
      expect(isPublicGuideId(guide.id), guide.id).toBe(true)
      expect(guide.path, guide.id).toBe(`/trip/${GUIDE_KEYWORD_ADDRESSES[guide.id]}`)
      expect(guide.path, guide.id).toBe(guidePath(guide.id, guide.title))
      expect(extractGuideId(guide.path.slice('/trip/'.length)), guide.path).toBe(guide.id)
      expect(ids.has(guide.id), guide.id).toBe(false)
      ids.add(guide.id)
    }
  })

  it('gives a keyword address only to a featured guide', () => {
    expect(Object.keys(GUIDE_KEYWORD_ADDRESSES).sort()).toEqual(FEATURED_GUIDES.map(g => g.id).sort())
  })

  it('names only calculators that exist', () => {
    const slugs = manifest.calculators.map((c: { slug: string }) => c.slug)
    expect(Object.values(CALCULATOR_SLUGS).sort()).toEqual([...slugs].sort())
    for (const guide of FEATURED_GUIDES) {
      if (guide.calculator !== null) expect(Object.keys(CALCULATOR_SLUGS), guide.id).toContain(guide.calculator)
    }
  })

  it('links each calculator page to its guides, and the hub to every guide', () => {
    for (const [key, slug] of Object.entries(CALCULATOR_SLUGS)) {
      const html = read(`../public/${slug}/index.html`)
      for (const guide of guidesForCalculator(key)) expect(html, `${slug} → ${guide.path}`).toContain(`href="${guide.path}"`)
    }
    const hub = read('../public/trip-cost-calculators/index.html')
    for (const guide of FEATURED_GUIDES) expect(hub, guide.path).toContain(`href="${guide.path}"`)
  })

  it('links a guide card to Explore, its calculator and the hub', () => {
    const ladakh = moreLinksHTML({ id: 'pub_aed09cb9e3c5' })
    expect(ladakh).toContain('href="/explore"')
    expect(ladakh).toContain('href="/ladakh-trip-cost-calculator/"')
    expect(ladakh).toContain('href="/trip-cost-calculators/"')
    const other = moreLinksHTML({ id: 'pub_unknown123' })
    expect(other).toContain('href="/explore"')
    expect(other).not.toContain('-trip-cost-calculator/')
    expect(featuredGuide('pub_unknown123')).toBeNull()
  })

  it('puts the links inside the guide card body', () => {
    const html = renderBodyHTML({ id: 'pub_goa2026', title: 'Goa', premium_price_inr: null }, { days: [] }, '/pub/pub_goa2026')
    expect(html).toContain('href="/goa-trip-cost-calculator/"')
    expect(html.indexOf('href="/explore"')).toBeLessThan(html.indexOf('</main>'))
  })
})

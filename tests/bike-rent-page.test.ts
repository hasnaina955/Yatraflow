// ============ The Ladakh bike rent page and the links fixes (SEO review #5, #9, #10) ============
// Pins four things:
//   1. The page is a fresh render of calculators/bike-rent.mjs, with its own head and schema.
//   2. Every rate on the page comes from calculators/data/bike-rent.json, and the
//      Ladakh calculator's rent default is read from the same file, so the two
//      pages cannot disagree.
//   3. The page is linked from the Ladakh calculator, the hub, and the Ladakh and Spiti guides.
//   4. The FAQ and the creator pages have links from pages a crawler can read, and the
//      calculators and guides carry BreadcrumbList schema.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  BIKE_RENT_GUIDE_IDS, BIKE_RENT_PATH, FEATURED_CREATORS, FEATURED_GUIDES,
} from '../src/lib/featuredGuides.js'
import { guideBreadcrumbJsonLd, moreLinksHTML } from '../api/_publicBody.js'

const enginePath = '../calculators/engine.mjs'
const buildPath = '../scripts/build-calculators.mjs'
const bikeRentPath = '../calculators/bike-rent.mjs'
const engine: any = await import(enginePath)
const build: any = await import(buildPath)
const rent: any = await import(bikeRentPath)

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const html = read('../public/ladakh-bike-rent/index.html')
const data = rent.loadBikeRent()
const rendered = build.renderAll()
const ladakh = rendered.bySlug['ladakh-trip-cost-calculator']
const inr = (v: number) => `₹${v.toLocaleString('en-IN')}`
const ldBlocks = (page: string) =>
  [...page.matchAll(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/g)].map((m) => JSON.parse(m[1]))
const unescape = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')

describe('the bike rent page', () => {
  it('is committed exactly as the generator renders it', () => {
    expect(html).toBe(rendered.bikeRent)
  })

  it('has its own title, description, canonical and one h1', () => {
    const title = /<title>([^<]*)<\/title>/.exec(html)![1]
    expect(title).toBe('Manali to Leh Bike Rent Price: Leh, Manali, Delhi Rates')
    expect(title.length).toBeLessThanOrEqual(65)
    expect(html).toContain('<link rel="canonical" href="https://www.yatraflow.in/ladakh-bike-rent/">')
    expect(html).toContain('<meta property="og:url" content="https://www.yatraflow.in/ladakh-bike-rent/">')
    expect(html).toContain('<meta name="robots" content="index,follow">')
    expect(html.match(/<h1>/g)).toHaveLength(1)
    const description = /<meta name="description" content="([^"]*)">/.exec(html)![1]
    expect(description).toContain('Manali, Leh and Delhi')
    expect(description).not.toMatch(/\{|\}|undefined|NaN/)
  })

  it('reads the description figures from the rates file', () => {
    const description = unescape(/<meta name="description" content="([^"]*)">/.exec(html)![1])
    expect(description).toContain(`Classic 350 from about ${inr(rent.modelSpan(data, 'classic-350').low)}`)
    expect(description).toContain(`Himalayan 450 up to ${inr(rent.modelSpan(data, 'himalayan-450').high)}`)
  })

  it('carries WebPage, FAQPage and BreadcrumbList schema, and the FAQ matches the page', () => {
    const blocks = ldBlocks(html)
    expect(blocks.map((b) => b['@type']).sort()).toEqual(['BreadcrumbList', 'FAQPage', 'WebPage'])
    const faq = blocks.find((b) => b['@type'] === 'FAQPage')
    const summaries = [...html.matchAll(/<summary>([^<]*)<\/summary>/g)].map((m) => unescape(m[1]))
    const visible = [...html.matchAll(/<details class="faq"[^>]*>\n\s*<summary>[^<]*<\/summary>\n\s*<p>([\s\S]*?)<\/p>/g)]
      .map((m) => unescape(m[1].replace(/<[^>]+>/g, '')))
    expect(faq.mainEntity.map((e: any) => e.name)).toEqual(summaries.filter((q) => q !== 'Read the sources'))
    expect(faq.mainEntity.map((e: any) => e.acceptedAnswer.text)).toEqual(visible)
    const crumbs = blocks.find((b) => b['@type'] === 'BreadcrumbList')
    expect(crumbs.itemListElement.map((i: any) => i.item)).toEqual([
      'https://www.yatraflow.in/',
      'https://www.yatraflow.in/trip-cost-calculators/',
      'https://www.yatraflow.in/ladakh-trip-cost-calculator/',
      'https://www.yatraflow.in/ladakh-bike-rent/',
    ])
  })

  it('prints every rate in the table from the rates file, and "Not listed" for a gap', () => {
    const table = /<table class="rent-table">[\s\S]*?<\/table>/.exec(html)![0]
    for (const model of data.models) {
      const head = `<tr><th scope="row">${model.name}</th>`
      const start = table.indexOf(head)
      expect(start, model.key).toBeGreaterThan(-1)
      const row = table.slice(start + head.length, table.indexOf('</tr>', start))
      const cells = [...row.matchAll(/<td>(.*?)<\/td>/g)].map((m) => m[1])
      expect(cells).toHaveLength(data.towns.length)
      data.towns.forEach((town: any, i: number) => {
        const r = model.rates[town.key]
        const want = r ? (r.low === r.high ? inr(r.low) : `${inr(r.low)} – ${inr(r.high)}`) : '<span class="muted">Not listed</span>'
        expect(cells[i], `${model.key} ${town.key}`).toBe(want)
      })
    }
  })

  it('names a source for every town, and every source has a link', () => {
    const ids = new Set(data.sources.map((s: any) => s.id))
    for (const town of data.towns) {
      expect(ids.has(town.source), town.key).toBe(true)
      expect(html).toContain(`<li id="${town.source}">`)
    }
    for (const source of data.sources) expect(source.links.length, source.id).toBeGreaterThan(0)
    expect(data.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(html).toContain(`Rates last checked ${data.checked}`)
  })

  it('explains the Manali bike rule as reporting, with dates, and tells riders to get the terms in writing', () => {
    const section = /<h3 id="manali-rule">[\s\S]*?<\/section>/.exec(html)![0]
    expect(section).toContain('not legal advice')
    expect(section).toContain('July 2022')
    expect(section).toContain('May 2023')
    expect(section).toContain('get it in writing')
    expect(section).not.toMatch(/official tariff|government order says/i)
  })

  it('prices the worked example with the calculator engine, rented bikes picked', () => {
    const input = { ...engine.defaultInputs(ladakh), bike: 'rent' }
    const res = engine.calculate(ladakh, input)
    expect(input.bike).toBe('rent')
    const example = /<section class="quick" aria-labelledby="exampleTitle">[\s\S]*?<\/section>/.exec(html)![0]
    expect(example).toContain(engine.formatRange(res.group))
    expect(example).toContain(engine.formatRange(res.perPerson))
    expect(res.rows.find((r: any) => r.key === 'rent').active).toBe(true)
  })

  it('opens the calculator with Rented bikes picked and the shared rate', () => {
    const href = rent.rentedCalculatorHref(ladakh)
    expect(html).toContain(`href="${href}"`)
    const parsed = engine.parseInputs(ladakh, href.split('?')[1] ?? '')
    expect(parsed.bike).toBe('rent')
    const rate = rent.calculatorRentDefault(data)
    expect(parsed.rentLow).toBe(rate.low)
    expect(parsed.rentHigh).toBe(rate.high)
  })
})

describe('one rates file for the page and the calculator', () => {
  it('sets the Ladakh calculator rent default from the file', () => {
    const rate = rent.calculatorRentDefault(data)
    const line = ladakh.lines.find((l: any) => l.key === 'rent')
    expect(line.rate).toEqual(rate)
    // The range is the Classic 350 and Himalayan 411 over Manali and Leh.
    const picked = data.models.filter((m: any) => data.calculatorDefault.models.includes(m.key))
    const ends = picked.flatMap((m: any) => data.calculatorDefault.towns.map((t: string) => m.rates[t]))
    expect(rate.low).toBe(Math.min(...ends.map((r: any) => r.low)))
    expect(rate.high).toBe(Math.max(...ends.map((r: any) => r.high)))
  })

  it('leaves no rent placeholder or hard-coded old range in the Ladakh calculator copy', () => {
    const page = read('../public/ladakh-trip-cost-calculator/index.html')
    expect(page).not.toContain('{rentRange}')
    for (const f of ladakh.faqs) expect(f.a, f.q).not.toContain('{rentRange}')
    // The rent line names the file, not a rate of its own.
    const source = JSON.parse(read('../calculators/destinations/ladakh.json'))
    const line = source.lines.find((l: any) => l.key === 'rent')
    expect(line.rateFrom).toBe('bike-rent')
    expect(line.rate).toBeUndefined()
  })
})

describe('links to the bike rent page', () => {
  it('links from the Ladakh calculator rent hint and rent FAQ, and from the hub', () => {
    const page = read('../public/ladakh-trip-cost-calculator/index.html')
    expect(page.match(/href="\/ladakh-bike-rent\/"/g)!.length).toBeGreaterThanOrEqual(3)
    expect(read('../public/trip-cost-calculators/index.html')).toContain(`href="${BIKE_RENT_PATH}"`)
  })

  it('links from the Ladakh and Spiti guides, and from no other guide', () => {
    for (const guide of FEATURED_GUIDES) {
      const nav = moreLinksHTML({ id: guide.id })
      expect(nav.includes(`href="${BIKE_RENT_PATH}"`), guide.id).toBe(BIKE_RENT_GUIDE_IDS.includes(guide.id))
    }
    expect(FEATURED_GUIDES.filter((g) => BIKE_RENT_GUIDE_IDS.includes(g.id)).map((g) => g.path)).toEqual([
      '/trip/ladakh-itinerary-7-days',
      '/trip/spiti-valley-itinerary-7-days',
    ])
  })

  it('is listed in llms.txt and the sitemap', () => {
    expect(read('../public/llms.txt')).toContain('https://www.yatraflow.in/ladakh-bike-rent/')
    expect(read('../api/_sitemap.js')).toContain(`  '${BIKE_RENT_PATH}',`)
  })
})

describe('links to the FAQ and the creator pages (#9)', () => {
  const pages = [
    ...Object.keys(rendered.pages).map((slug) => read(`../public/${slug}/index.html`)),
    read('../public/trip-cost-calculators/index.html'),
    html,
  ]

  it('puts the FAQ and the creator rankings in every calculator footer', () => {
    for (const page of pages) {
      const foot = /<footer>[\s\S]*?<\/footer>/.exec(page)![0]
      expect(foot).toContain('href="/faq"')
      expect(foot).toContain('href="/creators"')
    }
  })

  it('links every featured creator page from the calculators and the guides', () => {
    for (const creator of FEATURED_CREATORS) {
      for (const slug of Object.keys(rendered.pages)) {
        expect(read(`../public/${slug}/index.html`), `${slug} → ${creator.path}`).toContain(`href="${creator.path}"`)
      }
    }
    const guideNav = moreLinksHTML({ id: FEATURED_GUIDES[0].id })
    expect(guideNav).toContain('href="/creators/yatraflow"')
    expect(guideNav).toContain('href="/faq"')
    // A trip that is not a featured guide is not YatraFlow's own, so it gets no brand link.
    expect(moreLinksHTML({ id: 'pub_someoneelse' })).not.toContain('/creators/yatraflow')
  })

  it('links the FAQ and the creator pages from the listing intros and the home footer', () => {
    const intros = read('../src/pages/ListingIntros.tsx')
    expect(intros).toContain("href: '/faq'")
    expect(intros).toContain('FEATURED_CREATORS.map')
    expect(read('../src/pages/Landing.tsx')).toContain("appLink('/faq')")
  })

  it('names only creator handles in the brand-safe form', () => {
    for (const creator of FEATURED_CREATORS) expect(creator.path).toBe(`/creators/${creator.handle}`)
  })
})

describe('BreadcrumbList on guides (#10)', () => {
  it('gives a guide home, Explore and its own page, in order', () => {
    const json = JSON.parse(guideBreadcrumbJsonLd({ title: 'Goa <north>' }, 'https://www.yatraflow.in/trip/goa-itinerary-4-days', 'https://www.yatraflow.in'))
    expect(json['@type']).toBe('BreadcrumbList')
    expect(json.itemListElement.map((i: any) => [i.position, i.item])).toEqual([
      [1, 'https://www.yatraflow.in/'],
      [2, 'https://www.yatraflow.in/explore'],
      [3, 'https://www.yatraflow.in/trip/goa-itinerary-4-days'],
    ])
    expect(json.itemListElement[2].name).toBe('Goa <north>')
    expect(guideBreadcrumbJsonLd({ title: '</script>' }, 'x', 'y')).not.toContain('</script>')
  })

  it('puts the hub in a BreadcrumbList too', () => {
    const blocks = ldBlocks(read('../public/trip-cost-calculators/index.html'))
    const crumbs = blocks.find((b) => b['@type'] === 'BreadcrumbList')
    expect(crumbs.itemListElement).toHaveLength(2)
  })
})

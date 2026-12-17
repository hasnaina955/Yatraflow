// ============ One address per static page (#1281) ============
// Each prerendered static page has one canonical address, without a trailing
// slash: the sitemap and the page's <link rel="canonical"> both use `/x`. The
// slash form `/x/` must give one permanent (308) redirect to `/x`, and `/x`
// must still rewrite to its prerendered file with no redirect, so no loop and
// no second crawlable address is possible.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compile, match, pathToRegexp } from 'path-to-regexp'
import { STATIC_PAGES } from '../src/prerender/static-pages'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

type Redirect = { source: string; destination: string; permanent?: boolean; statusCode?: number }
type Rewrite = { source: string; destination: string; has?: unknown[] }
const vercel = JSON.parse(read('vercel.json')) as { redirects: Redirect[]; rewrites: Rewrite[] }

/** The way Vercel anchors a route source. */
const options = { strict: true, sensitive: true, delimiter: '/' }

const PAGES = [
  'about', 'contact', 'creators', 'delete-account', 'explore', 'faq', 'for-creators',
  'how-it-works', 'privacy', 'refund', 'shipping', 'terms', 'updates',
]

/** Every redirect that matches the path, with its target. */
function redirectsFor(path: string) {
  return vercel.redirects.flatMap(rule => {
    const result = match<Record<string, string>>(rule.source, options)(path)
    return result ? [{ rule, target: compile(rule.destination)(result.params) }] : []
  })
}

/** The first rewrite that matches the path. Vercel applies the rewrites from top to bottom. */
function rewriteFor(path: string) {
  return vercel.rewrites.find(rule => !rule.has && pathToRegexp(rule.source, [], options).test(path))
}

/** The `${origin}/x` addresses the sitemap lists. */
function sitemapPaths(): string[] {
  const source = read('api/_sitemap.js')
  return [...source.matchAll(/escapeXml\(`\$\{origin\}(\/[a-z-]+\/?)`\)/g)].map(found => found[1])
}

describe('static pages redirect the slash form to the canonical address (#1281)', () => {
  it('covers every prerendered static page', () => {
    expect([...STATIC_PAGES.map(page => page.slug)].sort()).toEqual([...PAGES].sort())
  })

  it('lists every page in the sitemap without a trailing slash', () => {
    const listed = sitemapPaths()
    for (const page of PAGES) {
      expect(listed, page).toContain(`/${page}`)
      expect(listed, page).not.toContain(`/${page}/`)
    }
  })

  it.each(PAGES)('gives /%s/ exactly one permanent redirect to the address without the slash', page => {
    const found = redirectsFor(`/${page}/`)
    expect(found, `/${page}/`).toHaveLength(1)
    expect(found[0].target).toBe(`/${page}`)
    expect(found[0].rule.permanent === true || found[0].rule.statusCode === 308).toBe(true)
  })

  it.each(PAGES)('serves /%s from its prerendered file with no redirect', page => {
    expect(redirectsFor(`/${page}`), `/${page}`).toHaveLength(0)
    expect(rewriteFor(`/${page}`)?.destination).toBe(`/${page}/index.html`)
  })

  it.each(PAGES)('keeps no rewrite for the slash form of /%s', page => {
    expect(vercel.rewrites.some(rule => rule.source === `/${page}/`), `/${page}/`).toBe(false)
  })

  it('adds no redirect for the calculators, share links, guides or creator pages', () => {
    for (const path of [
      '/goa-trip-cost-calculator/', '/trip-cost-calculators/', '/ladakh-bike-rent/', '/i/', '/i/abc', '/c/abc',
      '/creators/hasnain', '/trip/goa-itinerary-4-days', '/api/share', '/api/share/', '/about/us', '/faq/x',
    ]) {
      expect(redirectsFor(path), path).toHaveLength(0)
    }
    expect(redirectsFor('/creators/hasnain/').map(found => found.target)).toEqual(['/creators/hasnain'])
    expect(redirectsFor('/trip/goa-itinerary-4-days/').map(found => found.target)).toEqual(['/trip/goa-itinerary-4-days'])
  })
})

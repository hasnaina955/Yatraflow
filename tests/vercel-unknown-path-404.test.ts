import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pathToRegexp } from 'path-to-regexp'
import { ROUTE_TABLE } from '../src/lib/routeTable'
import { WORKSPACE_TABS } from '../src/lib/workspaceHeader'

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8').replace(/\r\n/g, '\n')

interface Rewrite { source: string; destination: string }
interface Redirect { source: string; destination: string; permanent?: boolean }
const vercel = JSON.parse(read('../vercel.json')) as { rewrites: Rewrite[]; redirects: Redirect[] }
const catchAll = vercel.rewrites.find(r => r.destination === '/app.html')

/** The route a Vercel rewrite source matches, built the way the platform anchors it. */
const matcher = (source: string) => pathToRegexp(source, [], {
  strict: true,
  sensitive: true,
  delimiter: '/',
})

/** The concrete URLs one route-table pattern stands for: every `:name(a|b)`
 *  alternative, and a sample value for each bare `:name`. */
function examplesOf(pattern: string): string[] {
  const alternation = /:\w+\(([^)]+)\)/.exec(pattern)
  if (alternation) {
    return alternation[1].split('|').flatMap(value => examplesOf(pattern.replace(alternation[0], value)))
  }
  return [pattern.replace(/:\w+/g, 'sample-id')]
}

const parameterised = ROUTE_TABLE.filter(pattern => pattern.includes(':'))

describe('unknown paths return a real 404 (#1100)', () => {
  it('serves every route-table pattern through its static rewrite or the app shell', () => {
    expect(catchAll).toBeDefined()
    const catchRe = matcher(catchAll!.source)
    const staticPaths = vercel.rewrites
      .filter(r => r.destination.endsWith('/index.html'))
      .map(r => matcher(r.source))
    // A static page's slash form redirects to its canonical address (#1281).
    const fixedRedirects = new Map(vercel.redirects
      .filter(r => !r.source.includes(':'))
      .map(r => [r.source, r.destination]))
    for (const pattern of ROUTE_TABLE) {
      for (const example of examplesOf(pattern)) {
        for (const requested of [example, `${example}/`]) {
          const candidate = fixedRedirects.get(requested) ?? requested
          expect(catchRe.test(candidate) || staticPaths.some(rule => rule.test(candidate)), requested).toBe(true)
        }
      }
    }
  })

  it('serves supported trip tabs and paths with query strings', () => {
    const catchRe = matcher(catchAll!.source)
    const tabs = [...WORKSPACE_TABS.map(([key]) => key), 'suggestions', 'decisions']
    const paths = [
      ...tabs.flatMap(tab => [`/mytrips/trip-id/${tab}`, `/mytrips/trip-id/${tab}/`]),
      '/trip/spiti-valley-pub_usoazm90lrp',
      '/auth?code=example',
      '/claim?token=example',
    ]
    for (const path of paths) {
      expect(catchRe.test(new URL(path, 'https://example.test').pathname), path).toBe(true)
    }
  })

  it('does not send an unknown path to the app shell', () => {
    const catchRe = matcher(catchAll!.source)
    for (const path of [
      '/nope', '/wp-login.php', '/admin.php', '/.env', '/tripsx', '/newsletter', '/explore/x', '/faq/x', '/about/us',
      '/ladakh', '/goa-trip-cost-calculator/x', '/api/unknown',
      '/claim/anything', '/claim//', '/auth/anything', '/admin/anything',
      '/new/anything', '/trips/anything', '/profile/anything', '/purchases/anything',
      '/creator-hub/anything', '/dmca/anything',
      // A parameterised head without its parameter, and each example with an extra segment.
      ...parameterised.map(pattern => `/${pattern.split('/')[1]}`),
      ...parameterised.flatMap(pattern => examplesOf(pattern).map(example => `${example}/extra`)),
      '/trip/id/unknown-tab', '/trip/id/map/extra', '/trip//map',
      '/mytrips/id/unknown-tab', '/mytrips/id/map/extra', '/mytrips//map',
    ]) {
      expect(catchRe.test(path), path).toBe(false)
    }
  })

  it('redirects legacy /trip/<uuid>[/<tab>] to /mytrips/ without catching public guides', () => {
    // The other `/trip/` redirects are the fixed old guide addresses, pinned by
    // tests/guide-keyword-addresses.test.ts.
    const tripRedirects = vercel.redirects.filter(r => r.source.startsWith('/trip/:tripId'))
    expect(tripRedirects).toHaveLength(2)
    const matchers = tripRedirects.map(r => matcher(r.source))
    const uuid = '550e8400-e29b-41d4-a716-446655440000'
    expect(matchers[0].test(`/trip/${uuid}`)).toBe(true)
    expect(matchers[1].test(`/trip/${uuid}/map`)).toBe(true)
    expect(matchers.some(m => m.test('/trip/spiti-valley-pub_usoazm90lrp'))).toBe(false)
    expect(matchers.some(m => m.test('/trip/goa-itinerary-4-days'))).toBe(false)
    expect(matchers.some(m => m.test(`/trip/${uuid}/unknown-tab`))).toBe(false)
  })

  it('treats a path the route table does not name as a 404 (#1105)', () => {
    // `/trip` and `/mytrips` with no id are not routes: no table pattern matches them,
    // and the rewrite must not serve them either.
    for (const bare of ['/trip', '/mytrips']) {
      expect(ROUTE_TABLE.some(pattern => matcher(pattern).test(bare)), bare).toBe(false)
      expect(matcher(catchAll!.source).test(bare), bare).toBe(false)
    }
  })

  it('keeps the exempt paths off the shell', () => {
    const catchRe = matcher(catchAll!.source)
    for (const path of ['/sw.js', '/manifest.webmanifest', '/robots.txt', '/sitemap.xml', '/i/abc', '/c/abc', '/og/x.png']) {
      expect(catchRe.test(path), path).toBe(false)
    }
  })

  it('ships a noindex 404 page for Vercel to serve with the 404 status', () => {
    expect(existsSync(resolve(__dirname, '../public/404.html'))).toBe(true)
    const html = read('../public/404.html')
    expect(html).toContain('<meta name="robots" content="noindex">')
    expect(html).toContain('<h1>Page not found</h1>')
    expect(vercel.rewrites.some(r => r.destination === '/404.html')).toBe(false)
  })
})

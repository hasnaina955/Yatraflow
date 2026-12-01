import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pathToRegexp } from 'path-to-regexp'
import { ROUTED_SEGMENTS } from '../src/lib/routes'
import { WORKSPACE_TABS } from '../src/lib/workspaceHeader'

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8').replace(/\r\n/g, '\n')

interface Rewrite { source: string; destination: string }
const vercel = JSON.parse(read('../vercel.json')) as { rewrites: Rewrite[] }
const catchAll = vercel.rewrites.find(r => r.destination === '/app.html')

/** The route a Vercel rewrite source matches, built the way the platform anchors it. */
const matcher = (source: string) => pathToRegexp(source, [], {
  strict: true,
  sensitive: true,
  delimiter: '/',
})

const routeExamples: Readonly<Record<string, string>> = {
  created: '/created/trip-id',
  trip: '/trip/trip-id',
  pub: '/pub/some-slug',
  creator: '/creator/creator-id',
  share: '/share/abcDEF',
  join: '/join/CODE12',
  invite: '/invite/trip-id',
}

describe('unknown paths return a real 404 (#1100)', () => {
  it('serves every app route through its static rewrite or the app shell', () => {
    expect(catchAll).toBeDefined()
    const catchRe = matcher(catchAll!.source)
    const staticPaths = vercel.rewrites
      .filter(r => r.destination.endsWith('/index.html'))
      .map(r => matcher(r.source))
    for (const head of ROUTED_SEGMENTS) {
      const path = routeExamples[head] ?? `/${head}`
      for (const candidate of [path, `${path}/`]) {
        expect(catchRe.test(candidate) || staticPaths.some(rule => rule.test(candidate)), candidate).toBe(true)
      }
    }
  })

  it('serves supported trip tabs and paths with query strings', () => {
    const catchRe = matcher(catchAll!.source)
    const tabs = [...WORKSPACE_TABS.map(([key]) => key), 'suggestions', 'decisions']
    const paths = [
      ...tabs.flatMap(tab => [`/trip/trip-id/${tab}`, `/trip/trip-id/${tab}/`]),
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
      ...Object.entries(routeExamples).flatMap(([head, path]) => [`/${head}`, `${path}/extra`]),
      '/trip/id/unknown-tab', '/trip/id/map/extra', '/trip//map',
    ]) {
      expect(catchRe.test(path), path).toBe(false)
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

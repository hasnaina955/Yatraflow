// #1100: an unknown path must answer 404, not the 200 app shell. vercel.json
// sends only the real SPA route heads to /app.html. This test derives that list
// from src/App.tsx and src/lib/routes.ts, so a new route that is not added to the
// rewrite fails here, and a made-up path is never served the shell.
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8').replace(/\r\n/g, '\n')

interface Rewrite { source: string; destination: string }
const vercel = JSON.parse(read('../vercel.json')) as { rewrites: Rewrite[] }
const catchAll = vercel.rewrites.find(r => r.destination === '/app.html')

/** The route a Vercel rewrite source matches, built the way the platform anchors it. */
const matcher = (source: string) => new RegExp(`^${source}/?$`)

/** The first path segment each route in App.tsx answers for. */
function appRouteHeads(): string[] {
  const app = read('../src/App.tsx')
  const heads = new Set<string>()
  for (const m of app.matchAll(/parts\[0\] === '([a-z-]+)'/g)) heads.add(m[1])
  const sw = app.slice(app.indexOf('switch (parts[0])'))
  for (const m of sw.slice(0, sw.indexOf('default:')).matchAll(/case '([a-z-]+)':/g)) heads.add(m[1])
  const create = /CREATE_SEGMENT = '([a-z-]+)'/.exec(read('../src/lib/routes.ts'))
  if (create) heads.add(create[1])
  return [...heads].sort()
}

describe('unknown paths return a real 404 (#1100)', () => {
  it('finds the SPA catch-all rewrite', () => {
    expect(catchAll).toBeDefined()
  })

  it('reads a believable route list out of App.tsx', () => {
    const heads = appRouteHeads()
    for (const head of ['trips', 'new', 'trip', 'pub', 'creator', 'auth', 'claim', 'share', 'join', 'invite', 'dmca', 'creator-hub']) {
      expect(heads, head).toContain(head)
    }
  })

  it('serves every App route, either by its own static rewrite or by the app shell', () => {
    const catchRe = matcher(catchAll!.source)
    const explicit = new Set(vercel.rewrites.filter(r => r.destination !== '/app.html').map(r => r.source))
    for (const head of appRouteHeads()) {
      const served = catchRe.test(`/${head}`) || explicit.has(`/${head}`)
      expect(served, `/${head} has no rewrite`).toBe(true)
    }
  })

  it('keeps the deep links of the routes that carry ids and sub-paths', () => {
    const catchRe = matcher(catchAll!.source)
    for (const path of [
      '/trips', '/trips/', '/new', '/trip/abc123', '/trip/abc123/map', '/pub/some-slug', '/creator/2f1b1a52-0f0e-4c1e-9c31-6f5e1d4b7a90',
      '/creator-hub', '/auth', '/auth/', '/claim', '/share/abcDEF', '/join/CODE12', '/invite/2f1b1a52', '/dmca', '/profile', '/purchases',
      '/created/abc123', '/admin',
    ]) {
      expect(catchRe.test(path), path).toBe(true)
    }
  })

  it('does not send an unknown path to the app shell', () => {
    const catchRe = matcher(catchAll!.source)
    for (const path of [
      '/nope', '/wp-login.php', '/admin.php', '/.env', '/tripsx', '/newsletter', '/explore/x', '/faq/x', '/about/us',
      '/ladakh', '/goa-trip-cost-calculator/x', '/api/unknown',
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

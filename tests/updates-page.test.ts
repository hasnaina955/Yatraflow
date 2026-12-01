// ============ What's new page: route, footer link, entry order and copy rules ============
// The page lists recent releases for travellers. These tests pin how a reader
// reaches it (the route, the title, the footer link), that the entries run newest
// first, and that the copy makes no free, earnings or payout claim.
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { UpdatesPage } from '../src/pages/UpdatesPage'
import { pageMeta, isPrivateRoute, routeParts } from '../src/lib/pageTitle'
import {
  UPDATES_DESCRIPTION, UPDATES_ENTRIES, UPDATES_TITLE, formatUpdateDate,
} from '../src/lib/updatesContent'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const app = read('src/App.tsx')
const routes = read('src/lib/routes.ts')
const contentSource = read('src/lib/updatesContent.ts')
const markup = renderToStaticMarkup(createElement(UpdatesPage))

/** Compare two dotted versions numerically: positive when a is newer than b. */
function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

describe('the What’s new route', () => {
  it('is a lazy route the router names, beside the other static copy pages', () => {
    expect(app).toContain("const UpdatesPage = lazy(() => import('./pages/UpdatesPage')")
    expect(app).toContain("} else if (parts[0] === 'updates') {")
    expect(app).toContain('<UpdatesPage />')
    expect(routes).toMatch(/\n {2}'updates',\n/)
  })

  it('carries the approved title and description the router applies to /updates', () => {
    expect(UPDATES_TITLE).toBe('What’s new · YatraFlow')
    expect(pageMeta(['updates'])).toEqual({ title: UPDATES_TITLE, description: UPDATES_DESCRIPTION })
  })

  it('is a public page, so it is not marked private or noindex', () => {
    expect(isPrivateRoute(routeParts('/updates'))).toBe(false)
  })

  it('is reachable on a direct load through the SPA rewrite allowlist', () => {
    expect(read('vercel.json')).toContain('|dmca|updates|claim|')
  })
})

describe('the footer link', () => {
  it('links What’s new to /updates through appLink, right after the FAQ link', () => {
    expect(app).toMatch(
      /\{\.\.\.appLink\('\/faq'\)\}>FAQ<\/a><\/li>\s*<li><a className="footer-link" \{\.\.\.appLink\('\/updates'\)\}>What’s new<\/a><\/li>/,
    )
  })
})

describe('the entries', () => {
  it('lists releases newest first, by version and by date', () => {
    for (let i = 1; i < UPDATES_ENTRIES.length; i++) {
      const newer = UPDATES_ENTRIES[i - 1]
      const older = UPDATES_ENTRIES[i]
      expect(compareVersions(newer.version, older.version), `${newer.version} before ${older.version}`).toBeGreaterThan(0)
      expect(newer.date >= older.date, `${newer.date} before ${older.date}`).toBe(true)
    }
  })

  it('has one entry per version, with a title and two to four bullets', () => {
    const versions = UPDATES_ENTRIES.map(entry => entry.version)
    expect(new Set(versions).size).toBe(versions.length)
    for (const entry of UPDATES_ENTRIES) {
      expect(entry.title.length, entry.version).toBeGreaterThan(0)
      expect(entry.bullets.length, entry.version).toBeGreaterThanOrEqual(2)
      expect(entry.bullets.length, entry.version).toBeLessThanOrEqual(4)
    }
  })

  it('carries no free, earnings or payout claim in any entry, title or description', () => {
    const copy = JSON.stringify(UPDATES_ENTRIES) + UPDATES_TITLE + UPDATES_DESCRIPTION
    expect(copy).not.toMatch(/free/i)
    expect(copy).not.toMatch(/\bearn/i)
    expect(copy).not.toMatch(/payout/i)
  })

  it('renders every title once, under the page heading', () => {
    expect(markup).toContain('<h1')
    expect(markup).toContain('What’s new')
    for (const entry of UPDATES_ENTRIES) {
      expect(markup.split(entry.title).length - 1, entry.title).toBe(1)
    }
  })

  it('shows each release date the way a reader writes it', () => {
    expect(formatUpdateDate('2026-11-30')).toBe('30 Nov 2026')
    expect(formatUpdateDate('2026-11-18')).toBe('18 Nov 2026')
  })

  it('keeps the source free of em dashes, as the copy gate requires', () => {
    expect(contentSource).not.toContain('—')
  })
})

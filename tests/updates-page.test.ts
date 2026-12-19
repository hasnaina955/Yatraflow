// ============ What's new page: route, footer link, entry order, kind tags and copy rules ============
// The page lists recent releases for travellers. These tests pin how a reader
// reaches it (the route, the title, the footer link), that the entries run newest
// first, that every bullet carries a valid kind with a text label, and that the
// copy makes no free, earnings or payout claim.
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ARCHIVED_RELEASES, EARLY_MILESTONES } from '../src/lib/updatesArchive'
import { UpdatesPage } from '../src/pages/UpdatesPage'
import { pageMeta, isPrivateRoute, routeParts } from '../src/lib/pageTitle'
import {
  UPDATE_KIND_LABEL, UPDATES_DESCRIPTION, UPDATES_ENTRIES, UPDATES_SKIPPED_VERSIONS, UPDATES_TITLE,
  formatUpdateDate,
  groupUpdatesByMonth,
} from '../src/lib/updatesContent'
import { ROUTED_SEGMENTS } from '../src/lib/routes'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const app = read('src/App.tsx')
const contentSource = read('src/lib/updatesContent.ts')
const archiveSources = read('src/lib/updatesArchive.ts') + read('src/pages/UpdatesArchive.tsx')
const pageSource = read('src/pages/UpdatesPage.tsx')
const css = read('src/styles/pages/content-pages.css')
const releaseCss = css.slice(css.indexOf("/* ---------- What's new"), css.indexOf('/* ---------- How it works'))
const markup = renderToStaticMarkup(createElement(UpdatesPage))
const visibleText = markup.replace(/<[^>]+>/g, ' ')
const allBullets = UPDATES_ENTRIES.flatMap(entry => entry.bullets)
const KINDS = ['new', 'better', 'fixed'] as const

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
    // The router's segment list comes from the route table (#1105), so check
    // the value the router reads, not a line of source text.
    expect(ROUTED_SEGMENTS).toContain('updates')
  })

  it('carries the approved title and description the router applies to /updates', () => {
    expect(UPDATES_TITLE).toBe('What’s new · YatraFlow')
    expect(pageMeta(['updates'])).toEqual({ title: UPDATES_TITLE, description: UPDATES_DESCRIPTION })
  })

  it('is a public page, so it is not marked private or noindex', () => {
    expect(isPrivateRoute(routeParts('/updates'))).toBe(false)
  })

  it('is reachable on a direct load through its own prerendered rewrite, not the SPA catch-all', () => {
    const vercel = JSON.parse(read('vercel.json')) as {
      rewrites: { source: string; destination: string }[]
      redirects: { source: string; destination: string; permanent?: boolean }[]
    }
    expect(vercel.rewrites).toContainEqual({ source: '/updates', destination: '/updates/index.html' })
    expect(vercel.redirects).toContainEqual({ source: '/updates/', destination: '/updates', permanent: true })
    expect(read('vercel.json')).toContain('|dmca|claim|')
  })
})

describe('the release list', () => {
  it('lists the version in package.json, or names it as skipped on purpose', () => {
    const shipped = (JSON.parse(read('package.json')) as { version: string }).version
    const newest = UPDATES_ENTRIES[0]?.version
    expect(
      newest === shipped || UPDATES_SKIPPED_VERSIONS.includes(shipped),
      'package.json is at ' + shipped + ', but the newest What’s new entry is ' + String(newest) + '. ' +
        'Add a release entry for ' + shipped + ' to UPDATES_ENTRIES in src/lib/updatesContent.ts, in traveller wording with a kind for each bullet. ' +
        'If no traveller sees a change, add ' + shipped + ' to UPDATES_SKIPPED_VERSIONS instead.',
    ).toBe(true)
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

  it('carries no free, earnings or payout claim in any text the page shows', () => {
    const copy = [UPDATES_TITLE, UPDATES_DESCRIPTION, ...UPDATES_ENTRIES.flatMap(entry => [entry.title, ...entry.bullets.map(bullet => bullet.text)]), visibleText].join('\n')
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
    expect(archiveSources).not.toContain('—')
    expect(pageSource).not.toContain('—')
  })
})

describe('the kind tags', () => {
  it('gives every bullet a valid kind and a non-empty text', () => {
    for (const entry of UPDATES_ENTRIES) {
      for (const bullet of entry.bullets) {
        expect(KINDS, `${entry.version}: ${bullet.text}`).toContain(bullet.kind)
        expect(bullet.text.trim().length, entry.version).toBeGreaterThan(0)
      }
    }
  })

  it('tags the three fixes the copy names as fixed', () => {
    const kindOf = (phrase: string) => allBullets.find(bullet => bullet.text.includes(phrase))?.kind
    expect(kindOf('Invite previews no longer show trip details to people who are not signed in')).toBe('fixed')
    expect(kindOf('A downloaded trip file no longer includes the join code or the crew list')).toBe('fixed')
    expect(kindOf('A removed trip member needs an owner to restore their access')).toBe('fixed')
  })

  it('renders a text label on every chip, beside its icon, so colour is not the only cue', () => {
    expect(markup.split('class="updates-chip ').length - 1).toBe(allBullets.length)
    for (const kind of KINDS) {
      // Plain string slicing, not a RegExp built from data.
      const start = markup.indexOf(`updates-chip updates-chip--${kind}"`)
      expect(start, kind).toBeGreaterThan(-1)
      const chip = markup.slice(start, markup.indexOf('</span>', start) + '</span>'.length)
      expect(chip.endsWith(`${UPDATE_KIND_LABEL[kind]}</span>`), `${kind}: ${chip}`).toBe(true)
    }
  })
})

describe('the layout', () => {
  it('has one h1, one h2 per recent release and two history sections', () => {
    expect(markup.match(/<h1\b/g)?.length).toBe(1)
    expect(markup.match(/<h2\b/g)?.length).toBe(UPDATES_ENTRIES.length + 2)
  })

  it('makes the newest release the featured card, with a Latest badge', () => {
    expect(markup.match(/updates-item updates-item--featured/g)?.length).toBe(1)
    expect(markup).toContain('>Latest<')
  })

  it('computes the release count and each month count from the data', () => {
    expect(visibleText).toContain(`${UPDATES_ENTRIES.length + ARCHIVED_RELEASES.length} releases`)
    for (const month of groupUpdatesByMonth(UPDATES_ENTRIES)) {
      expect(markup).toContain(`<span>${month.label}</span><span class="updates-month-count">${month.count}</span>`)
    }
  })

  it('keeps each release id, so existing deep links still land', () => {
    for (const entry of UPDATES_ENTRIES) {
      expect(markup).toContain(`id="v${entry.version}"`)
    }
  })

  it('lists months only in the jump rail, each linking to its newest release', () => {
    const months = groupUpdatesByMonth(UPDATES_ENTRIES)
    expect(markup.match(/class="updates-month(?: updates-month--active)?"/g)?.length).toBe(months.length)
    for (const month of months) {
      expect(markup).toContain(`href="#v${month.firstVersion}"`)
    }
  })

  it('closes with a band that links to /faq through appLink and sends feedback through feedbackHref', () => {
    expect(markup).toContain('>Questions or feedback?<')
    expect(markup).toContain('>Send feedback<')
    expect(pageSource).toContain("{...appLink('/faq')}")
    expect(pageSource).toContain('feedbackHref()')
  })
})

describe('the release archive', () => {
  const records = [...UPDATES_ENTRIES, ...ARCHIVED_RELEASES]
  const ledger = Array.from(read('CHANGELOG.md').matchAll(/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/gm),
    ([, version, date]) => ({ version, date }))

  it('covers dated releases in ledger order, without mixing in a separate native version track', () => {
    expect(records.map(({ version, date }) => ({ version, date }))).toEqual(
      ledger.filter(({ version }) => !UPDATES_SKIPPED_VERSIONS.includes(version)),
    )
  })

  it('prerenders a dated, linkable row for every archived release', () => {
    for (const release of ARCHIVED_RELEASES) {
      expect(markup.split(`id="v${release.version}"`).length - 1).toBe(1)
      expect(markup).toContain(`href="#v${release.version}"`)
      expect(markup).toContain(release.title)
      expect(markup).toContain(release.summary)
      expect(release.summary.trim()).not.toBe('')
    }
  })

  it('links to each archive month and groups earlier milestones without assigning an exact day', () => {
    const monthKeys = new Set(ARCHIVED_RELEASES.map(release => release.date.slice(0, 7)))
    expect(markup).toContain('href="#release-archive"')
    expect(markup).toContain('href="#early-milestones"')
    expect(markup).toContain('href="#latest-updates"')
    for (const key of monthKeys) {
      expect(markup).toContain(`href="#archive-${key}"`)
      expect(markup).toContain(`id="archive-${key}"`)
    }
    for (const milestone of EARLY_MILESTONES) {
      expect(markup).toContain(milestone.versions)
      expect(markup).toContain(milestone.period)
    }
  })
})

describe('the jump rail months', () => {
  it('groups releases by month, newest month first, with a count for each', () => {
    const sample = [
      { version: '1.2.0', date: '2026-12-02', title: 'a', bullets: [] },
      { version: '1.1.0', date: '2026-11-30', title: 'b', bullets: [] },
      { version: '1.0.1', date: '2026-11-02', title: 'c', bullets: [] },
    ]
    expect(groupUpdatesByMonth(sample)).toEqual([
      { key: '2026-12', label: 'December 2026', count: 1, firstVersion: '1.2.0' },
      { key: '2026-11', label: 'November 2026', count: 2, firstVersion: '1.1.0' },
    ])
  })
})

describe('motion on the tokens', () => {
  it('runs the jump links on the fast token and the active month on the med glide', () => {
    expect(releaseCss).toMatch(
      /\.updates-month \{[^}]*transition: background-color var\(--motion-fast\) var\(--ease-paper\), color var\(--motion-fast\) var\(--ease-paper\);/,
    )
    expect(releaseCss).toMatch(
      /\.updates-month--active,\s*\.updates-month--active:hover \{[^}]*transition: background-color var\(--motion-med\) var\(--ease-glide\), color var\(--motion-med\) var\(--ease-glide\);/,
    )
  })

  it('declares no raw duration in the What’s new rules', () => {
    expect(releaseCss).not.toMatch(/\d(?:\.\d+)?m?s\b/)
  })
})

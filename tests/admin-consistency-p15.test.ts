// ============ P15 - the admin console reads like the catalog pages ============
// The page moved onto the shared page scope, header, tab row, card skin and
// state blocks. These pins read the shipped source, so a later page pass that
// undoes one of them fails here instead of in a screenshot review.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { readCssSource } from '../scripts/css-source-graph.mjs'

const page = readFileSync(new URL('../src/pages/AdminPage.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const analytics = readFileSync(new URL('../src/components/admin/AdminAnalyticsTab.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const tripsTab = readFileSync(new URL('../src/components/admin/AdminTripsTab.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const css = readCssSource('src/styles.css')
const tabsCss = readCssSource('src/styles/pages/admin-tabs.css')
const baseline = JSON.parse(
  readFileSync(new URL('./page-consistency-baseline.json', import.meta.url), 'utf8'),
) as { pageRootAllowlist: string[]; pageFiles: Record<string, Record<string, number>> }

const inlineStyles = [...page.matchAll(/style=\{\{/g)].length

describe('P15 — the page scope, the header and the tab row', () => {
  it('carries the page scope, and the allowlist entry is gone', () => {
    expect(page).toMatch(/className="container yf-page form-page page-enter adm-page"/)
    expect(baseline.pageRootAllowlist).not.toContain('src/pages/AdminPage.tsx')
  })

  it('uses the shared header, with the audit boundary visible', () => {
    expect(page).toMatch(/import \{ PageHeader \} from '\.\.\/components\/page\/PageHeader'/)
    expect(page).toMatch(/<PageHeader\s+headline=/)
    expect(page).toMatch(/headline=\{\{ lead: 'Master admin' \}\}/)
    expect(page).toContain('The audit log records console actions. Changes made in the regular workspace are outside that log.')
    expect(page).not.toMatch(/<h1[\s>]/)
  })

  it('switches sections with the tablist tabs, not a hand-rolled pill row', () => {
    expect(page).toMatch(/<SegmentedTabs semantics="tablist" className="tabbar yf-tabbar adm-tabs" label="Admin sections"\s+ink/)
    expect(page).toMatch(/id: `admin-tab-\$\{key\}`, controls: 'admin-panel'/)
    expect(page).toMatch(/<div id="admin-panel" role="tabpanel" aria-labelledby=\{`admin-tab-\$\{tab\}`\}>/)
    expect(page).not.toContain("from '../hooks/useTablist'")
    expect(page).not.toContain('role="tablist" aria-label="Admin sections"')
  })

  it('keeps the visibility filter a group, not a second tablist', () => {
    expect(tripsTab).toMatch(/<AdminFilterChips[\s\S]*?label="Visibility filter"/)
  })
})

describe('P15 — the analytics sections sit on the master-dashboard card skin', () => {
  it('wraps each section in AdminTabCard with eyebrow and title', () => {
    const cards = [...analytics.matchAll(/<AdminTabCard\b/g)].length
    expect(cards).toBe(4)
    expect(analytics).toContain('<AdminCampaignAttribution />')
    expect(analytics).toContain('title="Platform revenue"')
  })

  it('the shared tab card and section tokens stay defined', () => {
    expect(tabsCss).toMatch(/\.admt-card \{[^}]*border-radius: 22px;/)
    expect(css).toMatch(/\.adm-section \{ padding: var\(--space-8\); \}/)
    expect(css).toMatch(/\.adm-section \+ \.adm-section \{ margin-top: var\(--space-8\); \}/)
  })

  it('the states in a section are compact blocks', () => {
    expect(page).not.toMatch(/<StateBlock(?![^>]*size="compact")/)
    expect(analytics).not.toMatch(/<StateBlock(?![^>]*size="compact")/)
  })
})

describe('P15 — AdminPage inline style count matches baseline', () => {
  it('is zero in the refactored shell, and the baseline says zero', () => {
    expect(inlineStyles).toBe(0)
    expect(baseline.pageFiles['src/pages/AdminPage.tsx'].inlineStyle).toBe(0)
  })
})

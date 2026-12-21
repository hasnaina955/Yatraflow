import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { AdminAuditEntry } from '../src/store/store'
import {
  activeCreateFunnelEvents,
  cacheFigureFor,
  createFunnelEventLabel,
  formatCreateFunnelTemplatePicks,
  shouldSuppressRevenueTotals,
} from '../src/components/admin/AdminAnalyticsTab'
import {
  auditActionLabel,
  auditInitials,
  auditSorts,
  filterAndSortAudit,
  formatAuditDetail,
  formatAuditTarget,
} from '../src/components/admin/AdminAuditTab'
import { ADMIN_REVENUE_LIMIT } from '../src/lib/unlock'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function codeOf(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !/^\s*(\/\/|--)/.test(line))
    .join('\n')
}

describe('AdminAnalyticsTab pure helpers', () => {
  it('keeps loading and failed figures separate from real values', () => {
    expect(cacheFigureFor('42%', 'ready')).toBe('42%')
    expect(cacheFigureFor('42%', 'reading')).toBe('Loading…')
    expect(cacheFigureFor('42%', 'failed')).toBe('Unavailable')
  })

  it('suppresses fee and net totals at the revenue read cap', () => {
    expect(shouldSuppressRevenueTotals('ready', 0, false)).toBe(false)
    expect(shouldSuppressRevenueTotals('ready', ADMIN_REVENUE_LIMIT - 1, false)).toBe(false)
    expect(shouldSuppressRevenueTotals('ready', ADMIN_REVENUE_LIMIT, false)).toBe(true)
    expect(shouldSuppressRevenueTotals('ready', 1, true)).toBe(true)
    expect(shouldSuppressRevenueTotals('loading', ADMIN_REVENUE_LIMIT, true)).toBe(false)
    expect(shouldSuppressRevenueTotals('error', ADMIN_REVENUE_LIMIT, true)).toBe(false)
  })

  it('formats create funnel events and template picks', () => {
    expect(createFunnelEventLabel('moment_invite_sent')).toBe('Share destination opened')
    expect(createFunnelEventLabel('started')).toBe('Started')
    expect(createFunnelEventLabel('draft_resumed')).toBe('Draft resumed')
    expect(activeCreateFunnelEvents({
      started: 3,
      template_picked: 0,
      submitted: 2,
      abandoned: 1,
    })).toEqual([
      ['started', 3],
      ['submitted', 2],
      ['abandoned', 1],
    ])
    const templates = [
      { templateId: 't1', picks: 6 },
      { templateId: 't2', picks: 5 },
      { templateId: 't3', picks: 4 },
      { templateId: 't4', picks: 3 },
      { templateId: 't5', picks: 2 },
      { templateId: 't6', picks: 1 },
    ]
    expect(formatCreateFunnelTemplatePicks(templates)).toBe('t1 (6), t2 (5), t3 (4), t4 (3), t5 (2)')
    expect(formatCreateFunnelTemplatePicks([])).toBe('')
  })
})

describe('AdminAuditTab pure helpers', () => {
  const users = new Map([
    ['u1', 'Asha Rao'],
    ['u2', 'Karan Dev'],
  ])
  const rows: AdminAuditEntry[] = [
    {
      id: '1', actorId: 'u1', action: 'user.disable', targetType: 'user', targetId: 'u2',
      detail: { disabled: true }, at: 1000,
    },
    {
      id: '2', actorId: 'u2', action: 'content.unpublish', targetType: 'trip', targetId: 'trip-12345678',
      detail: { reason: 'copyright' }, at: 2000,
    },
    {
      id: '3', actorId: 'u1', action: 'claim.approve', targetType: 'claim', targetId: 'claim-1',
      detail: {}, at: 3000,
    },
    {
      id: '4', actorId: 'u1', action: 'user.disable', targetType: 'user', targetId: 'u2',
      detail: { disabled: false }, at: 4000,
    },
  ]

  it('filters by action, actor, target type, target ID, and target user name', () => {
    expect(filterAndSortAudit(rows, users, 'user.disable', 'newest').map(row => row.id)).toEqual(['4', '1'])
    expect(filterAndSortAudit(rows, users, '  ASHA  ', 'newest').map(row => row.id)).toEqual(['4', '3', '1'])
    expect(filterAndSortAudit(rows, users, 'karan', 'newest').map(row => row.id)).toEqual(['4', '2', '1'])
    expect(filterAndSortAudit(rows, users, 'trip-123', 'newest').map(row => row.id)).toEqual(['2'])
    expect(filterAndSortAudit(rows, users, 'claim-1', 'newest').map(row => row.id)).toEqual(['3'])
  })

  it('keeps action codes searchable alongside labels, trip titles, record IDs and details', () => {
    const trips = new Map([['trip-12345678', 'Varkala beach']])
    expect(auditActionLabel('user.disable')).toBe('Disabled account')
    expect(auditActionLabel('trip.remove_member')).toBe('Removed trip member')
    expect(auditActionLabel('other.new_event')).toBe('Other new event')
    expect(filterAndSortAudit(rows, users, 'disabled account', 'newest').map(row => row.id)).toEqual(['4', '1'])
    expect(filterAndSortAudit(rows, users, 'varkala', 'newest', trips)).toEqual([rows[1]])
    expect(filterAndSortAudit(rows, users, 'copyright', 'newest')).toEqual([rows[1]])
    const removed = { ...rows[1], id: 'event-abc', detail: { name: 'Old trip title' } }
    expect(filterAndSortAudit([removed], users, 'old trip', 'newest', trips)).toEqual([removed])
    expect(filterAndSortAudit([removed], users, 'event-abc', 'newest')).toEqual([removed])
    expect(filterAndSortAudit(rows, users, 'no results', 'newest')).toEqual([])
  })

  it('sorts newest, oldest, and action with newest tie breaks', () => {
    expect(filterAndSortAudit(rows, users, '', 'newest').map(row => row.id)).toEqual(['4', '3', '2', '1'])
    expect(filterAndSortAudit(rows, users, '', 'oldest').map(row => row.id)).toEqual(['1', '2', '3', '4'])
    expect(filterAndSortAudit(rows, users, '', 'action').map(row => row.id)).toEqual(['3', '2', '4', '1'])
    const changed = { ...rows[2], action: 'user.set_creator' }
    expect(filterAndSortAudit([rows[0], changed], users, '', 'action')).toEqual([changed, rows[0]])
    expect(auditSorts).toEqual([
      ['newest', 'Newest first'],
      ['oldest', 'Oldest first'],
      ['action', 'Action A–Z'],
    ])
  })

  it('formats audit detail and target values honestly', () => {
    expect(formatAuditDetail({
      reason: 'copyright', count: 3, list: ['a', 'b'], empty: null,
    })).toBe('reason: copyright · count: 3 · list: ["a","b"] · empty: null')
    expect(formatAuditDetail({ long: 'x'.repeat(81), nested: { key: 1 } }))
      .toBe(`long: ${'x'.repeat(81)} · nested: {"key":1}`)
    expect(formatAuditDetail({})).toBe('Not available')
    expect(formatAuditTarget({ targetType: 'user', targetId: '1234567890' })).toBe('user · 12345678')
    expect(formatAuditTarget({ targetType: null, targetId: null })).toBe('Not available')
    expect(formatAuditTarget({ targetType: 'trip', targetId: null })).toBe('trip')
    expect(auditInitials('Asha Rao')).toBe('AR')
    expect(auditInitials('Asha')).toBe('AS')
    expect(auditInitials('  ')).toBe('?')
  })
})

describe('Admin Analytics and Audit source contracts', () => {
  const analytics = codeOf(read('../src/components/admin/AdminAnalyticsTab.tsx'))
  const audit = codeOf(read('../src/components/admin/AdminAuditTab.tsx'))
  const campaign = codeOf(read('../src/components/admin/AdminCampaignAttribution.tsx'))
  const css = read('../src/styles/pages/admin-analytics-audit.css')

  it('keeps the four Analytics cards and wraps every numeric table', () => {
    expect(analytics.match(/<AdminTabCard\b/g)).toHaveLength(4)
    expect(analytics).toContain('className="admt-stack admaa-analytics"')
    expect(analytics).toContain('title="Funnel & growth"')
    expect(analytics).toContain('title="Platform revenue"')
    expect(analytics).toContain('title="Create funnel: last 30 days"')
    expect(analytics.match(/<AdminTableFrame\b/g)).toHaveLength(5)
    expect(analytics.match(/<table\b/g)).toHaveLength(5)
    expect(analytics.match(/<AdminWellStat\b/g)).toHaveLength(12)
  })

  it('keeps Analytics read guards, retry paths, and honest figures', () => {
    expect(analytics).toContain('computeFunnel')
    expect(analytics).toContain('computeGrowthSeries')
    expect(analytics).toContain("feedsRead === 'ready'")
    expect(analytics).toContain("feedsRead === 'reading'")
    expect(analytics).toContain("feedsRead === 'failed'")
    expect(analytics).toContain("return read === 'ready' ? value : read === 'reading' ? 'Loading…' : 'Unavailable'")
    expect(analytics).toContain('resumeSync()')
    expect(analytics).toContain('formatAdminFunnelSnapshot')
    expect(analytics).toContain('aria-label="Funnel snapshot"')
    expect(analytics).toContain('fetchAdminShareAttribution(ADMIN_ATTRIBUTION_DAYS)')
    expect(analytics).toContain('setAttrAttempt(a => a + 1)')
    expect(analytics).toContain('adminShareSource(row.source)')
    expect(analytics).toContain('Share attribution · Last ${ADMIN_ATTRIBUTION_DAYS} days')
    expect(analytics).toContain('useAdminRevenue()')
    expect(analytics).not.toContain('fetchAdminRevenue(')
    expect(analytics).toContain('platformRevenue(revenue.rows, pubTitle)')
    expect(analytics).toContain('revenue.truncated')
    expect(analytics).toContain('role="note"')
    expect(analytics.match(/revenueTruncated \? 'Unavailable'/g)).toHaveLength(2)
    expect(analytics.match(/<RevenueCells row=\{p\} truncated=\{revenueTruncated\}/g)).toHaveLength(2)
    expect(analytics).toContain('truncated ? unavailable : formatInr(row.feeInr)')
    expect(analytics).toContain('truncated ? unavailable : formatInr(row.netInr)')
    expect(analytics).toContain('Fee and net totals are unavailable without the full sales history.')
    expect(analytics).toMatch(/actions=\{revenue.status === 'ready' \? \([\s\S]*?aria-label="Refresh revenue"[\s\S]*?onClick=\{revenue.retry\}/)
    expect(analytics).toContain('aria-label="Platform revenue"')
    expect(analytics).toContain('Platform revenue by week')
    expect(analytics).toContain('Revenue by publication')
    expect(analytics).toContain('books.publications.map')
    expect(analytics).toContain('creatorName(p.creatorId)')
    expect(analytics).toContain('fetchCreateFunnelEvents()')
    expect(analytics).toContain('deriveCreateFunnel(cfRows)')
    expect(analytics).toContain('setCfAttempt(a => a + 1)')
    expect(analytics).toContain('directional')
    expect(analytics).toContain("cf.phase === 'ready' && createEvents.length === 0")
    expect(analytics).toContain("cf.phase === 'ready' && cfStats && createEvents.length > 0")
  })

  it('shows revenue before growth and groups both attribution reports together', () => {
    const shareAt = analytics.indexOf('Share attribution · Last')
    const campaignAt = analytics.indexOf('<AdminCampaignAttribution />')
    const revenueAt = analytics.indexOf('title="Platform revenue"')
    expect(shareAt).toBeGreaterThan(-1)
    expect(campaignAt).toBeGreaterThan(shareAt)
    expect(revenueAt).toBeGreaterThan(-1)
    expect(revenueAt).toBeLessThan(analytics.indexOf('title="Funnel & growth"'))
    expect(analytics.indexOf('title="Funnel & growth"')).toBeLessThan(shareAt)
  })

  it('keeps the Campaign card, table frame, toggle, abort guards, and privacy copy', () => {
    expect(campaign).toContain('AdminTabCard')
    expect(campaign).toContain('eyebrow="Attribution"')
    expect(campaign).toContain('title="Campaign attribution"')
    expect(campaign).toContain('AdminTableFrame')
    expect(campaign).toContain('semantics="toggle"')
    expect(campaign).toContain('ADMIN_CAMPAIGN_DAYS')
    expect(campaign).toContain('ADMIN_CAMPAIGN_DEFAULT_DAYS')
    expect(campaign).toContain('controller.signal.aborted')
    expect(campaign).toContain('ticket !== generation.current')
    expect(campaign).toContain('setState(LOADING)')
    expect(campaign).toContain('toCampaignLabel(group)')
    expect(campaign).toContain('adm-campaign-name')
    expect(campaign).toContain('adm-campaign-table')
    expect(campaign).toContain('A signup goes to the first campaign visit recorded in that browser.')
    expect(campaign).toContain('Visitor and signup identities stay private.')
    expect(campaign).not.toMatch(/<select\b/)
    expect(campaign).not.toContain('useIsAdmin')
  })

  it('keeps the Audit card, refresh paths, and separate read states', () => {
    expect(audit).toContain('useAdminAudit()')
    expect(audit).toContain('useAdminAuditFailed()')
    expect(audit).toContain("sliceState(db.sliceReads, 'audit')")
    expect(audit).toContain('refreshAdminAuditNow()')
    expect(audit).toContain('visibilitychange')
    expect(audit).toContain("document.visibilityState === 'visible'")
    expect(audit).toContain("The audit log couldn't be read.")
    expect(audit).toContain('Rows shown below may be out of date. Nothing was lost.')
    expect(audit).toContain("kind={audit.length > 0 ? 'kept' : 'failed'}")
    expect(audit).toContain("audit.length === 0 && auditRead === 'reading' && !auditFailed")
    expect(audit).toContain('rows.length === 0 && (!auditFailed || audit.length > 0)')
    expect(audit).toContain("title={audit.length ? 'No matching actions' : 'No admin actions yet'}")
    expect(audit).toContain('This log shows who made a change in the console and when.')
    expect(audit).toContain('auditActionLabel(entry.action)')
    expect(audit).toContain('auditTargetName(entry, users, trips)')
    expect(audit).toContain('<code>{entry.action}</code>')
    expect(audit).toContain('<dt>Target ID</dt><dd>{entry.targetId')
    expect(audit).toContain('<dt>Actor ID</dt><dd>{entry.actorId}')
    expect(audit).toContain('eyebrow="Audit log"')
    expect(audit).toContain('title="Admin action log"')
    expect(audit).toContain('AdminTabToolbar')
    expect(audit).toContain('AdminTabSearch')
    expect(audit).toContain('AdminListSelect')
    expect(audit).toContain('admt-row admaa-audit-row')
    expect(audit).toContain('formatAuditDetail(entry.detail)')
    expect(audit).toContain('formatAuditTarget(entry)')
  })

  it('keeps numeric rows aligned on mobile and plots zeros at zero on a shared scale', () => {
    expect(css).not.toMatch(/\.admaa-table[^{}]*\b(?:tr|td|thead|tbody)\b[^{}]*\{[^}]*display:\s*(?:grid|block)/)
    expect(analytics).toContain('<GrowthCell count={g.signups} peak={maxBar} series="signups"')
    expect(analytics).toContain('<GrowthCell count={g.trips} peak={maxBar} series="trips"')
    expect(analytics).toContain('width: `${100 * count / peak}%`')
    expect(analytics).not.toContain('Math.max(2, Math.round(')
    expect(campaign).toContain('group.source')
    expect(campaign).toContain('group.placement')
  })

  it('keeps the stylesheet prefixed, tokenised, responsive, and reduced-motion safe', () => {
    expect(css).not.toMatch(/\b\d+(?:\.\d+)?ms\b/)
    expect(css).not.toMatch(/\b\d+(?:\.\d+)?s\b/)
    expect(css).toContain('var(--motion-')
    expect(css).toContain('var(--ease-')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    expect(css).toContain('@media (max-width: 1024px)')
    expect(css).toContain('@media (max-width: 760px)')
    expect(css).toContain('@media (max-width: 420px)')
    expect(css).toContain('overflow-wrap: anywhere')
    expect(css).toContain('var(--pw-card)')
    expect(css).toContain('var(--pw-ink)')
    expect(css).toContain('var(--pw-line-soft)')
    expect(css).toContain('var(--pw-sunken)')
    expect(css).toContain('var(--pw-sea-700)')
    const classes = [...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map(match => match[1])
    expect(classes.filter(name => !name.startsWith('admaa-'))).toEqual([])
  })
})

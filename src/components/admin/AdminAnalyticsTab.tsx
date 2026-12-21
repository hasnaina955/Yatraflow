import { useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import { ClipboardCopy } from 'lucide-react'
import {
  computeFunnel, computeGrowthSeries, platformRevenue, type PlatformRevenue,
} from '../../lib/adminStats'
import {
  ADMIN_ATTRIBUTION_DAYS, ADMIN_ATTRIBUTION_NOTE, ADMIN_LIFETIME_NOTE,
  adminForkRatio, adminPercent, adminShareSource, adminWeekDate, formatAdminFunnelSnapshot,
} from '../../lib/adminFunnelSnapshot'
import { fetchCreateFunnelEvents } from '../../lib/createFunnelRead'
import { deriveCreateFunnel, type CreateEvent } from '../../lib/createEvents'
import { formatInr } from '../../lib/engine'
import { nativeCopyText } from '../../lib/native'
import { combinedReadState, sliceState, type ReadState } from '../../lib/readState'
import {
  ADMIN_REVENUE_LIMIT, fetchAdminShareAttribution, type ShareAttributionRow,
} from '../../lib/unlock'
import { useAdminRevenue } from '../../lib/useAdminRevenue'
import { resumeSync, useDb } from '../../store/store'
import { StateBlock } from '../page/StateBlock'
import { AdminCampaignAttribution } from './AdminCampaignAttribution'
import { AdminTableFrame, AdminTabCard, AdminWellStat } from './AdminTabPrimitives'
import '../../styles/pages/admin-analytics-audit.css'

export function cacheFigureFor(value: string, read: ReadState): string {
  return read === 'ready' ? value : read === 'reading' ? 'Loading…' : 'Unavailable'
}

export function shouldSuppressRevenueTotals(
  status: 'loading' | 'error' | 'ready',
  rowCount: number,
  truncated: boolean,
): boolean {
  return status === 'ready' && (truncated || rowCount >= ADMIN_REVENUE_LIMIT)
}

export function createFunnelEventLabel(event: string): string {
  return event === 'moment_invite_sent' ? 'Share destination opened' : event
}

export function activeCreateFunnelEvents(
  counts: Readonly<Partial<Record<CreateEvent, number>>>,
): Array<[string, number]> {
  const rows: Array<[string, number]> = []
  for (const [event, count] of Object.entries(counts)) {
    if (typeof count === 'number' && count > 0) rows.push([event, count])
  }
  return rows
}

export function formatCreateFunnelTemplatePicks(
  templates: ReadonlyArray<{ templateId: string; picks: number }>,
): string {
  return templates.slice(0, 5).map(template => `${template.templateId} (${template.picks})`).join(', ')
}

function AnalyticsCell({
  label, className, children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <td role="cell" className={className}>
      <span className="admaa-cell-label" aria-hidden="true">{label}</span>
      <div className="admaa-cell-value">{children}</div>
    </td>
  )
}

export function AdminAnalyticsTab(): JSX.Element {
  const db = useDb()
  const funnel = useMemo(() => computeFunnel(db.users, db.trips, db.published), [db])
  const growth = useMemo(() => computeGrowthSeries(db.users, db.trips, 12), [db.users, db.trips])
  const [attr, setAttr] = useState<{
    phase: 'loading' | 'ready' | 'error'
    rows?: ShareAttributionRow[]
    message?: string
  }>({ phase: 'loading' })
  const [attrAttempt, setAttrAttempt] = useState(0)
  useEffect(() => {
    let live = true
    fetchAdminShareAttribution(ADMIN_ATTRIBUTION_DAYS)
      .then(rows => { if (live) setAttr({ phase: 'ready', rows }) })
      .catch((err: unknown) => {
        if (!live) return
        const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)
        setAttr({ phase: 'error', message })
      })
    return () => { live = false }
  }, [attrAttempt])

  const [cf, setCf] = useState<{ phase: 'loading' | 'ready' | 'error'; message?: string }>({ phase: 'loading' })
  const [cfAttempt, setCfAttempt] = useState(0)
  const [cfRows, setCfRows] = useState<Parameters<typeof deriveCreateFunnel>[0]>([])
  useEffect(() => {
    let live = true
    fetchCreateFunnelEvents()
      .then(rows => {
        if (!live) return
        setCfRows(rows)
        setCf({ phase: 'ready' })
      })
      .catch((err: unknown) => {
        if (!live) return
        const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)
        setCf({ phase: 'error', message })
      })
    return () => { live = false }
  }, [cfAttempt])
  const cfStats = useMemo(
    () => (cf.phase === 'ready' ? deriveCreateFunnel(cfRows) : null),
    [cf, cfRows],
  )

  const creatorName = (id: string) => db.users.find(u => u.id === id)?.profile.name ?? id.slice(0, 8)
  const pubTitle = useMemo(() => {
    const titles = new Map(db.published.map(p => [p.id, p.title]))
    return (pubId: string) => titles.get(pubId) ?? pubId
  }, [db.published])

  const revenue = useAdminRevenue()
  const books = useMemo<PlatformRevenue | null>(
    () => (revenue.status === 'ready' ? platformRevenue(revenue.rows, pubTitle) : null),
    [revenue, pubTitle],
  )
  const revenueRowCount = revenue.status === 'ready' ? revenue.rows.length : 0
  const revenueTruncated = shouldSuppressRevenueTotals(
    revenue.status,
    revenueRowCount,
    revenue.status === 'ready' && revenue.truncated,
  )

  const maxBar = Math.max(1, ...growth.map(g => Math.max(g.signups, g.trips)))
  const pct = adminPercent
  const feedsRead = combinedReadState(
    ['profiles', 'admin profiles', 'trips', 'suggested itineraries'].map(s => sliceState(db.sliceReads, s)),
  )
  const [readRetrying, setReadRetrying] = useState(false)
  const [copyState, setCopyState] = useState<
    | { kind: 'idle' | 'copying' | 'copied' }
    | { kind: 'fallback'; text: string }
  >({ kind: 'idle' })
  const retryFeeds = () => {
    setReadRetrying(true)
    void resumeSync().finally(() => setReadRetrying(false))
  }
  const cacheFigure = (value: string) => cacheFigureFor(value, feedsRead)
  const views = db.published.reduce((sum, publication) => sum + publication.views, 0)
  const forks = db.published.reduce((sum, publication) => sum + publication.copies, 0)
  const snapshotReady = feedsRead === 'ready' || attr.phase === 'ready'
  const retryAttr = () => {
    setAttr({ phase: 'loading' })
    setAttrAttempt(a => a + 1)
  }
  const retryCf = () => {
    setCf({ phase: 'loading' })
    setCfAttempt(a => a + 1)
  }

  async function copySnapshot() {
    const text = formatAdminFunnelSnapshot({
      capturedAt: Date.now(),
      lifetime: feedsRead === 'ready' ? { views, forks } : null,
      growth: feedsRead === 'ready' ? growth : null,
      attribution: attr.phase === 'ready' ? attr.rows ?? [] : null,
    })
    setCopyState({ kind: 'copying' })
    const copied = await nativeCopyText(text)
    setCopyState(copied ? { kind: 'copied' } : { kind: 'fallback', text })
  }

  return (
    <div className="admt-stack admaa-analytics">
      <AdminTabCard
        className="admaa-card"
        eyebrow="Funnel"
        title="Funnel & growth"
        actions={(
          <button
            type="button"
            className="btn btn-primary adm-copy admaa-copy"
            disabled={!snapshotReady || copyState.kind === 'copying'}
            onClick={() => void copySnapshot()}
          >
            <ClipboardCopy size={16} aria-hidden="true" />
            Copy funnel snapshot
          </button>
        )}
      >
        <span className="admaa-copy-status" role="status">
          {copyState.kind === 'copied' && 'Funnel snapshot copied.'}
          {copyState.kind === 'fallback' && 'Clipboard unavailable. Select and copy the snapshot below.'}
        </span>
        {copyState.kind === 'fallback' && (
          <textarea
            aria-label="Funnel snapshot"
            className="textarea adm-snapshot admaa-snapshot"
            rows={6}
            value={copyState.text}
            readOnly
          />
        )}
        {feedsRead === 'failed' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="Couldn’t load the cached figures."
            body="The reads below are unaffected. Nothing has been lost."
            actions={(
              <button
                type="button"
                className="btn btn-outline btn-sm admaa-inline-action"
                disabled={readRetrying}
                onClick={retryFeeds}
              >
                {readRetrying ? 'Trying…' : 'Try again'}
              </button>
            )}
          />
        )}
        <div className="admt-stats" role="group" aria-label="Funnels">
          <AdminWellStat
            label="Accounts owning any trip"
            value={cacheFigure(pct(funnel.activationPct))}
            muted={feedsRead !== 'ready'}
          />
          <AdminWellStat
            label="Trips with two member IDs"
            value={cacheFigure(pct(funnel.collabPct))}
            muted={feedsRead !== 'ready'}
          />
          <AdminWellStat
            label="Trips published"
            value={cacheFigure(pct(funnel.publishPct))}
            muted={feedsRead !== 'ready'}
          />
          <AdminWellStat
            label="Fork/view activity ratio"
            value={cacheFigure(adminForkRatio(views, forks))}
            muted={feedsRead !== 'ready'}
          />
        </div>
        <p className="admt-note admaa-funnel-raw">
          Raw: {cacheFigure(String(views))} views · {cacheFigure(String(forks))} forks.
          {' '}{ADMIN_LIFETIME_NOTE} Membership alone does not prove a collaborative action.
        </p>

        <h3 className="admaa-subtitle">Growth: last 12 weeks</h3>
        {feedsRead === 'reading' && <StateBlock kind="loading" size="compact" title="Loading growth…" />}
        {feedsRead === 'failed' && (
          <StateBlock
            kind="kept"
            size="compact"
            title="Couldn’t refresh growth."
            body="Weekly counts are unavailable."
            actions={(
              <button
                type="button"
                className="btn btn-outline btn-sm admaa-inline-action"
                disabled={readRetrying}
                onClick={retryFeeds}
              >
                {readRetrying ? 'Trying…' : 'Try again'}
              </button>
            )}
          />
        )}
        {feedsRead === 'ready' && (
          <>
            <AdminTableFrame label="Growth: last 12 weeks">
              <table className="compare-table admaa-table" aria-label="Growth: last 12 weeks">
                <thead>
                  <tr>
                    <th scope="col">Week of</th>
                    <th scope="col" className="num admaa-num">Signups</th>
                    <th scope="col" className="num admaa-num">Trips</th>
                    <th scope="col">Trend</th>
                  </tr>
                </thead>
                <tbody>
                  {growth.map(g => (
                    <tr key={g.week}>
                      <AnalyticsCell label="Week of" className="admaa-small">{adminWeekDate(g.week)}</AnalyticsCell>
                      <AnalyticsCell label="Signups" className="num admaa-num">{g.signups}</AnalyticsCell>
                      <AnalyticsCell label="Trips" className="num admaa-num">{g.trips}</AnalyticsCell>
                      <AnalyticsCell label="Trend">
                        <span className="admaa-growth-bars" aria-hidden="true">
                          <span
                            className="admaa-growth-bar admaa-growth-bar--signups"
                            style={{ height: Math.max(2, Math.round((g.signups / maxBar) * 18)) }}
                          />
                          <span
                            className="admaa-growth-bar admaa-growth-bar--trips"
                            style={{ height: Math.max(2, Math.round((g.trips / maxBar) * 18)) }}
                          />
                        </span>
                        <span className="sr-only">{g.signups} signups, {g.trips} trips</span>
                      </AnalyticsCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note admaa-growth-legend">
              Weeks start on Monday (UTC). Teal shows signups. Saffron shows trips.
            </p>
          </>
        )}
      </AdminTabCard>

      <AdminTabCard className="admaa-card" eyebrow="Attribution" title="Share & campaign attribution">
        <h3 className="admaa-subtitle">Share attribution · Last {ADMIN_ATTRIBUTION_DAYS} days</h3>
        {attr.phase === 'loading' && (
          <StateBlock kind="loading" size="compact" title="Reading the funnel log…" />
        )}
        {attr.phase === 'error' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="The funnel log could not be read."
            body={`${attr.message}. This section shows nothing rather than a zero it cannot vouch for.`}
            actions={(
              <button
                type="button"
                className="btn btn-outline btn-sm admaa-inline-action"
                onClick={retryAttr}
              >
                Retry
              </button>
            )}
          />
        )}
        {attr.phase === 'ready' && (attr.rows ?? []).length === 0 && (
          <StateBlock
            kind="empty"
            size="compact"
            title="No recorded traffic yet."
            body="This fills in from the first view of a shared link."
          />
        )}
        {attr.phase === 'ready' && (attr.rows ?? []).length > 0 && (
          <>
            <AdminTableFrame label="Share attribution: how readers arrived">
              <table className="compare-table admaa-table" aria-label="Share attribution: how readers arrived">
                <thead>
                  <tr>
                    <th scope="col">Route in</th>
                    <th scope="col" className="num admaa-num">Views</th>
                    <th scope="col" className="num admaa-num">Forks</th>
                    <th scope="col" className="num admaa-num">Fork/view ratio</th>
                    <th scope="col">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {(attr.rows ?? []).map(row => (
                    <tr key={row.source}>
                      <AnalyticsCell label="Route in">{adminShareSource(row.source)}</AnalyticsCell>
                      <AnalyticsCell label="Views" className="num admaa-num">{row.views}</AnalyticsCell>
                      <AnalyticsCell label="Forks" className="num admaa-num">{row.forks}</AnalyticsCell>
                      <AnalyticsCell label="Fork/view ratio" className="num admaa-num">
                        {adminForkRatio(row.views, row.forks)}
                      </AnalyticsCell>
                      <AnalyticsCell label="Last seen" className="admaa-small">
                        {row.lastAt ? new Date(row.lastAt).toLocaleDateString() : 'Not available'}
                      </AnalyticsCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note admaa-attribution-explanation">
              Route in is the link tag or the surface where a fork started. Missing tags remain unattributed.
              {' '}{ADMIN_ATTRIBUTION_NOTE} Missing events can affect counts. Ratios can exceed 100%.
            </p>
          </>
        )}
      </AdminTabCard>

      <AdminCampaignAttribution />

      <AdminTabCard className="admaa-card" eyebrow="Revenue" title="Platform revenue">
        {revenue.status === 'loading' && (
          <StateBlock kind="loading" size="compact" title="Reading the sales ledger…" />
        )}
        {revenue.status === 'error' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="The sales ledger could not be read."
            body={`${revenue.message}. The numbers below are the books as the database reports them, so this tab shows nothing rather than a zero it cannot vouch for.`}
            actions={(
              <button
                type="button"
                className="btn btn-outline btn-sm admaa-inline-action"
                onClick={() => revenue.retry()}
              >
                Retry
              </button>
            )}
          />
        )}
        {revenue.status === 'ready' && books && (books.sales.rows.length === 0 ? (
          <StateBlock
            kind="empty"
            size="compact"
            title="No sales yet."
            body="This fills in as soon as someone buys a priced publication."
          />
        ) : (
          <>
            {revenueTruncated && (
              <p className="admt-note admaa-revenue-note" role="note">
                Showing the latest {ADMIN_REVENUE_LIMIT.toLocaleString('en-IN')} sales. Fee and net totals are unavailable because the ladder needs full history.
              </p>
            )}
            <div className="admt-stats" role="group" aria-label="Platform revenue">
              <AdminWellStat label="Gross" value={formatInr(books.sales.grossInr)} />
              <AdminWellStat
                label="Platform fee"
                value={revenueTruncated ? 'Unavailable' : formatInr(books.sales.feeInr)}
                muted={revenueTruncated}
              />
              <AdminWellStat
                label="Creator net"
                value={revenueTruncated ? 'Unavailable' : formatInr(books.sales.netInr)}
                muted={revenueTruncated}
              />
              <AdminWellStat label="Sales" value={books.sales.rows.length} />
            </div>
            <AdminTableFrame label="Platform revenue by week">
              <table className="compare-table admaa-table" aria-label="Platform revenue by week">
                <thead>
                  <tr>
                    <th scope="col">Week of</th>
                    <th scope="col" className="num admaa-num">Sales</th>
                    <th scope="col" className="num admaa-num">Gross</th>
                    <th scope="col" className="num admaa-num">Fee</th>
                    <th scope="col" className="num admaa-num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {books.periods.map(p => (
                    <tr key={p.runAt}>
                      <AnalyticsCell label="Week of" className="admaa-small">
                        {new Date(p.runAt).toLocaleDateString()}
                      </AnalyticsCell>
                      <AnalyticsCell label="Sales" className="num admaa-num">{p.salesCount}</AnalyticsCell>
                      <AnalyticsCell label="Gross" className="num admaa-num">{formatInr(p.grossInr)}</AnalyticsCell>
                      <AnalyticsCell label="Fee" className="num admaa-num">
                        {revenueTruncated ? 'Unavailable' : formatInr(p.feeInr)}
                      </AnalyticsCell>
                      <AnalyticsCell label="Net" className="num admaa-num">
                        {revenueTruncated ? 'Unavailable' : formatInr(p.netInr)}
                      </AnalyticsCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note admaa-payout-explanation">
              Weeks are the payout runs creators are told about. The fee is the 15% / 10% ladder
              charged to each of {books.creators} {books.creators === 1 ? 'creator' : 'creators'}
              {' '}separately. The tier follows a creator's own lifetime gross, so it is not one
              ladder over the platform total. Figures cover current unlocks: a refunded sale is
              revoked, so refunded money leaves these totals.
            </p>

            <h3 className="admaa-subtitle admaa-subtitle--spaced">By publication</h3>
            <AdminTableFrame label="Revenue by publication">
              <table className="compare-table admaa-table" aria-label="Revenue by publication">
                <thead>
                  <tr>
                    <th scope="col">Plan</th>
                    <th scope="col">Creator</th>
                    <th scope="col" className="num admaa-num">Sales</th>
                    <th scope="col" className="num admaa-num">Gross</th>
                    <th scope="col" className="num admaa-num">Fee</th>
                    <th scope="col" className="num admaa-num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {books.publications.map(p => (
                    <tr key={p.pubId}>
                      <AnalyticsCell label="Plan" className="admaa-small">{p.title}</AnalyticsCell>
                      <AnalyticsCell label="Creator" className="admaa-small">{creatorName(p.creatorId)}</AnalyticsCell>
                      <AnalyticsCell label="Sales" className="num admaa-num">{p.salesCount}</AnalyticsCell>
                      <AnalyticsCell label="Gross" className="num admaa-num">{formatInr(p.grossInr)}</AnalyticsCell>
                      <AnalyticsCell label="Fee" className="num admaa-num">
                        {revenueTruncated ? 'Unavailable' : formatInr(p.feeInr)}
                      </AnalyticsCell>
                      <AnalyticsCell label="Net" className="num admaa-num">
                        {revenueTruncated ? 'Unavailable' : formatInr(p.netInr)}
                      </AnalyticsCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note admaa-payout-explanation">
              The same rows as the weekly table, grouped by plan instead of by date, and they add up
              to the tiles above. Each fee is its own sale's slice of that creator's ladder, not a
              rate applied to a plan's total. A plan nobody bought is absent rather than a ₹0 row.
            </p>
          </>
        ))}
      </AdminTabCard>

      <AdminTabCard className="admaa-card" eyebrow="Create" title="Create funnel: last 30 days">
        {cf.phase === 'loading' && (
          <StateBlock kind="loading" size="compact" title="Reading the funnel log…" />
        )}
        {cf.phase === 'error' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="The funnel log could not be read."
            body={`${cf.message}. This tab shows nothing rather than a zero it cannot vouch for.`}
            actions={(
              <button
                type="button"
                className="btn btn-outline btn-sm admaa-inline-action"
                onClick={retryCf}
              >
                Retry
              </button>
            )}
          />
        )}
        {cf.phase === 'ready' && cfStats && (
          <>
            <div className="admt-stats" role="group" aria-label="Create funnel">
              <AdminWellStat label="Start events" value={cfStats.counts.started} />
              <AdminWellStat label="Distinct submitted trip IDs" value={cfStats.submittedTrips} />
              <AdminWellStat
                label="Submit/start event ratio"
                value={cfStats.counts.started ? pct(cfStats.conversionPct) : 'Not available'}
                muted={!cfStats.counts.started}
              />
              <AdminWellStat label="Drafts resumed" value={cfStats.counts.draft_resumed} />
            </div>
            <AdminTableFrame label="Create funnel events, last 30 days">
              <table className="compare-table admaa-table" aria-label="Create funnel events, last 30 days">
                <thead>
                  <tr>
                    <th scope="col">Event</th>
                    <th scope="col" className="num admaa-num">Count</th>
                  </tr>
                </thead>
                <tbody>
                  {activeCreateFunnelEvents(cfStats.counts).map(([ev, count]) => (
                    <tr key={ev}>
                      <AnalyticsCell label="Event" className="admaa-small">
                        {createFunnelEventLabel(ev)}
                      </AnalyticsCell>
                      <AnalyticsCell label="Count" className="num admaa-num">{count}</AnalyticsCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note admaa-create-notes">
              Top abandonment stage: {cfStats.topAbandonStage ?? 'Not available'}.
              {cfStats.templates.length > 0 && ` Template picks: ${formatCreateFunnelTemplatePicks(cfStats.templates)}.`}
              {' '}The abandoned event is best-effort (mobile kills page beacons), so it is
              directional. Never read it as an exact denominator.
              {' '}Events can repeat or fail. The ratio does not measure linked sessions or authoritative trip activation.
              {' '}The legacy moment_invite_sent event means a share destination opened, not that a person joined.
            </p>
          </>
        )}
      </AdminTabCard>
    </div>
  )
}

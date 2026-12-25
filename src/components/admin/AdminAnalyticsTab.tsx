import { useEffect, useMemo, useState, type CSSProperties, type JSX } from 'react'
import { ClipboardCopy, RefreshCw } from 'lucide-react'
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
  if (event === 'moment_invite_sent') return 'Share destination opened'
  return event.replace(/_/g, ' ').replace(/^./, initial => initial.toUpperCase())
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

function GrowthCell({ count, peak, series }: { count: number; peak: number; series: 'signups' | 'trips' }) {
  return (
    <td className="num admaa-num">
      <div className="admaa-growth-cell">
        <span className="admaa-growth-track" aria-hidden="true">
          <span className={`admaa-growth-bar admaa-growth-bar--${series}`} style={{ width: `${100 * count / peak}%` }} />
        </span>
        {count.toLocaleString('en-IN')}
      </div>
    </td>
  )
}

function RevenueCells({ row, truncated }: {
  row: Pick<PlatformRevenue['periods'][number], 'salesCount' | 'grossInr' | 'feeInr' | 'netInr'>
  truncated: boolean
}) {
  const unavailable = <><span aria-hidden="true">–</span><span className="sr-only">Unavailable</span></>
  return (
    <>
      <td className="num admaa-num">{row.salesCount}</td>
      <td className="num admaa-num">{formatInr(row.grossInr)}</td>
      <td className="num admaa-num">{truncated ? unavailable : formatInr(row.feeInr)}</td>
      <td className="num admaa-num">{truncated ? unavailable : formatInr(row.netInr)}</td>
    </>
  )
}

function readErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') return err.message
  return typeof err === 'string' ? err : 'The report could not be loaded.'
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
        const message = readErrorMessage(err)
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
        const message = readErrorMessage(err)
        setCf({ phase: 'error', message })
      })
    return () => { live = false }
  }, [cfAttempt])
  const cfStats = useMemo(
    () => (cf.phase === 'ready' ? deriveCreateFunnel(cfRows) : null),
    [cf, cfRows],
  )

  const createEvents = cfStats ? activeCreateFunnelEvents(cfStats.counts) : []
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
    void resumeSync().finally(() => { setReadRetrying(false) })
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
        eyebrow="Revenue"
        title="Platform revenue"
        actions={revenue.status === 'ready' ? (
          <button
            type="button"
            className="btn btn-outline btn-sm admaa-inline-action"
            aria-label="Refresh revenue"
            onClick={revenue.retry}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
        ) : null}
      >
        {revenue.status === 'loading' && (
          <StateBlock kind="loading" size="compact" title="Reading the sales ledger…" />
        )}
        {revenue.status === 'error' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="The sales ledger could not be read."
            body={revenue.message}
            actions={(
              <button
                type="button"
                className="btn btn-outline btn-sm admaa-inline-action"
                onClick={revenue.retry}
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
            body="Sales appear here when someone buys a paid plan."
          />
        ) : (
          <>
            {revenueTruncated && (
              <p className="admt-note admaa-revenue-note" role="note">
                Showing the latest {revenueRowCount.toLocaleString('en-IN')} sales only. Fee and net totals are unavailable without the full sales history.
              </p>
            )}
            <div className="admt-stats admaa-stats" role="group" aria-label="Platform revenue">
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
            <p className="admt-note">
              Current unlocks only. Totals exclude refunds. Weekly dates group sales by scheduled payout.
            </p>
            <AdminTableFrame label="Platform revenue by week">
              <table className="admaa-table" aria-label="Platform revenue by week">
                <thead>
                  <tr>
                    <th scope="col">Payout week</th>
                    <th scope="col" className="num admaa-num">Sales</th>
                    <th scope="col" className="num admaa-num">Gross</th>
                    <th scope="col" className="num admaa-num">Fee</th>
                    <th scope="col" className="num admaa-num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {books.periods.map(p => (
                    <tr key={p.runAt}>
                      <td>{new Date(p.runAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                      <RevenueCells row={p} truncated={revenueTruncated} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <h3 className="admaa-subtitle">By publication</h3>
            <AdminTableFrame label="Revenue by publication">
              <table className="admaa-table" aria-label="Revenue by publication">
                <thead>
                  <tr>
                    <th scope="col">Plan and creator</th>
                    <th scope="col" className="num admaa-num">Sales</th>
                    <th scope="col" className="num admaa-num">Gross</th>
                    <th scope="col" className="num admaa-num">Fee</th>
                    <th scope="col" className="num admaa-num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {books.publications.map(p => (
                    <tr key={p.pubId}>
                      <td>
                        {p.title}
                        <span className="admaa-secondary">{creatorName(p.creatorId)}</span>
                      </td>
                      <RevenueCells row={p} truncated={revenueTruncated} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <details className="admaa-details">
              <summary>How we calculate fees</summary>
              <p>
                The 15% and 10% tiers apply to each creator’s lifetime gross. We calculate the fee on each sale.
                These sales cover {books.creators} {books.creators === 1 ? 'creator' : 'creators'}.
                Only plans with sales appear here.
              </p>
            </details>
          </>
        ))}
      </AdminTabCard>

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
            body="Refresh to load funnel figures and weekly counts."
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
        <div className="admt-stats admaa-stats" role="group" aria-label="Funnels">
          <AdminWellStat
            label="Accounts owning any trip"
            value={cacheFigure(pct(funnel.activationPct))}
            muted={feedsRead !== 'ready'}
          />
          <AdminWellStat
            label="Trips with 2+ members"
            value={cacheFigure(pct(funnel.collabPct))}
            muted={feedsRead !== 'ready'}
          />
          <AdminWellStat
            label="Trips published"
            value={cacheFigure(pct(funnel.publishPct))}
            muted={feedsRead !== 'ready'}
          />
          <AdminWellStat
            label="Forks per view"
            value={cacheFigure(adminForkRatio(views, forks))}
            muted={feedsRead !== 'ready' || views === 0}
          />
        </div>
        {feedsRead === 'ready' && (
          <p className="admt-note">
            {views.toLocaleString('en-IN')} views · {forks.toLocaleString('en-IN')} forks.
            {' '}{ADMIN_LIFETIME_NOTE} Membership does not show who contributed.
          </p>
        )}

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
              <table
                className="admaa-table admaa-growth"
                aria-label="Growth: last 12 weeks"
                style={{ '--admaa-count-width': `${maxBar.toLocaleString('en-IN').length}ch` } as CSSProperties}
              >
                <thead>
                  <tr>
                    <th scope="col">Week of</th>
                    <th scope="col" className="num admaa-num">Signups</th>
                    <th scope="col" className="num admaa-num">Trips</th>
                  </tr>
                </thead>
                <tbody>
                  {growth.map(g => (
                    <tr key={g.week}>
                      <td><time dateTime={adminWeekDate(g.week)}>{adminWeekDate(g.week)}</time></td>
                      <GrowthCell count={g.signups} peak={maxBar} series="signups" />
                      <GrowthCell count={g.trips} peak={maxBar} series="trips" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note">
              Weeks start on Monday (UTC). Both columns use the same scale. The latest week is incomplete.
            </p>
          </>
        )}
      </AdminTabCard>

      <AdminTabCard className="admaa-card" eyebrow="Attribution" title={`Share attribution · Last ${ADMIN_ATTRIBUTION_DAYS} days`}>
        {attr.phase === 'loading' && (
          <StateBlock kind="loading" size="compact" title="Reading the funnel log…" />
        )}
        {attr.phase === 'error' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="The funnel log could not be read."
            body={attr.message}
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
              <table className="admaa-table" aria-label="Share attribution: how readers arrived">
                <thead>
                  <tr>
                    <th scope="col">Route in</th>
                    <th scope="col" className="num admaa-num">Views</th>
                    <th scope="col" className="num admaa-num">Forks</th>
                    <th scope="col" className="num admaa-num">Forks/view</th>
                  </tr>
                </thead>
                <tbody>
                  {(attr.rows ?? []).map(row => (
                    <tr key={row.source}>
                      <td>
                        {adminShareSource(row.source)}
                        <span className="admaa-secondary">
                          {row.lastAt ? `Last seen ${new Date(row.lastAt).toLocaleDateString()}` : 'Last seen unavailable'}
                        </span>
                      </td>
                      <td className="num admaa-num">{row.views.toLocaleString('en-IN')}</td>
                      <td className="num admaa-num">{row.forks.toLocaleString('en-IN')}</td>
                      <td className="num admaa-num">{adminForkRatio(row.views, row.forks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note">
              Events can be missing. Forks per view can exceed 100% and do not measure visitor conversion.
            </p>
            <details className="admaa-details">
              <summary>How we count shares</summary>
              <p>Route in shows the link tag or where a fork started. Missing tags remain unattributed. {ADMIN_ATTRIBUTION_NOTE}</p>
            </details>
          </>
        )}
      </AdminTabCard>

      <AdminCampaignAttribution />

      <AdminTabCard className="admaa-card" eyebrow="Create" title="Create funnel: last 30 days">
        {cf.phase === 'loading' && (
          <StateBlock kind="loading" size="compact" title="Reading the funnel log…" />
        )}
        {cf.phase === 'error' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="The funnel log could not be read."
            body={cf.message}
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
        {cf.phase === 'ready' && createEvents.length === 0 && (
          <StateBlock kind="empty" size="compact" title="No creation events recorded in the last 30 days." />
        )}
        {cf.phase === 'ready' && cfStats && createEvents.length > 0 && (
          <>
            <div className="admt-stats admaa-stats" role="group" aria-label="Create funnel">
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
              <table className="admaa-table" aria-label="Create funnel events, last 30 days">
                <thead>
                  <tr>
                    <th scope="col">Event</th>
                    <th scope="col" className="num admaa-num">Count</th>
                  </tr>
                </thead>
                <tbody>
                  {createEvents.map(([ev, count]) => (
                    <tr key={ev}>
                      <td>{createFunnelEventLabel(ev)}</td>
                      <td className="num admaa-num">{count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableFrame>
            <p className="admt-note">
              Top abandonment stage: {cfStats.topAbandonStage ?? 'Not available'}.
              {cfStats.templates.length > 0 && ` Template picks: ${formatCreateFunnelTemplatePicks(cfStats.templates)}.`}
              {' '}Abandonment counts are directional. Events can repeat or go missing.
              The ratio compares events across sessions.
            </p>
            <details className="admaa-details">
              <summary>How we count events</summary>
              <p>
                A phone can close the page before it sends an abandonment event.
                The ratio does not track individual trips or people.
                Share destination opened records an invitation screen opening. It does not confirm a new member.
              </p>
            </details>
          </>
        )}
      </AdminTabCard>
    </div>
  )
}

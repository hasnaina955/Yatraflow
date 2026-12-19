import { ReadNote, VisitSources } from './VisitSources'
import { ReadinessFix } from './ReadinessFix'
import { countNoun, sourceDisplayLabel } from '../../lib/creatorCopy'
import type { PublishedItinerary, PublicUser } from '../../data/types'
import { EMPTY_READINESS_MESSAGE, readiness, kpiWindows, type ReadinessKey } from '../../lib/creatorHub'
import { ownerActivityCsv, type OwnerRead, type OwnerReads } from '../../lib/creatorOwnerReads'
import { funnelWindowStart, formatPct } from '../../lib/pubFunnel'
import { appLink } from '../../lib/appLink'
import { CreatorShare } from './CreatorShare'
import { Avatar } from '../ui'
import { StateBlock } from '../page/StateBlock'
import { CrMeterRow } from './CrMeterRow'
import type { ReadState } from '../../lib/readState'

const CHECK_LABELS: Record<ReadinessKey, string> = {
  cover: 'Add a route cover', cost: 'Set a trip cost', freeDays: 'Add free days to paid routes',
  season: 'Add the best season', freshness: 'Review routes within 90 days',
}

function downloadCsv(csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'creator-activity.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export interface OwnerLayerProps {
  creator: PublicUser
  pubs: PublishedItinerary[]
  pubsRead: ReadState
  retryPubs: () => void
  shareLink: string
  now: number
  reads: OwnerReads
  retry: () => void
  onPreview: () => void
}

export function OwnerLayer({ creator, pubs, pubsRead, retryPubs, shareLink, now, reads, retry, onPreview }: OwnerLayerProps) {
  const report = readiness(pubs, now)
  const done = report.checks.filter(check => check.failing.length === 0).length
  const start = funnelWindowStart(30, now)
  const daily = reads.funnel.data?.filter(row => {
    const at = Date.parse(`${row.day}T00:00:00Z`)
    return at >= start && at <= now
  }) ?? []
  const sales = reads.sales.data?.filter(row => row.grantedAt >= start && row.grantedAt <= now) ?? []
  const visits = reads.visits.data?.filter(row => {
    const at = Date.parse(`${row.day}T00:00:00Z`)
    return at >= start && at <= now
  }) ?? []
  const figures = kpiWindows(daily, sales, 30, now).current
  const pageVisits = visits.reduce((sum, row) => sum + row.visits, 0)
  const readable = (read: OwnerRead<unknown>) => read.kind === 'ready' || read.kind === 'kept'
  const metrics = [
    { label: 'Page visits', read: reads.visits, value: readable(reads.visits) ? pageVisits : null, tone: 'route' },
    { label: 'Route opens', read: reads.funnel, value: readable(reads.funnel) ? figures.views : null, tone: 'lagoon' },
    { label: 'Copies', read: reads.funnel, value: readable(reads.funnel) ? figures.forks : null, tone: 'lagoon-deep' },
    { label: 'Unlocks', read: reads.sales, value: readable(reads.sales) ? figures.unlocks : null, tone: 'marigold' },
  ] as const
  const max = Math.max(1, ...metrics.map(metric => metric.value ?? 0))
  const sourceMax = Math.max(1, ...(reads.sources.data ?? []).map(row => row.views))
  const ratio = (n: number, d: number, ...inputs: OwnerRead<unknown>[]) => {
    if (inputs.some(read => read.kind === 'failed')) return 'Unavailable'
    if (inputs.some(read => read.kind === 'reading')) return 'Loading…'
    if (!d) return 'No comparison'
    return n + ' / ' + d + ' (' + formatPct(n / d * 100) + ')'
  }
  const canExport = [reads.funnel, reads.sales, reads.visits].every(readable)
  return (
    <section className="container cr-own" aria-label="Private creator activity">
      <div className="cr-divider cr-own-divider">
        <span>Your page · only you see this part</span>
        <span>Visitors see everything above, nothing below</span>
      </div>
      <div className="cr-own-bar">
        <Avatar user={creator} />
        <div className="cr-own-identity">
          <strong>This is your public page</strong>
          <p>{shareLink} · live · {pubsRead === 'ready' ? countNoun(pubs.length, 'route') : 'Routes unavailable'}</p>
        </div>
        <div className="cr-own-actions">
          <button className="btn btn-secondary btn-sm" onClick={onPreview}>Preview as a visitor</button>
          <a className="btn btn-secondary btn-sm" {...appLink('/creator-hub?tab=profile')}>Edit page</a>
          <CreatorShare url={shareLink} />
        </div>
      </div>
      <div className="cr-own-grid">
        <section className="cr-card cr-own-readiness" aria-label="Page readiness">
          <h2 className="cr-card__title">Page readiness</h2>
          {pubsRead !== 'ready' && <StateBlock size="compact"
            kind={pubsRead === 'reading' ? 'loading' : pubs.length ? 'kept' : 'failed'}
            title={pubsRead === 'reading' ? 'Loading readiness' : pubs.length ? 'Kept readiness checks' : 'Could not load readiness'}
            body="The checklist needs a current route list."
            actions={pubsRead === 'failed' ? <button className="btn btn-ghost btn-sm" onClick={retryPubs}>Try again</button> : undefined} />}
          {pubsRead === 'ready' && report.liveCount === 0
            ? <StateBlock size="compact" kind="empty" title={EMPTY_READINESS_MESSAGE} />
            : (pubsRead === 'ready' || pubs.length > 0) && <>
              <p>{done} of 5 done{pubsRead !== 'ready' ? ' · last loaded routes' : ''}</p>
              <ul className="cr-own-checks">{report.checks.map(check => (
                <li className="cr-own-check" key={check.key}>
                  <span>{check.failing.length ? 'Open' : 'Done'} · {CHECK_LABELS[check.key]}</span>
                  <ReadinessFix className="btn btn-ghost btn-sm" checkLabel={CHECK_LABELS[check.key]}
                    failing={check.failing} pubs={pubs} />
                </li>
              ))}</ul>
            </>}
        </section>
        <section className="cr-card cr-own-activity" aria-label="Your activity · private">
          <h2 className="cr-card__title">Your activity · private</h2>
          <p>{new Date(start).toISOString().slice(0, 10)} to {new Date(now).toISOString().slice(0, 10)} · UTC</p>
          <button className="btn btn-ghost btn-sm" disabled={!canExport}
            onClick={() => { downloadCsv(ownerActivityCsv(daily, sales, visits, now)) }}>Export CSV</button>
          <button className="btn btn-ghost btn-sm" onClick={retry}>Refresh activity</button>
          <ReadNote read={reads.funnel} rowCount={daily.length} label="route activity" retry={retry} />
          <ReadNote read={reads.sales} rowCount={sales.length} label="unlocks" retry={retry} />
          {metrics.map(metric => <CrMeterRow key={metric.label} label={metric.label} tone={metric.tone}
            value={metric.value ?? (metric.read.kind === 'reading' ? 'Loading…' : 'Unavailable')} pct={(metric.value ?? 0) / max * 100} />)}
          <div className="cr-own-ratios">
            <span>Opens per visit · {ratio(figures.views, pageVisits, reads.funnel, reads.visits)}</span>
            <span>Copies per open · {ratio(figures.forks, figures.views, reads.funnel)}</span>
            <span>Unlocks per open · {ratio(figures.unlocks, figures.views, reads.funnel, reads.sales)}</span>
            <span className="cr-tile__note">Event totals · No individual conversion data</span>
          </div>
        </section>
        <section className="cr-card cr-own-sources" aria-label="Traffic sources">
          <VisitSources read={reads.visits} days={30} now={now} retry={retry} />
          <h3 className="cr-card__title">Route opens by share source</h3>
          <ReadNote read={reads.sources} label="share sources" retry={retry} />
          {readable(reads.sources) && reads.sources.data?.map(row => <CrMeterRow key={row.source}
            label={sourceDisplayLabel(row.source)} value={row.views} pct={row.views / sourceMax * 100} tone="lagoon"
            note={countNoun(row.forks, 'copy', 'copies')} />)}
        </section>
      </div>
      <p className="cr-own-note">Dated counts for your own use. Nothing here is shown to visitors.</p>
    </section>
  )
}

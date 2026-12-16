import { sourceDisplayLabel } from '../../lib/creatorCopy'
import { visitBreakdown, type CreatorPageView, type OwnerRead } from '../../lib/creatorOwnerReads'
import { formatPct } from '../../lib/pubFunnel'
import { StateBlock } from '../page/StateBlock'
import { CrMeterRow } from './CrMeterRow'

export function ReadNote<T>({ read, label, retry, rowCount }: { read: OwnerRead<T>; label: string; retry: () => void; rowCount?: number }) {
  const actions = <button className="btn btn-ghost btn-sm" onClick={retry}>Try again</button>
  if (read.kind === 'reading') return <StateBlock size="compact" kind="loading" title={`Loading ${label}`} />
  if (read.kind === 'failed') return <StateBlock size="compact" kind="failed" title={`Could not load ${label}`} actions={actions} />
  if (read.kind === 'kept') return <StateBlock size="compact" kind="kept" title={`Kept ${label}`}
    body={`Refresh failed. Last read ${new Date(read.at).toLocaleString()}.`} actions={actions} />
  if ((rowCount ?? read.data.length) === 0) return <StateBlock size="compact" kind="empty" title={`No ${label} in this range`} />
  return null
}

export function VisitSources({ read, days, now, retry }: {
  read: OwnerRead<CreatorPageView>
  days: number
  now: number
  retry: () => void
}) {
  const { total, sources } = visitBreakdown(read.data ?? [], days, now)
  return <section className="cr-visit-sources" aria-label="Where visits came from">
    <h2 className="cr-card__title">Where visits came from</h2>
    <ReadNote read={read} rowCount={sources.length} label="page visits" retry={retry} />
    {(read.kind === 'ready' || read.kind === 'kept') && total > 0 && <>
      <p className="cr-tile__note">Page visits · {total.toLocaleString('en-IN')} · Last {days} days</p>
      {sources.map(row => <CrMeterRow key={row.source} label={sourceDisplayLabel(row.source)}
        value={row.visits.toLocaleString('en-IN')} pct={row.percent} tone="lagoon" note={formatPct(row.percent)} />)}
    </>}
  </section>
}

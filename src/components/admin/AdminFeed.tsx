import { auditActionLabel } from './AdminAuditTab'
import { useEffect, useMemo, useState } from 'react'
import { Activity, AlertTriangle, Flag, IndianRupee } from 'lucide-react'
import { StateBlock } from '../page/StateBlock'
import type { FeedItem, FeedKind, Loadable } from '../../lib/adminDashboard'

type FeedFilter = 'all' | 'money' | 'report' | 'system'

const FILTERS: ReadonlyArray<readonly [FeedFilter, string]> = [
  ['all', 'All'],
  ['money', 'Money'],
  ['report', 'Reports'],
  ['system', 'System'],
]

function avatarTone(initials: string): number {
  let hash = 0
  for (let i = 0; i < initials.length; i += 1) hash += initials.charCodeAt(i)
  return hash % 6
}

function relativeTime(iso: string, nowMs: number): string {
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return 'Unknown'
  const diffSec = Math.max(0, Math.floor((nowMs - at) / 1000))
  if (diffSec < 60) return 'now'
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return `${mins} min`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.floor(hours / 24)
  return `${days} d`
}

function KindBadge({ kind }: { kind: FeedKind }) {
  if (kind === 'money') {
    return (
      <span className="adm-feed-badge adm-feed-badge--money" aria-hidden="true">
        <IndianRupee size={11} />
      </span>
    )
  }
  if (kind === 'report') {
    return (
      <span className="adm-feed-badge adm-feed-badge--risk" aria-hidden="true">
        <Flag size={11} />
      </span>
    )
  }
  if (kind === 'system') {
    return (
      <span className="adm-feed-badge adm-feed-badge--risk" aria-hidden="true">
        <AlertTriangle size={11} />
      </span>
    )
  }
  return (
    <span className="adm-feed-badge adm-feed-badge--activity" aria-hidden="true">
      <Activity size={11} />
    </span>
  )
}

export function AdminFeed({ feed }: { feed: Loadable<FeedItem[]> }) {
  const [expanded, setExpanded] = useState(false)
  const [filter, setFilter] = useState<FeedFilter>('all')
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => { setNowMs(Date.now()) }, 60_000)
    return () => { window.clearInterval(timer) }
  }, [])

  const filtered = useMemo(() => {
    if (feed.status !== 'ready') return []
    if (filter === 'all') return feed.data
    return feed.data.filter(item => item.kind === filter)
  }, [feed, filter])

  return (
    <section className="adm-dash-card adm-feed" aria-label="Recent activity">
      <div className="adm-card-head">
        <div>
          <span className="adm-kicker adm-kicker--ok">Activity</span>
          <h2 className="adm-dash-title">Recent events</h2>
        </div>
      </div>

      <div className="adm-feed-filters" role="group" aria-label="Feed filter">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`adm-feed-chip${filter === key ? ' is-active' : ''}`}
            aria-pressed={filter === key}
            onClick={() => { setFilter(key); setExpanded(false) }}
          >
            {label}
          </button>
        ))}
      </div>

      {feed.status === 'loading' ? (
        <StateBlock kind="loading" size="compact" title="Loading recent events" />
      ) : feed.status === 'error' ? (
        <StateBlock kind="failed" size="compact" title="Feed unavailable" body={feed.message} />
      ) : feed.data.length === 0 ? (
        <StateBlock kind="empty" size="compact" title="No recent activity yet" body="Admin and trip actions appear here as they happen." />
      ) : filtered.length === 0 ? (
        <StateBlock kind="empty" size="compact" title="No events match this filter" body="Pick another filter to see recent events." />
      ) : (
        <ul className="adm-feed-list">
          {filtered.slice(0, expanded ? filtered.length : 4).map((item, idx) => (
            <li
              key={item.id}
              className="adm-feed-row adm-motion-up"
              data-stagger={Math.min(idx, 5)}
            >
              <span className="adm-feed-avatar-wrap">
                <span className={`adm-feed-avatar adm-av-${avatarTone(item.initials)}`} aria-hidden="true">
                  {item.initials}
                </span>
                <KindBadge kind={item.kind} />
              </span>
              <span className="adm-feed-copy">
                <b>{item.actor}</b> {item.verb.includes('.') ? auditActionLabel(item.verb) : item.verb}
                {item.target ? <> <b>{item.target}</b></> : null}
                {item.amount ? <> · {item.amount}</> : null}
              </span>
              <time className="adm-feed-time" dateTime={item.at}>
                {relativeTime(item.at, nowMs)}
              </time>
            </li>
          ))}
        </ul>
      )}
      {filtered.length > 4 && (
        <button className="btn btn-ghost btn-sm" type="button" aria-expanded={expanded}
          onClick={() => { setExpanded(!expanded) }}>
          {expanded ? 'Show fewer events' : `Show all ${filtered.length} events`}
        </button>
      )}
    </section>
  )
}

// Overview panel: top published routes. It reads the same hydrated published
// slice as the Content tab. Revenue has no per-publication source here, so the
// panel shows views, forks and the price (or Free) only.
import { useMemo, useState, type JSX } from 'react'
import '../../styles/pages/admin-panels.css'
import { useDb, rereadPublicSlices } from '../../store/store'
import { rowsView, sliceState } from '../../lib/readState'
import { appLink } from '../../lib/appLink'
import { guidePath } from '../../lib/guideAddress'
import { formatInr } from '../../lib/engine'
import { staggerDelay } from '../../lib/motion'
import { Chip } from '../ui'
import { StateBlock } from '../page/StateBlock'

const TOP_LIMIT = 5

function formatCompactCount(value: number): string {
  if (value < 1000) return String(value)
  const thousands = value / 1000
  const rounded = thousands >= 100 ? Math.round(thousands) : Math.round(thousands * 10) / 10
  return `${rounded}k`
}

export function AdminTopContent(): JSX.Element {
  const db = useDb()
  const [readRetrying, setReadRetrying] = useState(false)
  const creatorNames = useMemo(() => new Map(db.users.map(user => [user.id, user.profile.name])), [db.users])
  const top = useMemo(() => db.published
    .filter(row => !row.unpublishedAt)
    .sort((a, b) => b.views - a.views || b.copies - a.copies || b.publishedAt - a.publishedAt)
    .slice(0, TOP_LIMIT), [db.published])
  const view = rowsView(sliceState(db.sliceReads, 'suggested itineraries'), top.length)
  const maxViews = Math.max(1, ...top.map(row => row.views))
  const retry = (
    <button type="button" className="btn btn-outline btn-sm" disabled={readRetrying}
      onClick={() => { setReadRetrying(true); void rereadPublicSlices().finally(() => setReadRetrying(false)) }}>
      {readRetrying ? 'Trying…' : 'Try again'}
    </button>
  )

  return (
    <section className="admp-card" aria-labelledby="admp-top-content-title">
      <div className="admp-card-head">
        <div className="admp-head-stack">
          <span className="admp-eyebrow">Content</span>
          <h2 className="admp-title" id="admp-top-content-title">Top published routes</h2>
        </div>
      </div>
      {view === 'reading' && <StateBlock kind="loading" size="compact" title="Loading published routes" />}
      {view === 'failed' && (
        <StateBlock kind="failed" size="compact" title="Could not load published routes" body="Nothing has been lost." actions={retry} />
      )}
      {view === 'empty' && (
        <StateBlock kind="empty" size="compact" title="Nothing published" body="Published routes appear here after a creator publishes a trip." />
      )}
      {view === 'kept' && (
        <StateBlock kind="kept" size="compact" title="Could not refresh published routes" body="Showing the ones that loaded." actions={retry} />
      )}
      {(view === 'rows' || view === 'kept') && (
        <ol className="admp-top-list">
          {top.map((row, index) => {
            const pct = row.views > 0 ? Math.max(2, Math.round((row.views / maxViews) * 100)) : 0
            const creator = creatorNames.get(row.creatorId) ?? 'Not available'
            const priced = typeof row.premiumPriceInr === 'number' && row.premiumPriceInr > 0
            return (
              <li className="admp-top-row" key={row.id} style={{ animationDelay: staggerDelay(index) }}>
                <b className="admp-top-rank">{index + 1}</b>
                <span className="admp-top-main">
                  <span className="admp-top-thumb" aria-hidden="true">
                    {row.coverImageUrl ? <img src={row.coverImageUrl} alt="" loading="lazy" /> : null}
                  </span>
                  <span className="admp-top-text">
                    <a className="admp-top-name" {...appLink(guidePath(row.id, row.title))}>{row.title}</a>
                    <span className="admp-top-by">by {creator}</span>
                  </span>
                </span>
                <span className="admp-top-views" title={`${row.views} views`}>
                  <span className="admp-bar-track" aria-hidden="true">
                    <span
                      className="admp-bar-fill admp-grow"
                      style={{ width: `${pct}%`, animationDelay: staggerDelay(index) }}
                    />
                  </span>
                  <b>{formatCompactCount(row.views)}</b>
                  <span className="admp-sr"> views</span>
                </span>
                <span className="admp-top-forks"><b>{row.copies}</b> forks</span>
                <span className="admp-top-price">
                  {priced ? <Chip tone="saffron">{formatInr(row.premiumPriceInr ?? 0)}</Chip> : <Chip>Free</Chip>}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

import { useState } from 'react'
import { forkBarPercent, type CreatorRankRow } from '../../lib/creatorRank'
import type { CachedUser } from '../../data/types'
import { Avatar, Chip } from '../ui'
import { cap } from '../../lib/labels'
import { appLink } from '../../lib/appLink'
import { CrMeterTrack } from './CrMeterRow'
import { creatorPath } from '../../lib/creatorHandle'

export function RankTable({ rows, leaderForks, me, users, visibleCount, total, onShowMore }: {
  rows: CreatorRankRow[]
  leaderForks: number
  me?: string | null
  users: CachedUser[]
  visibleCount: number
  total: number
  onShowMore: () => void
}) {
  const [plainTable, setPlainTable] = useState(false)
  const shown = rows.slice(0, Math.max(0, visibleCount))
  return (
    <section className="cr-card cr-rk-table" aria-labelledby="cr-rk-table-title">
      <div className="cr-head">
        <div>
          <h2 id="cr-rk-table-title" className="cr-head__title">{total === 1 ? 'Rank 4' : `Ranks 4 to ${total + 3}`}</h2>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" aria-pressed={plainTable} onClick={() => { setPlainTable(value => !value) }}>
          {plainTable ? 'Show ranking cards' : 'Show as a plain table'}
        </button>
      </div>

      {plainTable ? (
        <div className="cr-rk-table__scroll" tabIndex={0} role="region" aria-label="Full rankings">
          <table className="cr-rk-table__plain">
            <thead>
              <tr><th scope="col">Rank</th><th scope="col">Creator</th><th scope="col">Known for</th><th scope="col">Forks</th><th scope="col">Live routes</th><th scope="col">Views</th><th scope="col">View page</th></tr>
            </thead>
            <tbody>
              {shown.map(row => <RankTableRow key={row.id} row={row} me={me} users={users} />)}
            </tbody>
          </table>
        </div>
      ) : (
        <div>
          <div className="cr-rk-table__columns" aria-hidden="true">
            <span>Rank</span><span>Creator</span><span>Known for</span>
            <span>Forks ↓</span><span>Live routes</span><span>Views</span>
          </div>
          <ul className="cr-rk-table__rows">
            {shown.map(row => <RankRow key={row.id} row={row} leaderForks={leaderForks} me={me} users={users} />)}
          </ul>
        </div>
      )}

      {total > 0 && (
        <p className="cr-rk-table__count">Showing {shown.length} of {total}</p>
      )}
      {shown.length < rows.length && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onShowMore}>Show 25 more</button>
      )}
    </section>
  )
}

function RankMetric({ count, unit }: { count: number; unit: string }) {
  return <span><b>{count.toLocaleString('en-IN')}</b> <span className="cr-rk-unit">{count === 1 ? unit : unit + 's'}</span></span>
}

function RankRow({ row, leaderForks, me, users }: {
  leaderForks: number
  row: CreatorRankRow
  me?: string | null
  users: CachedUser[]
}) {
  const user = users.find(candidate => candidate.id === row.id)
  const isMe = row.id === me
  return (
    <li className="cr-rk-table__row" data-you={isMe ? 'true' : undefined}>
      <span className="cr-rk-table__rank">{row.rank}</span>
      <span className="cr-rk-table__creator">
        <Avatar user={user} />
        <span>{row.name}</span>
        {isMe && <Chip tone="teal">You</Chip>}
      </span>
      <span className="cr-rk-table__known"><Chip>{cap(row.knownFor)}</Chip></span>
      <div className="cr-rk-table__value cr-rk-bar">
        {leaderForks > 0 && <CrMeterTrack pct={forkBarPercent(row.forks, leaderForks)} tone="lagoon-deep" />}
        <RankMetric count={row.forks} unit="fork" />
      </div>
      <span className="cr-rk-table__value"><RankMetric count={row.plans} unit="route" /></span>
      <span className="cr-rk-table__value"><RankMetric count={row.views} unit="view" /></span>
      <a className="btn btn-secondary btn-sm" {...appLink(creatorPath(row.id, row.creatorHandle))}>View page</a>
    </li>
  )
}

function RankTableRow({ row, me, users }: {
  row: CreatorRankRow
  me?: string | null
  users: CachedUser[]
}) {
  const user = users.find(candidate => candidate.id === row.id)
  const isMe = row.id === me
  return (
    <tr data-you={isMe ? 'true' : undefined}>
      <td>{row.rank}</td>
      <td><span className="cr-rk-table__creator"><Avatar user={user} /><span>{row.name}</span>{isMe && <Chip tone="teal">You</Chip>}</span></td>
      <td><Chip>{cap(row.knownFor)}</Chip></td>
      <td>{row.forks}</td>
      <td>{row.plans}</td>
      <td>{row.views}</td>
      <td><a className="text-link" {...appLink(creatorPath(row.id, row.creatorHandle))}>View page</a></td>
    </tr>
  )
}

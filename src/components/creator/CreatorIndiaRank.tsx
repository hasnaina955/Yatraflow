import { useDb, rereadPublicSlices } from '../../store/store'
import { creatorRankSummary, rankGap } from '../../lib/creatorRank'
import { sliceState } from '../../lib/readState'
import { appLink } from '../../lib/appLink'
import { CrRankTile } from './CrRankTile'

export function CreatorIndiaRank({ creatorId, showGap }: { creatorId: string; showGap?: boolean }) {
  const db = useDb()
  const summary = creatorRankSummary(db.published, db.users, creatorId,
    sliceState(db.sliceReads, 'suggested itineraries'), sliceState(db.sliceReads, 'profiles'))
  if (summary.kind === 'unranked') return null
  return <div className="cr-india-rank" role={summary.kind === 'failed' ? 'status' : undefined}>
    {summary.kind === 'ready'
      ? <>
        <CrRankTile scope="India · All time" rank={summary.position.rank} total={summary.position.total} href="/creators" />
        <div className="cr-rank-links">
          {showGap && summary.position.rank > 1 && <span>{rankGap(summary.position)}</span>}
          <a {...appLink('/creators')}>See creator rankings →</a>
        </div>
      </>
      : summary.kind === 'reading' ? <span>India rank: Loading…</span>
        : <><span>India rank: Unavailable</span><button type="button" className="btn btn-outline btn-sm"
            onClick={() => { void rereadPublicSlices() }}>Retry ranking</button></>}
  </div>
}

import { useMemo, useState } from 'react'
import { usePublished, useUsers, useSessionUserId, useDb, rereadPublicSlices } from '../store/store'
import { sliceState } from '../lib/readState'
import { rankCreators, rankGap, rankOf, rankTableRows } from '../lib/creatorRank'
import { Avatar } from '../components/ui'
import { appLink, appLinkHref, jumpToSection } from '../lib/appLink'
import { TRAVEL_STYLES, type TravelStyle } from '../data/types'
import { countNoun } from '../lib/creatorCopy'
import { cap } from '../lib/labels'
import { PageHeader } from '../components/page/PageHeader'
import { StateBlock } from '../components/page/StateBlock'
import { FilterChip } from '../components/filters/FilterChip'
import { RankPodium } from '../components/creator/RankPodium'
import { RankTable } from '../components/creator/RankTable'

const TABLE_PAGE_SIZE = 25

export function CreatorRankingsPage() {
  const published = usePublished()
  const users = useUsers()
  const me = useSessionUserId()
  const { sliceReads } = useDb()
  const [style, setStyle] = useState<TravelStyle | undefined>(undefined)
  const [visibleCount, setVisibleCount] = useState(TABLE_PAGE_SIZE)

  const publications = sliceState(sliceReads, 'suggested itineraries')
  const profiles = sliceState(sliceReads, 'profiles')
  const read = publications === 'failed' || profiles === 'failed' ? 'failed'
    : publications === 'reading' || profiles === 'reading' ? 'reading' : 'ready'
  const retryRead = () => { void rereadPublicSlices() }
  // A partial read can omit a creator or miss a disabled account.
  const all = useMemo(() => read === 'ready' ? rankCreators(published, users) : [], [read, published, users])
  const filters = useMemo(() => read === 'ready' ? TRAVEL_STYLES.map(candidate => ({
    candidate, rows: rankCreators(published, users, { style: candidate }),
  })).filter(option => option.rows.length > 0) : [], [read, published, users])
  const active = filters.find(option => option.candidate === style)
  const ranked = active?.rows ?? all
  const view = read !== 'ready' ? read : ranked.length ? 'rows' : 'empty'
  const table = rankTableRows(ranked)
  const leaderForks = ranked[0]?.forks ?? 0
  const viewer = users.find(user => user.id === me)
  const myRank = me ? rankOf(ranked, me) : undefined
  const leadRouteFor = (id: string) => {
    const leadRouteId = ranked.find(row => row.id === id)?.leadRouteId
    return published.find(pub => pub.id === leadRouteId)
  }

  return (
    <div className="container yf-page page-enter cr-rk-page">
      <PageHeader
        kicker="Creator rankings · All time"
        headline={{ lead: 'Most forked', accent: 'creators' }}
        lede={leaderForks > 0 ? 'Each bar compares public forks with the leading creator in this list.' : 'See whose public routes travellers copy most often.'}
        actions={<div className="cr-rk-links">
          <a className="text-link" href={appLinkHref('/creators') + '#cr-rk-how-title'} onClick={jumpToSection}>How ranking works</a>
          <a className="text-link" {...appLink('/for-creators')}>How to publish a route</a>
        </div>}
      />

      {all.length > 0 && <div className="cr-rk-filter" role="group" aria-label="Ranking filters">
        <span className="cr-rk-filter__scope" aria-live="polite">India · {countNoun(ranked.length, 'creator')}{active && <> · {cap(active.candidate)}</>}</span>
        <div className="cr-rk-filter__chips">
          <FilterChip pressed={!active} onClick={() => { setStyle(undefined); setVisibleCount(TABLE_PAGE_SIZE) }}>
            All styles
          </FilterChip>
          {filters.map(({ candidate, rows }) => (
            <FilterChip key={candidate} pressed={active?.candidate === candidate} count={rows.length}
              onClick={() => {
                setStyle(active?.candidate === candidate ? undefined : candidate)
                setVisibleCount(TABLE_PAGE_SIZE)
              }}>
              {cap(candidate)}
            </FilterChip>
          ))}
        </div>
      </div>}

      {view === 'reading' && (
        <StateBlock kind="loading" titleLevel="h2" title="Loading creator rankings…" body="One moment." />
      )}
      {view === 'failed' && (
        <StateBlock
          kind="failed"
          titleLevel="h2"
          title="Could not load creator rankings."
          body="Check your connection and try again."
          actions={<button type="button" className="btn btn-primary" onClick={retryRead}>Try again</button>}
        />
      )}
      {view === 'empty' && <StateBlock kind="empty" titleLevel="h2" title="No ranked creators yet"
        actions={<a className="btn btn-outline" {...appLink('/explore')}>Explore routes</a>} />}

      {view === 'rows' && (
        <div className="cr-rk-main">
          <div className="cr-rk-podium">
            {ranked.length > 3 && (
              <div className="cr-head">
                <div>
                  <h2 className="cr-head__title">Top three in India</h2>
                </div>
              </div>
            )}
            <RankPodium rows={ranked.slice(0, 3)} users={users} leadRouteFor={leadRouteFor} />
          </div>
          {myRank && (
            <aside className="cr-card cr-rk-you" aria-labelledby="cr-rk-you-title">
              <h2 id="cr-rk-you-title" className="cr-card__title">Your rank</h2>
              {viewer && <div className="cr-rk-table__creator"><Avatar user={viewer} /><span>{viewer.profile.name}</span></div>}
              <div className="cr-rk-you__rank">#{myRank.rank} in India</div>
              {myRank.rank !== 1 && (
                <div className="cr-rk-you__gap">
                  {rankGap(myRank)}
                </div>
              )}
              <a className="btn btn-primary" {...appLink('/creator-hub')}>Open your creator hub</a>
            </aside>
          )}
        </div>
      )}

      {view === 'rows' && table.total > 0 && (
        <RankTable
          rows={table.rows}
          leaderForks={leaderForks}
          me={me}
          users={users}
          visibleCount={visibleCount}
          total={table.total}
          onShowMore={() => { setVisibleCount(count => count + TABLE_PAGE_SIZE) }}
        />
      )}

      <section className="cr-card cr-rk-how" aria-labelledby="cr-rk-how-title">
        <h2 id="cr-rk-how-title" tabIndex={-1} className="cr-card__title">How ranking works</h2>
        <ul className="cr-rk-how__list">
          <li>Ranked by forks of live public routes. Ties go to more live routes, then name.</li>
          <li>Only live public routes count.</li>
          <li>Followers on other apps never count.</li>
          <li>No one can pay for a place.</li>
        </ul>
      </section>
    </div>
  )
}

// ============ Admin Content tab: Published itineraries moderation ============
import '../../styles/pages/admin-tabs.css'
import '../../styles/pages/admin-content-claims.css'
import { useMemo, useState, type CSSProperties, type JSX } from 'react'
import { CoverMedia } from '../CoverMedia'
import { publicationIdentity } from '../../lib/publicationIdentity'
import type { PublishedItinerary } from '../../data/types'
import { compareAdminNames } from '../../lib/adminDirectory'
import { appLink } from '../../lib/appLink'
import { guidePath } from '../../lib/guideAddress'
import { staggerStep } from '../../lib/motion'
import { visibleRoutePlaces } from '../../lib/publicPlace'
import { rowsView, sliceState, type ReadState } from '../../lib/readState'
import { adminUnpublish, rereadPublicSlices, rereadTrips, useDb } from '../../store/store'
import { StateBlock } from '../page/StateBlock'
import { Chip, ConfirmDialog } from '../ui'
import { AdminListSelect } from './AdminListSelect'
import {
  AdminFilterChips,
  AdminTabCard,
  AdminTabSearch,
  AdminTabToolbar,
  type AdminFilterChip,
} from './AdminTabPrimitives'

export const CONTENT_SORTS = [
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
  ['title', 'Title A–Z'],
  ['views', 'Most views'],
  ['forks', 'Most forks'],
] as const

export type ContentSort = (typeof CONTENT_SORTS)[number][0]
export type ContentFilter = 'all' | 'live' | 'withdrawn'

export interface ContentCounts {
  all: number
  live: number
  withdrawn: number
}

export function computeContentCounts(items: readonly PublishedItinerary[]): ContentCounts {
  let live = 0
  let withdrawn = 0
  for (const row of items) {
    if (row.unpublishedAt) withdrawn += 1
    else live += 1
  }
  return { all: items.length, live, withdrawn }
}

export function filterAndSortPublications(
  items: readonly PublishedItinerary[],
  creatorNames: ReadonlyMap<string, string>,
  options: { q: string; filter: ContentFilter; sort: ContentSort },
): PublishedItinerary[] {
  const needle = options.q.trim().toLowerCase()
  return items
    .filter(row => options.filter === 'all' || (options.filter === 'withdrawn') === Boolean(row.unpublishedAt))
    .filter(row => !needle || `${row.title} ${creatorNames.get(row.creatorId) ?? ''}`.toLowerCase().includes(needle))
    .sort((a, b) => {
      const newest = b.publishedAt - a.publishedAt
      if (options.sort === 'title') return compareAdminNames(a.title, b.title) || newest
      if (options.sort === 'views') return b.views - a.views || newest
      if (options.sort === 'forks') return b.copies - a.copies || newest
      return options.sort === 'oldest' ? -newest : newest
    })
}

export function formatPublicationDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Not available'
  return new Date(ms).toLocaleDateString()
}

export function unpublishDisabledTooltip(unpublishedAt: number): string {
  return `Already unpublished on ${formatPublicationDate(unpublishedAt)}. The creator can re-publish from their Share tab.`
}

export function missingTripLabel(state: ReadState): string {
  if (state === 'reading') return 'Loading trip…'
  if (state === 'failed') return 'Trip unavailable'
  return 'Trip not found'
}

export function AdminContentTab(): JSX.Element {
  const db = useDb()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<ContentSort>('newest')
  const [filter, setFilter] = useState<ContentFilter>('all')
  const [busy, setBusy] = useState(false)
  const [confirmUnpub, setConfirmUnpub] = useState<PublishedItinerary | null>(null)
  const [unpublishError, setUnpublishError] = useState(false)
  const [readRetrying, setReadRetrying] = useState(false)

  const creatorNames = useMemo(
    () => new Map(db.users.map(user => [user.id, user.profile.name])),
    [db.users],
  )
  const counts = useMemo(() => computeContentCounts(db.published), [db.published])
  const pubs = useMemo(
    () => filterAndSortPublications(db.published, creatorNames, { q, filter, sort }),
    [creatorNames, db.published, filter, q, sort],
  )
  const trips = useMemo(() => new Map(db.trips.map(trip => [trip.id, trip])), [db.trips])

  // A failed read keeps cached rows. Only a clean empty read says nothing is published.
  const pubsRead = sliceState(db.sliceReads, 'suggested itineraries')
  const pubsView = rowsView(pubsRead, pubs.length)
  const tripsRead = sliceState(db.sliceReads, 'trips')
  const creatorsRead = sliceState(db.sliceReads, 'profiles')

  const filterItems: ReadonlyArray<AdminFilterChip<ContentFilter>> = [
    { key: 'all', label: 'All', count: pubsRead === 'ready' ? counts.all : undefined },
    { key: 'live', label: 'Live', count: pubsRead === 'ready' ? counts.live : undefined },
    { key: 'withdrawn', label: 'Withdrawn', count: pubsRead === 'ready' ? counts.withdrawn : undefined },
  ]

  function clearFilters() {
    setQ('')
    setFilter('all')
  }

  function retryRead() {
    setUnpublishError(false)
    setReadRetrying(true)
    void rereadPublicSlices().finally(() => { setReadRetrying(false) })
  }

  return (
    <div className="admt-stack admcc-scope">
      <AdminTabCard
        id="adm-content-card"
        eyebrow="Content"
        title="Published itineraries"
        subtitle="Unpublishing takes a plan off Explore and stops it selling. Existing buyers keep access."
      >
        <AdminTabToolbar className="admcc-toolbar">
          <AdminTabSearch
            value={q}
            onChange={setQ}
            placeholder="Itinerary title or creator"
            ariaLabel="Search publications"
          />
          <div className="admcc-sort">
            <AdminListSelect
              label="Sort by"
              name="Sort publications"
              value={sort}
              options={CONTENT_SORTS}
              onChange={setSort}
            />
          </div>
        </AdminTabToolbar>

        <AdminFilterChips
          label="Publication status"
          items={filterItems}
          value={filter}
          onChange={setFilter}
        />

        {busy && <p className="admt-note" role="status">Unpublishing itinerary…</p>}
        {unpublishError && (
          <StateBlock
            kind="failed"
            size="compact"
            title="Could not confirm the change."
            body="Refresh the list to check the publication status."
            actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryRead}>Refresh</button>}
          />
        )}

        {pubsRead === 'ready' && (q.trim() || filter !== 'all') && (
          <p className="admt-count" role="status">
            {pubs.length} of {db.published.length} publications
          </p>
        )}

        {db.published.length > 0 && creatorsRead === 'failed' && pubsRead === 'ready' && (
          <StateBlock
            kind="kept"
            size="compact"
            title="Some creator names may be missing."
            body="Search by itinerary title or try again."
            actions={<button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryRead}>Try again</button>}
          />
        )}

        {pubsView === 'failed' ? (
          <StateBlock
            kind="failed"
            size="compact"
            title="Could not load published itineraries."
            body="Check your connection and try again."
            actions={(
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={readRetrying}
                onClick={retryRead}
              >
                {readRetrying ? 'Trying…' : 'Try again'}
              </button>
            )}
          />
        ) : pubsView === 'reading' ? (
          <StateBlock kind="loading" size="compact" title="Loading published itineraries…" />
        ) : pubsView === 'empty' ? (
          db.published.length > 0 ? (
            <StateBlock
              kind="empty"
              size="compact"
              title={q.trim() && creatorsRead !== 'ready' ? 'No matches in the available data' : 'No publications match'}
              body="Clear the search or change the status filter."
              actions={(
                <button type="button" className="btn btn-outline btn-sm" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            />
          ) : (
            <StateBlock
              kind="empty"
              size="compact"
              title="Nothing published"
              body="Published itineraries appear here for moderation."
            />
          )
        ) : (
          <>
            {pubsView === 'kept' && (
              <StateBlock
                kind="kept"
                size="compact"
                title="Could not refresh published itineraries."
                body="Showing the ones that loaded."
                actions={(
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={readRetrying}
                    onClick={retryRead}
                  >
                    {readRetrying ? 'Trying…' : 'Try again'}
                  </button>
                )}
              />
            )}

            {tripsRead === 'failed' && (
              <StateBlock
                kind="kept"
                size="compact"
                title="Could not refresh trips."
                body="You can only unpublish an itinerary if its trip is available."
                actions={(
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={readRetrying}
                    onClick={() => {
                      setReadRetrying(true)
                      void rereadTrips().finally(() => { setReadRetrying(false) })
                    }}
                  >
                    {readRetrying ? 'Trying…' : 'Retry trips'}
                  </button>
                )}
              />
            )}

            <div className="admt-row-cols admcc-content-cols" aria-hidden="true">
              <span>Itinerary</span>
              <span>State</span>
              <span>Creator</span>
              <span>Published</span>
              <span className="admcc-num">Views</span>
              <span className="admcc-num">Forks</span>
              <span className="admcc-num">Actions</span>
            </div>

            <div className="admt-rows" role="list" aria-label="Published itineraries">
              {pubs.map(p => {
                const creator = creatorNames.get(p.creatorId)?.trim()
                const route = visibleRoutePlaces(p.routeSummary).join(' → ')
                const trip = trips.get(p.tripId)
                const step = staggerStep(pubs.indexOf(p))
                return (
                  <article
                    key={p.id}
                    role="listitem"
                    className={`admt-row admcc-content-row${p.unpublishedAt ? ' is-withdrawn' : ''}`}
                    style={{ '--admcc-step': step } as CSSProperties}
                  >
                    <div className="admcc-cell admcc-cell--main">
                      <span className={`admcc-thumb${p.coverImageUrl ? '' : ' admcc-thumb--empty'}`} aria-hidden="true">
                        <CoverMedia plan={publicationIdentity(p).cover} sizes="62px" ratio="1:1" />
                      </span>
                      <a className="admcc-pub-copy admcc-pub-title" {...appLink(guidePath(p.id, p.title))}>
                        <span>{p.title}</span>
                        {route && <span className="admcc-pub-route">{route}</span>}
                      </a>
                    </div>

                    <div className="admcc-cell admcc-cell--state">
                      {p.unpublishedAt
                        ? <Chip tone="info">Unpublished {new Date(p.unpublishedAt).toLocaleDateString()}</Chip>
                        : <Chip tone="ok">Live</Chip>}
                    </div>

                    <div className="admcc-byline">
                      <span className="admcc-cell admcc-meta admcc-owner">
                        {creator && <span className="admcc-cell-label">By </span>}
                        {creator || (creatorsRead === 'reading' ? 'Loading creator…' : 'Creator unavailable')}
                      </span>
                      <span className="admcc-cell admcc-meta">
                        <span className="admcc-cell-label">Published </span>
                        {formatPublicationDate(p.publishedAt)}
                      </span>
                    </div>

                    <div className="admcc-stats">
                      <span className="admcc-cell admcc-num">
                        <span className="admcc-stat">{p.views.toLocaleString('en-IN')}</span>
                        <span className="admcc-cell-label"> Views</span>
                      </span>
                      <span className="admcc-cell admcc-num">
                        <span className="admcc-stat">{p.copies.toLocaleString('en-IN')}</span>
                        <span className="admcc-cell-label"> Forks</span>
                      </span>
                    </div>

                    <div className="admcc-cell admcc-cell--action">
                      {trip ? (
                        p.unpublishedAt ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled
                            title={`Already unpublished on ${new Date(p.unpublishedAt).toLocaleDateString()}. The creator can re-publish from their Share tab.`}
                          >
                            Unpublish
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy || readRetrying}
                            onClick={() => { setConfirmUnpub(p) }}
                          >
                            Unpublish
                          </button>
                        )
                      ) : (
                        <span className="admcc-muted">{missingTripLabel(tripsRead)}</span>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        )}
      </AdminTabCard>

      <ConfirmDialog
        open={Boolean(confirmUnpub)}
        title={`Unpublish “${confirmUnpub?.title ?? ''}”?`}
        body="It leaves Explore and stops selling. The trip itself is not touched, the creator keeps its sales history, and anyone who already unlocked it keeps the full plan. The creator can re-publish from their Share tab."
        confirmLabel="Unpublish"
        danger
        onConfirm={() => {
          if (!confirmUnpub || busy) return
          const id = confirmUnpub.tripId
          setConfirmUnpub(null)
          setUnpublishError(false)
          if (!trips.has(id) || !db.published.some(p => p.id === confirmUnpub.id && p.tripId === id && !p.unpublishedAt)) {
            setUnpublishError(true)
            return
          }
          setBusy(true)
          void adminUnpublish(id)
            .then(ok => { setUnpublishError(!ok) })
            .catch(() => { setUnpublishError(true) })
            .finally(() => { setBusy(false) })
        }}
        onClose={() => { setConfirmUnpub(null) }}
      />
    </div>
  )
}

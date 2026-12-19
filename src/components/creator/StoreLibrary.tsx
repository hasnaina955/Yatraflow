// ============ Creator storefront — route library ============
// The section head, the "Starting from" filter and the card grid, with every
// read state drawn through StateBlock. Props only: the page owns the read, the
// rows, filters and actions. A guide can return to this exact selection.
import { guidePath } from '../../lib/guideAddress'
import { countNoun } from '../../lib/creatorCopy'
import { useRef } from 'react'
import { Compass, MapPin } from 'lucide-react'
import type { CachedUser, PublishedItinerary } from '../../data/types'
import { filterByStart, libraryOrder, seasonShelf, startPlaces } from '../../lib/creatorStorefront'
import { emptyCopyFor } from '../../lib/readState'
import type { ReadState, RowsView } from '../../lib/readState'
import { PubCard } from '../PubCard'
import { StateBlock } from '../page/StateBlock'
import { FilterChip } from '../filters/FilterChip'
import { CrSectionHead } from './CrSectionHead'
import { StoreRouteStamp } from './StoreRouteStamp'
import { StoreMonths } from './StoreMonths'
import { bestMonthIndexes, routesForMonth, routeMonthName } from '../../lib/creatorFacts'
import { appLink } from '../../lib/appLink'
import { ExploreCover } from '../explore/ExploreCover'
import { formatInr } from '../../lib/engine'

export function StoreLibrary({ featuredId, newestFirst, setNewestFirst, start, setStart, thisMonth, setThisMonth, owner, name, pubs, view, read, month, retry, creator, savedIds, needsLogin, onFork, onToggleSave, onNavigate, emptyIsNotCreator }: {
  featuredId?: string
  newestFirst: boolean
  setNewestFirst: (value: boolean) => void
  start: string | null
  setStart: (value: string | null) => void
  thisMonth: boolean
  setThisMonth: (value: boolean) => void
  owner: boolean
  name: string
  pubs: PublishedItinerary[]
  /** The rowsView verdict for the publications slice, decided by the page. */
  view: RowsView
  read: ReadState
  month: number
  retry: () => void
  creator: CachedUser
  savedIds: (id: string) => boolean
  needsLogin: boolean
  onFork: (pub: PublishedItinerary) => void
  onToggleSave: (id: string) => void
  onNavigate: (route: string) => void
  /** Zero live routes after a ready read: a non-creator gets the invite copy. */
  emptyIsNotCreator: boolean
}) {
  const filters = useRef<HTMLDivElement>(null)
  const places = startPlaces(pubs)
  const hasMonths = read === 'ready' && pubs.some(pub => bestMonthIndexes(pub.bestMonths).length > 0)
  const seasonal = hasMonths ? routesForMonth(pubs, month) : []
  const activePlace = places.length >= 2 && places.some(p => p.place === start) ? start : null
  const byMonth = thisMonth && hasMonths
  const filtered = activePlace !== null || byMonth
  const shelf = seasonShelf(pubs, month)
  const rows = libraryOrder(filterByStart(byMonth ? seasonal : pubs, activePlace), newestFirst ? undefined : featuredId)
  function clearFilters() {
    setStart(null)
    setThisMonth(false)
    filters.current?.querySelector('button')?.focus({ preventScroll: true })
  }
  const libraryTitle = `${countNoun(pubs.length, 'route')} by ${name}`
  const anyPrice = pubs.some(pub => !!pub.premiumPriceInr)
  if (view === 'reading') {
    return (
      <section className="container cr-store-library" id="creator-library" tabIndex={-1}>
        <StateBlock kind="loading" title={`Loading ${name}’s routes…`} body="One moment." />
      </section>
    )
  }
  if (view === 'failed') {
    const copy = emptyCopyFor(read, 'publications', retry)
    return (
      <section className="container cr-store-library" id="creator-library" tabIndex={-1}>
        <StateBlock kind="failed" icon={<MapPin size={38} aria-hidden />} title={copy.title} body={copy.body}
          actions={<button className="btn btn-primary" onClick={retry}>Try again</button>} />
      </section>
    )
  }
  if (view === 'empty') {
    return (
      <section className="container cr-store-library" id="creator-library" tabIndex={-1}>
        {emptyIsNotCreator ? (
          <StateBlock kind="empty" icon={<Compass size={38} aria-hidden />} title="No creator page here yet"
            body={`${name} hasn’t enabled creator mode or published an itinerary.`}
            actions={<button className="btn btn-primary" onClick={() => { onNavigate('/explore') }}>Explore itineraries</button>} />
        ) : (
          <StateBlock kind="empty" icon={<MapPin size={38} aria-hidden />} title="No itineraries published yet"
            body={owner ? 'Choose a trip and publish it from the Share tab.' : 'New routes will appear here when the creator publishes them.'}
            actions={owner ? <a className="btn btn-primary" {...appLink('/trips')}>Choose a trip</a>
              : <a className="btn btn-outline" {...appLink('/explore')}>Explore other routes</a>} />
        )}
      </section>
    )
  }
  return (<>
    <section className="container cr-store-library" id="creator-library" tabIndex={-1}
      aria-labelledby="creator-library-title">
      <CrSectionHead
        kicker="Route library"
        title={<span aria-live="polite">{filtered ? `${rows.length} of ${libraryTitle}` : libraryTitle}</span>}
        actions={filtered && <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>Clear filters</button>}
        id="creator-library-title"
        note={anyPrice ? `Plan price covers access to the guide. The budget estimates the trip cost per person.` : undefined}
      />
      {view === 'kept' && (
        <StateBlock kind="kept" size="compact" title="Couldn’t refresh these publications."
          body="Showing the ones that loaded."
          actions={<button className="btn btn-outline btn-sm" onClick={retry}>Try again</button>} />
      )}
      <div className="cr-store-controls" ref={filters}>
        {places.length >= 2 && (
          <div className="cr-store-filter" role="group" aria-label="Filter routes by start place">
            <span className="cr-store-filter-label">Starting from</span>
            {places.map(place => (
              <FilterChip key={place.place} pressed={activePlace === place.place} count={byMonth ? filterByStart(seasonal, place.place).length : place.count}
                onClick={() => { setStart(start === place.place ? null : place.place) }}>
                {place.place}
              </FilterChip>
            ))}
          </div>
        )}
        {hasMonths && <div className="cr-store-filter" role="group" aria-label="Filter routes by month">
          <FilterChip pressed={!thisMonth} onClick={() => { setThisMonth(false) }}>Any month</FilterChip>
          <FilterChip pressed={thisMonth} count={filterByStart(seasonal, activePlace).length} onClick={() => { setThisMonth(true) }}>Good in {routeMonthName(month)}</FilterChip>
        </div>}
        {featuredId && pubs.length > 1 && <div className="cr-store-filter cr-store-sort" role="group" aria-label="Route order">
          <FilterChip pressed={!newestFirst} onClick={() => { setNewestFirst(false) }}>Featured first</FilterChip>
          <FilterChip pressed={newestFirst} onClick={() => { setNewestFirst(true) }}>Newest first</FilterChip>
        </div>}
      </div>
      {rows.length === 0 && <StateBlock kind="empty" size="compact" title="No matching routes"
        body="Try another starting point or travel month."
        actions={<button type="button" className="btn btn-outline" onClick={clearFilters}>Show all routes</button>} />}
      <div className="cr-store-grid">
        {rows.map((pub, index) => (
          <PubCard key={pub.id} pub={pub} creator={creator} saved={savedIds(pub.id)} enterIndex={index}
            footer={<div className="cr-store-card-facts">
              {hasMonths && <StoreMonths mask={pub.bestMonths} month={month} />}
              <StoreRouteStamp pub={pub} />
            </div>}
            onFork={() => { onFork(pub) }} onToggleSave={() => { onToggleSave(pub.id) }} needsLogin={needsLogin} />
        ))}
      </div>
    </section>
    {!filtered && hasMonths && shelf.routes.length > 0 && <section className="container cr-store-seasonal" aria-labelledby="creator-season-title">
      <CrSectionHead kicker="Good this season" title={shelf.range} id="creator-season-title"
        note={`Current month · ${routeMonthName(month)} (ringed) · Excluded without dates · ${shelf.unknown}`} />
      <div className="cr-store-seasonal-grid">
        {shelf.routes.map(pub => <a key={pub.id} className="cr-store-seasonal-route" {...appLink(guidePath(pub.id, pub.title, pub.slug))}>
          <div className="cr-store-seasonal-cover"><ExploreCover pub={pub} sizes="64px" /></div>
          <div className="cr-store-seasonal-body"><h3>{pub.title}</h3>
            <span>{pub.premiumPriceInr ? formatInr(pub.premiumPriceInr) : 'Free'}</span>
            <StoreMonths mask={pub.bestMonths} month={month} />
          </div>
        </a>)}
      </div>
    </section>}
  </>)
}

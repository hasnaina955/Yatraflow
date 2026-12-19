import type { PublishedItinerary } from '../../data/types'
import { guidePath } from '../../lib/guideAddress'
import { appLink } from '../../lib/appLink'
import { visibleRoutePlaces } from '../../lib/publicPlace'
import { formatInr } from '../../lib/engine'
import { StoreMonths } from './StoreMonths'
import { StoreRouteStamp } from './StoreRouteStamp'
import { countNoun } from '../../lib/creatorCopy'

export function StoreFeaturedFacts({ pub, month, showMonths }: { pub: PublishedItinerary; month: number; showMonths: boolean }) {
  const places = visibleRoutePlaces(pub.routeSummary).length
  return <>
    <p className="cr-store-feature-summary">
      {countNoun(pub.durationDays, 'day')} · {countNoun(pub.copies, 'fork')}
      {pub.plannedKm !== undefined && ` · Planned km · ${pub.plannedKm.toLocaleString('en-IN')}`}
      {places > 0 && ` · ${countNoun(places, 'place')}`}
    </p>
    <a className="btn btn-outline btn-sm cr-store-preview" {...appLink(guidePath(pub.id, pub.title, pub.slug))}>Look inside</a>
    <dl className="cr-store-prices">
      <div className={pub.premiumPriceInr ? 'cr-store-price cr-store-price--paid' : 'cr-store-price'}>
        <dt>Plan price</dt>
        <dd>{pub.premiumPriceInr ? formatInr(pub.premiumPriceInr) : 'Free'}</dd>
        <span>{pub.premiumPriceInr ? 'One payment' : 'Free to read'}</span>
      </div>
      <div className="cr-store-price">
        <dt>Planning budget</dt>
        <dd>{pub.estimatedBudgetPerPersonInr > 0 ? formatInr(pub.estimatedBudgetPerPersonInr) : 'Not available'}</dd>
        <span>Per person · Published by the creator</span>
      </div>
    </dl>
    <div className="cr-store-route-facts">
      {pub.bestSeason && <p className="cr-store-season">{pub.bestSeason}</p>}
      {showMonths && <StoreMonths mask={pub.bestMonths} month={month} />}
      <StoreRouteStamp pub={pub} />
    </div>
  </>
}

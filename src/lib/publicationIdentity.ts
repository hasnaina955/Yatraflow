import type { PublishedItinerary } from '../data/types'
import { artIdFromCoverUrl } from './artCover'
import { visibleRoutePlaces } from './publicPlace'
import { coverPlanFor, type CoverPlan } from './regionArt'
import { sizedCoverUrl } from './tripThumb'
import { regionFor } from './tripsPage'

type PublicationSource = Pick<PublishedItinerary, 'id' | 'coverImageUrl' | 'routeSummary'>

/** The card and public page must agree even if the source trip changes. */
export function publicationIdentity(pub: PublicationSource): { route: string[]; cover: CoverPlan } {
  // Publishing reserves slot zero for the coarsened origin, which may be
  // blank. Keep an explicit return leg in the text, out of the art search.
  const summary = Array.isArray(pub.routeSummary) ? pub.routeSummary : []
  const route = visibleRoutePlaces(summary)
  const [startLocation] = visibleRoutePlaces(summary.slice(0, 1))
  const destinations = visibleRoutePlaces(summary.slice(1))
  if (destinations.length > 1 && startLocation &&
    destinations[destinations.length - 1].toLowerCase() === startLocation.toLowerCase()) {
    destinations.pop()
  }

  const scene = artIdFromCoverUrl(pub.coverImageUrl)
  const cover = coverPlanFor({
    userCover: pub.coverImageUrl && !scene ? sizedCoverUrl(pub.coverImageUrl) : undefined,
    seed: pub.id + ':cover',
    destinations,
    startLocation,
    placeCount: destinations.length,
    region: regionFor({ destinations }),
  })
  if (scene) {
    // Use the bundled responsive files for an explicit artwork selection.
    cover.candidates = [
      { kind: 'generated', id: scene },
      ...cover.candidates.filter(candidate => candidate.kind !== 'generated' || candidate.id !== scene),
    ]
  }
  return { route, cover }
}

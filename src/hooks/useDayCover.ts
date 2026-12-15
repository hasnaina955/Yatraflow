import { useMemo } from 'react'
import type { ItineraryDay, Trip } from '../data/types'
import { coverPlanFor, type CoverPlan } from '../lib/regionArt'
import { regionFor } from '../lib/tripsPage'
import { sizedCoverUrl } from '../lib/tripThumb'

/** The Board and Timeline both need the region, even for a closed day. */
export function useDayCoverHint(trip: Trip) {
  // The store clones destinations on every save. Keep the same hint across
  // unrelated edits. JSON preserves order and delimiters in place names.
  const places = JSON.stringify(trip.destinations)
  return useMemo(
    () => ({ id: trip.id, coverEmoji: trip.coverEmoji, destinations: JSON.parse(places) as string[], startLocation: trip.startLocation }),
    [trip.id, trip.coverEmoji, places, trip.startLocation],
  )
}

/**
 * The day's cover plan: the traveller's own upload when there is one, else the
 * generated scene for where the day goes.
 *
 * The day gets its own `regionArt` plan rather than a live Wikipedia lookup.
 * A lookup was the obvious idea and it failed in practice: 9 of 10 real stop
 * names ("Panaji market", "Colva beach", "Candolim beach") resolve to nothing,
 * and the one that did resolve — "South Goa" — returned a district locator MAP,
 * which the card drew as a 132px band of cartography. The generated scenes are
 * local, always available, and the same artwork the trip's own cover uses, so a
 * day card and its trip header never disagree about what a place looks like.
 */
export function useDayCover(day: ItineraryDay, trip: Pick<Trip, 'id' | 'coverEmoji' | 'destinations' | 'startLocation'> | undefined): CoverPlan {
  return useMemo(() => {
    const places = day.stops.filter(s => !s.auto).map(s => s.title.trim()).filter(Boolean)
    const regionEvidence: string[] = [...(trip?.destinations ?? [])]
    if (trip?.startLocation) regionEvidence.push(trip.startLocation)
    return coverPlanFor({
      // Sized on the way in, like every other cover surface, so a day cover
      // stored before sizing existed is still requested at the full width.
      userCover: day.coverImageUrl ? sizedCoverUrl(day.coverImageUrl) : '',
      fallbackEmoji: trip?.coverEmoji,
      // The region matcher reads the trip's destinations AND its start place. The
      // table is deliberately narrow — "Palolem" alone is not "Goa" — but a start
      // place names the state ("Panaji, Goa"), which resolves a trip whose
      // destinations are only towns. Trip-level evidence also keeps a day card
      // and its trip header on the same region's artwork.
      region: regionFor({ destinations: regionEvidence }),
      // The day's index picks the scene, so consecutive days step through the
      // region's family instead of repeating one image. A hash of the day's text
      // looked nicer but collided: "Panaji market" and "Colva beach" hashed to
      // the same Goa scene, and two neighbouring days drew the same picture.
      seed: trip?.id ?? 'day',
      sceneIndex: day.index,
      placeCount: Math.max(1, places.length),
      destinations: places.length ? places : day.title ? [day.title] : [],
    })
  }, [day.coverImageUrl, day.index, day.title, day.stops, trip])
}

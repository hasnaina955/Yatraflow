// ============ Native Home: "Bought from <creator>" (row 27d) ============
// A trip forked from a publication records that publication (`sourcePubId`).
// A fork alone is not a purchase: a free plan is forked the same way. What
// proves a purchase is an ENTITLEMENT for that publication, held by this user.
// A refund deletes the entitlement, so a refunded plan loses its label too.
//
// The label names the creator by first name, from the publication's creator in
// the users cache. With no entitlement, no publication row or no creator name
// there is no label: a provenance line with a blank in it is worse than none.
// Pure: the caller does the one read.

import type { CachedUser, PublishedItinerary, Trip } from '../data/types'
import type { Entitlement } from './payments'
import { creatorFirstName } from './purchases'

type Provenance = Pick<Trip, 'creationKind' | 'sourcePubId'>

/** The publication ids of the trips that were forked. The caller reads the
 *  user's entitlements only when this list is not empty. Sorted and unique, so
 *  it can be the key of an effect. */
export function forkedPubIds(trips: readonly Provenance[]): string[] {
  const ids = new Set<string>()
  for (const trip of trips) {
    if (trip.creationKind === 'forked' && trip.sourcePubId) ids.add(trip.sourcePubId)
  }
  return [...ids].sort()
}

/** "Bought from Jyothi", or null when any link in the chain is missing. */
export function boughtFromLabel(
  trip: Provenance,
  entitlements: readonly Pick<Entitlement, 'pubId'>[],
  pubs: readonly Pick<PublishedItinerary, 'id' | 'creatorId'>[],
  users: readonly Pick<CachedUser, 'id' | 'profile'>[],
): string | null {
  if (trip.creationKind !== 'forked' || !trip.sourcePubId) return null
  const pubId = trip.sourcePubId
  if (!entitlements.some(e => e.pubId === pubId)) return null
  const pub = pubs.find(p => p.id === pubId)
  if (!pub) return null
  const first = creatorFirstName(users.find(u => u.id === pub.creatorId)?.profile?.name)
  return first ? `Bought from ${first}` : null
}

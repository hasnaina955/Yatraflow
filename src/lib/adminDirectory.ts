import type { ActivityEntry, PublishedItinerary, Trip } from '../data/types'
import type { AdminAuditEntry } from '../store/store'

const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export const compareAdminNames = names.compare

export function countOwnedTrips(trips: readonly Trip[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const trip of trips) {
    for (const userId of new Set(trip.members?.filter(member => member.role === 'owner').map(member => member.userId))) {
      counts.set(userId, (counts.get(userId) ?? 0) + 1)
    }
  }
  return counts
}

export function adminUserRecords(
  userId: string,
  trips: readonly Trip[],
  publications: readonly PublishedItinerary[],
  activity: readonly ActivityEntry[],
  audit: readonly AdminAuditEntry[],
) {
  return {
    memberships: trips.flatMap(trip => {
      const member = trip.members?.find(row => row.userId === userId)
      return member ? [{ trip, member }] : []
    }).sort((a, b) => b.trip.updatedAt - a.trip.updatedAt || compareAdminNames(a.trip.name, b.trip.name)),
    publications: publications.filter(row => row.creatorId === userId).sort((a, b) => b.publishedAt - a.publishedAt),
    activity: activity.filter(row => row.actorId === userId).sort((a, b) => b.at - a.at),
    audit: audit.filter(row => row.actorId === userId
      || (row.targetType === 'user' && row.targetId === userId)
      || (row.action === 'trip.remove_member' && row.detail.removed_user_id === userId))
      .sort((a, b) => b.at - a.at),
  }
}

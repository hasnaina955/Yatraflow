import { describe, expect, it } from 'vitest'
import { seedData } from '../src/data/seed'
import { adminUserRecords, compareAdminNames, countOwnedTrips } from '../src/lib/adminDirectory'
import type { AdminAuditEntry } from '../src/store/store'

const trip = seedData.trips[0]
const publication = seedData.published[0]
const trips = [
  { ...trip, id: 'owned', updatedAt: 10, members: [{ userId: 'sam', role: 'owner', joinedAt: 1 }] as const },
  { ...trip, id: 'shared', updatedAt: 20, members: [{ userId: 'sam', role: 'editor', joinedAt: 2 }] as const },
  { ...trip, id: 'other', updatedAt: 30, members: [{ userId: 'pat', role: 'owner', joinedAt: 3 }] as const },
].map(row => ({ ...row, members: [...row.members] }))
const actions: AdminAuditEntry[] = [
  { id: 'changed', actorId: 'pat', action: 'user.disable', targetType: 'user', targetId: 'sam', detail: {}, at: 1 },
  { id: 'actor', actorId: 'sam', action: 'user.enable', targetType: 'user', targetId: 'pat', detail: {}, at: 3 },
  { id: 'removed', actorId: 'pat', action: 'trip.remove_member', targetType: 'trip', targetId: 'shared', detail: { removed_user_id: 'sam' }, at: 4 },
  { id: 'unrelated', actorId: 'pat', action: 'trip.delete', targetType: 'trip', targetId: 'sam', detail: {}, at: 5 },
]

describe('Admin account records', () => {
  it('includes the selected account’s memberships, publications, activity and audit entries', () => {
    const records = adminUserRecords('sam', trips, [
      { ...publication, creatorId: 'pat' },
      { ...publication, id: 'withdrawn', creatorId: 'sam', unpublishedAt: 8 },
    ], [
      { id: 'a1', tripId: 'owned', actorId: 'pat', verb: 'joined', at: 10 },
      { id: 'a2', tripId: 'shared', actorId: 'sam', verb: 'edited', at: 20 },
    ], actions)
    expect(records.memberships.map(({ trip, member }) => [trip.id, member.role])).toEqual([
      ['shared', 'editor'], ['owned', 'owner'],
    ])
    expect(records.publications.map(row => row.id)).toEqual(['withdrawn'])
    expect(records.activity.map(row => row.id)).toEqual(['a2'])
    expect(records.audit.map(row => row.id)).toEqual(['removed', 'actor', 'changed'])
    expect(trips[0].id).toBe('owned')
  })

  it('counts ownership once per trip and sorts names with numeric suffixes naturally', () => {
    const owned = { ...trips[0], members: [...trips[0].members, ...trips[0].members] }
    expect([...countOwnedTrips([owned, ...trips.slice(1)])]).toEqual([['sam', 1], ['pat', 1]])
    expect(['Trip 10', 'trip 2', 'Alpine'].sort(compareAdminNames)).toEqual(['Alpine', 'trip 2', 'Trip 10'])
  })
})

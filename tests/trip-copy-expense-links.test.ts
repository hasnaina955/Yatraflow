// ============ A trip copy rewrites its expense → stop links ============
// buildTripCopy re-issues every day, stop and expense id, so any row that
// references a stop must be rewritten through the same old-to-new map.
// Commitments already were; expenses kept the SOURCE trip's stop id, which
// points at no row in the copy — the expense's link dangled after every fork,
// duplicate and import.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { seedData } from '../src/data/seed'
import type { Trip } from '../src/data/types'

const notice = vi.hoisted(() => vi.fn())
vi.mock('../src/components/ui', () => ({ toast: notice }))
// A copy persists in the background. This stub accepts those writes so they
// cannot reject unseen; the test reads the copy object, not the transport.
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
    from: () => {
      const chain: unknown = new Proxy({}, {
        get: (_target, key) => (key === 'then'
          ? (resolve: (value: unknown) => unknown) => resolve({ data: null, error: null })
          : () => chain),
      })
      return chain
    },
    rpc: async () => ({ data: null, error: null }),
  },
}))

let store: typeof import('../src/store/store')

/** A real seed-shaped trip with one expense linked to a stop, one unlinked. */
function sourceTrip(): Trip {
  const trip = structuredClone(seedData.trips[0])
  trip.id = 'copy-source'
  trip.members = [{ userId: 'owner', role: 'owner', joinedAt: 1 }]
  const stop = trip.days[0].stops[0]
  trip.expenses = [
    { id: 'ex-stop', label: 'Entry', category: 'activities', amountInr: 500, stopId: stop.id, dayIndex: 0 },
    { id: 'ex-free', label: 'Fuel', category: 'transport', amountInr: 2000 },
  ]
  return trip
}

beforeEach(async () => {
  vi.resetModules()
  store = await import('../src/store/store')
  notice.mockClear()
  const db = store.getSnapshot()
  db.sessionUserId = 'owner'
  db.trips = [sourceTrip()]
})

describe('buildTripCopy — expense stop links follow the copied stops', () => {
  it('points a copied expense at the copied stop, not the source id', () => {
    const source = store.tripById('copy-source')!
    const oldStopId = source.days[0].stops[0].id
    const copy = store.duplicateTrip(source, 'owner')
    const copiedStopIds = new Set(copy.days.flatMap(d => d.stops.map(s => s.id)))
    const linked = copy.expenses.find(e => e.label === 'Entry')!
    expect(linked.stopId).toBeDefined()
    expect(linked.stopId).not.toBe(oldStopId)
    expect(copiedStopIds.has(linked.stopId!)).toBe(true)
  })

  it('leaves an expense that had no stop link alone', () => {
    const copy = store.duplicateTrip(store.tripById('copy-source')!, 'owner')
    expect(copy.expenses.find(e => e.label === 'Fuel')?.stopId).toBeUndefined()
  })

  it('drops a link to a stop the locked-day fork does not copy', async () => {
    const source = store.tripById('copy-source')!
    const lockedStopId = source.days[1].stops[0].id
    // The expense sits on the free day but points at a stop on the day the
    // fork empties. The map cannot resolve it, so the link must not survive.
    source.expenses = [
      ...source.expenses,
      { id: 'ex-locked', label: 'Cross-day', category: 'activities', amountInr: 100, stopId: lockedStopId, dayIndex: 0 },
    ]
    const { trip: copy } = await store.duplicateTripPublicPersisted(source, 'owner', [0])
    expect(copy.days[1].stops).toHaveLength(0)
    expect(copy.expenses.find(e => e.label === 'Cross-day')?.stopId).toBeUndefined()
    // The free day's own link still resolves.
    expect(copy.expenses.find(e => e.label === 'Entry')?.stopId).toBe(copy.days[0].stops[0].id)
  })
})

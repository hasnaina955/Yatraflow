// ============ Fork persistence — the invite-code vanish bug ============
// duplicateTrip copied the source trip's `inviteCode` verbatim; the trips row
// insert then died on the unique `idx_trips_invite_code` index (every trip
// that had ever been invite-shared has one), leaving a cache-only fork that
// the next reload silently discarded. These tests pin the strip + the honest
// persist result + the zombie rollback.
import { beforeEach, describe, it, expect, vi } from 'vitest'
import type { Trip } from '../src/data/types'
import { seedData } from '../src/data/seed'

const state: {
  inserts: Array<{ table: string; payload: any }>
  /** table name → error object the next write returns */
  failures: Record<string, unknown>
  savedTrips: Map<string, any>
  savedMembers: Map<string, any>
  /** error the next single-row read answers with, or null for a clean read */
  readError: unknown
  /** the account this transport is signed in as, or null (see getSession) */
  sessionUserId: string | null
  rpcCalls: Array<{ name: string; args: any }>
  bootstrap?: (id: string) => unknown | Promise<unknown>
} = {
  inserts: [], failures: {}, savedTrips: new Map(), savedMembers: new Map(),
  readError: null, sessionUserId: null, rpcCalls: [],
}

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('../src/components/ui', () => ({ toast }))

vi.mock('../src/lib/supabase', async () => {
  const { memberBootstrapClient } = await import('./helpers/memberBootstrapClient')
  function query(table: string) {
    const qb: any = { table }
    const filters = new Map<string, unknown>()
    qb.select = () => qb
    qb.eq = (key: string, value: unknown) => { filters.set(key, value); return qb }
    qb.in = () => qb
    qb.order = () => qb
    qb.limit = () => qb
    qb.setHeader = () => qb
    // Optional-column probe reads: all columns present (truthy probe).
    qb.then = (res: (v: { data: unknown; error: null }) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(res)
    // A single-row read that matches nothing resolves to null in the real
    // client (not []), which is what fetchSharedTrip branches on.
    qb.maybeSingle = () => {
      const single: any = {
        setHeader: () => single,
        then: (res: (v: { data: unknown; error: unknown }) => unknown) =>
          Promise.resolve({ data: state.readError ? null : table === 'trips'
            ? [...state.savedTrips.values()].find(row => [...filters].every(([key, value]) => row[key] === value)) ?? null
            : [...state.savedMembers.values()].find(row => [...filters].every(([key, value]) => row[key] === value)) ?? null, error: state.readError }).then(res),
      }
      return single
    }
    return qb
  }
  function write(table: string, method: string, payload: any) {
    const qb: any = {}
    const filters = new Map<string, unknown>()
    qb.eq = qb.is = (key: string, value: unknown) => { filters.set(key, value); return qb }
    qb.in = () => qb
    qb.select = () => qb
    qb.setHeader = () => qb
    qb.then = (res: (v: { data: unknown; error: unknown }) => unknown) => {
      let failure = state.failures[method === 'insert' ? table : '']
      state.inserts.push({ table, payload })
      if (method === 'update' && table === 'trips') {
        const row = state.savedTrips.get(String(filters.get('id')))
        if (!row || ![...filters].every(([key, value]) => row[key] === value)) {
          return Promise.resolve({ data: [], error: null }).then(res)
        }
        const saved = { ...row, ...payload, write_version: row.write_version + 1, updated_at: Date.now() }
        state.savedTrips.set(row.id, saved)
        return Promise.resolve({ data: [saved], error: null }).then(res)
      }
      if (!failure && method === 'insert' && table === 'trips') {
        if (state.savedTrips.has(payload.id)) failure = { code: '23505' }
        else state.savedTrips.set(payload.id, { ...payload, created_at: Date.now(), updated_at: Date.now() })
      }
      if (!failure && method === 'insert' && table === 'trip_members') {
        for (const member of Array.isArray(payload) ? payload : [payload]) {
          const key = `${member.trip_id}:${member.user_id}`
          if (state.savedMembers.has(key)) failure = { code: '23505' }
          else state.savedMembers.set(key, member)
        }
      }
      const out = failure ? { data: null, error: failure } : { data: null, error: null }
      return Promise.resolve(out).then(res)
    }
    return qb
  }
  const supabase = memberBootstrapClient({
      from: (table: string) => {
        const qb = query(table)
        qb.insert = (p: any) => write(table, 'insert', p)
        qb.update = (p: any) => write(table, 'update', p)
        qb.upsert = (p: any) => write(table, 'upsert', p)
        qb.delete = () => write(table, 'delete', null)
        return qb
      },
      auth: {
        getSession: async () => ({
          data: { session: state.sessionUserId ? { user: { id: state.sessionUserId }, access_token: 'fork-test' } : null },
        }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      channel: () => ({ on() { return this }, subscribe() { return this } }),
      removeChannel: () => {},
      // The public read is an RPC after the paywall moved to the wire, so an
      // empty payload is what "this trip did not load" looks like here.
      rpc: async () => ({ data: null, error: null }),
    })
  const origRpc = supabase.rpc.bind(supabase)
  supabase.rpc = (name: string, args: any) => {
    state.rpcCalls.push({ name, args })
    if (name === 'change_trip_access' && state.bootstrap) {
      const response = {
        setHeader: () => response,
        then: (resolve: (result: unknown) => unknown, reject: (error: unknown) => unknown) =>
          Promise.resolve(state.bootstrap?.(args.p_trip_id)).then(resolve, reject),
      }
      return response
    }
    return origRpc(name, args)
  }
  return {
    isSupabaseConfigured: () => true,
    supabase,
  }
})

vi.mock('../src/lib/writeQueue', async importOriginal =>
  (await import('./helpers/memoryWriteQueue')).memoryWriteQueue(importOriginal))

import { duplicateTripPersisted, duplicateTripPublicPersisted, getSnapshot, retryCreateTrip, tripById, tripsForUser, tripWriteVerdict, updateTrip, _flushTripWrites } from '../src/store/store'
import { pendingWrites, queueWrite } from '../src/lib/writeQueue'
import { forkPublication } from '../src/lib/forkPub'
import type { PublishedItinerary } from '../src/data/types'

const base = seedData.trips[0] as Trip
const pubRow = { id: 'pub_test', tripId: 'trip-that-does-not-exist', title: 'A test itinerary' } as PublishedItinerary

beforeEach(() => {
  state.inserts.length = 0
  state.failures = {}
  state.savedTrips.clear()
  state.savedMembers.clear()
  state.readError = null
  state.sessionUserId = null
  getSnapshot().sessionUserId = null
  state.bootstrap = undefined
  state.rpcCalls.length = 0
  toast.mockClear()
})

describe('fork persist — invite-code strip (unique-index bug)', () => {
  it('a fork never inherits the source invite code or trash tombstone', async () => {
    const source: Trip = {
      ...structuredClone(base),
      inviteCode: 'KERALAHILL-XPNX',
      deletedAt: Date.now() - 1000,
    }
    const { trip: copy, persisted } = await duplicateTripPersisted(source, 'forker-1')
    expect(persisted).toBe(true)
    // The strip happens on the domain object...
    expect(copy.inviteCode).toBeUndefined()
    expect(copy.deletedAt).toBeUndefined()
    // ...and on the row that actually went to the database.
    const tripInsert = state.inserts.find(i => i.table === 'trips' && i.payload.id === copy.id)
    expect(tripInsert).toBeDefined()
    expect(tripInsert!.payload.invite_code).toBeNull()
    expect(tripInsert!.payload.deleted_at).toBeNull()
  })

  it('the premium-respectful fork strips it too', async () => {
    const source: Trip = { ...structuredClone(base), inviteCode: 'PURULIAESC-NDJQ' }
    const { trip: copy } = await duplicateTripPublicPersisted(source, 'forker-2', [0])
    expect(copy.inviteCode).toBeUndefined()
    expect(state.inserts.find(i => i.table === 'trips')!.payload.invite_code).toBeNull()
  })
})

describe('fork persist — honest result + zombie rollback', () => {
  it('a failed trips insert (e.g. the unique invite-code clash) retracts the copy', async () => {
    state.failures.trips = {
      message: 'duplicate key value violates unique constraint "idx_trips_invite_code"',
    }
    const source: Trip = { ...structuredClone(base), inviteCode: 'SPITIVALLE-GQMT' }
    const { trip: copy, persisted } = await duplicateTripPersisted(source, 'forker-3')
    expect(persisted).toBe(false)
    expect(toast).toHaveBeenCalledWith('Could not save trip.', 'ok')
    // No zombie: the copy must not sit in the cache looking saved.
    expect(tripById(copy.id)).toBeUndefined()
  })

  it('a failed member insert counts as not persisted (invisible after reload)', async () => {
    state.failures.trip_members = { message: 'new row violates row-level security policy' }
    const { trip: copy, persisted } = await duplicateTripPersisted(structuredClone(base), 'forker-4')
    expect(persisted).toBe(false)
    expect(tripById(copy.id)).toBeUndefined()
  })

  it('control: a clean fork stays in the cache and reports persisted', async () => {
    const { trip: copy, persisted } = await duplicateTripPersisted(structuredClone(base), 'forker-5')
    expect(persisted).toBe(true)
    expect(tripById(copy.id)).toBeDefined()
    expect(state.inserts.some(i => i.table === 'trip_members')).toBe(true)
  })
})

describe('fork — the gate and its failure message are honest', () => {
  it('a signed-out viewer is sent to auth, told why, and writes nothing', async () => {
    const nav = vi.fn()
    const ok = await forkPublication(pubRow, null, nav)
    expect(ok).toBe(false)
    expect(nav).toHaveBeenCalledWith('/auth?next=%2Ftrip%2Fa-test-itinerary-pub_test')
    expect(toast).toHaveBeenCalledWith('Log in to fork this trip into your plans.')
    // The redirect is the whole interaction — no half-fork, no orphan rows.
    expect(state.inserts).toEqual([])
  })

  it('a trip that will not load is not reported as deleted', async () => {
    // The public read returns null for a missing row AND for a failed read, so
    // the message may not claim the itinerary is gone.
    const nav = vi.fn()
    const ok = await forkPublication(pubRow, 'forker-6', nav)
    expect(ok).toBe(false)
    expect(nav).not.toHaveBeenCalledWith('/trips')
    const msg = String(toast.mock.calls.at(-1)?.[0] ?? '')
    expect(msg).toContain('Couldn’t load that itinerary')
    expect(msg).not.toMatch(/no longer available|deleted|gone/i)
    expect(state.inserts).toEqual([])
  })
})

describe('fork stamp (#230) — the copy carries its own route in', () => {
  it('stamps the ref on the trip and on the row that goes to the database', async () => {
    const { trip: copy } = await duplicateTripPersisted(structuredClone(base), 'forker-7', undefined, 'explore')
    expect(copy.ref).toBe('explore')
    const tripInsert = state.inserts.find(i => i.table === 'trips' && i.payload.id === copy.id)
    expect(tripInsert).toBeDefined()
    expect(tripInsert!.payload.ref).toBe('explore')
  })

  it('never inherits the SOURCE trip’s ref — a copy of a copy starts a new chain', async () => {
    const source: Trip = { ...structuredClone(base), ref: 'buyer', creationKind: 'forked', sourcePubId: 'pub_old', campaignId: 'p_a7c1d9e4b206' }
    const { trip: copy } = await duplicateTripPublicPersisted(source, 'forker-8', [0], undefined)
    expect(copy.ref).toBeUndefined()
    expect(copy.creationKind).toBe('copied')
    expect(copy.sourcePubId).toBeUndefined()
    expect(copy.campaignId).toBeUndefined()
    expect(state.inserts.find(i => i.table === 'trips')!.payload.ref).toBeNull()
  })

  it('recovers the same persisted fork row after a membership failure', async () => {
    const origin = { publicationId: 'pub_growth_source', campaign: 'p_a7c1d9e4b206' as const, requestId: crypto.randomUUID() }
    state.failures.trip_members = { code: '42501' }
    const first = await duplicateTripPublicPersisted(base, 'retry-owner', [0], 'wa', origin)
    expect(first.persisted).toBe(false)
    const stored = state.savedTrips.get(origin.requestId)
    expect(stored.creation_kind).toBe('forked')
    expect(stored.source_pub_id).toBe(origin.publicationId)
    expect(stored.campaign_id).toBe(origin.campaign)
    state.failures = {}
    const retried = await duplicateTripPublicPersisted(base, 'retry-owner', [0], 'wa', origin)
    expect(retried.persisted).toBe(true)
    expect(state.savedTrips.size).toBe(1)
    expect(state.savedMembers.size).toBe(1)
    expect(retried.trip.id).toBe(origin.requestId)
    expect(retried.trip.days).toEqual(stored.days)
  })

  it('does not accept another publication as the pending action result', async () => {
    const requestId = crypto.randomUUID()
    const first = await duplicateTripPublicPersisted(base, 'same-owner', [0], 'wa', { requestId, publicationId: 'pub_first' })
    expect(first.persisted).toBe(true)
    const mismatch = await duplicateTripPublicPersisted(base, 'same-owner', [0], 'wa', { requestId, publicationId: 'pub_other' })
    expect(mismatch.persisted).toBe(false)
    expect(state.savedTrips.size).toBe(1)
    expect(state.savedTrips.get(requestId).source_pub_id).toBe('pub_first')
    // The failed retry shares the first fork's id, so it may not take the
    // already-saved trip out of My Trips with it.
    expect(tripById(requestId)).toBe(first.trip)
    expect(tripById(requestId)?.sourcePubId).toBe('pub_first')
  })

  it('pauses edits on a rebuilt fork when the server already holds that ID', async () => {
    const owner = 'retrying-owner'
    const origin = { requestId: crypto.randomUUID(), publicationId: 'pub_existing' }
    const id = origin.requestId
    state.sessionUserId = getSnapshot().sessionUserId = owner
    const fork = () => duplicateTripPublicPersisted(base, owner, [0], 'wa', origin)
    expect((await fork()).persisted).toBe(true)
    const saved = state.savedTrips.get(id)
    Object.assign(saved, { name: 'Renamed on another device', write_version: 5, deleted_at: null })
    const serverPlan = structuredClone(saved)

    // The retry rebuilds day IDs from the publication before it reads the existing row.
    const retry = fork()
    expect(tripById(id)?.writeVersion).toBeUndefined()
    expect(updateTrip(id, { budgetPerPersonInr: 8200 })).toBe(true)
    const verdict = tripWriteVerdict(id)
    expect((await retry).persisted).toBe(true)
    _flushTripWrites()
    expect(await verdict).toBe(false)
    expect(state.savedTrips.get(id)).toEqual(serverPlan)
    expect((await pendingWrites()).find(edit => edit.tripId === id)).toMatchObject({
      state: 'conflict', trip: { budgetPerPersonInr: 8200 },
    })
  })

  it('a failed verification read after a lost acknowledgement keeps the saved trip', async () => {
    const requestId = crypto.randomUUID()
    const owner = 'hydration-owner'
    // Hydration loaded the trip that the earlier fork saved. Its
    // acknowledgement never reached this tab, so the pending action id still
    // names this trip and the retry builds a new optimistic copy for it.
    const saved: Trip = {
      ...structuredClone(base),
      id: requestId,
      name: 'Saved fork',
      creationKind: 'forked',
      sourcePubId: 'pub_saved',
      writeVersion: 5,
      members: [{ userId: owner, role: 'owner', joinedAt: 1 }],
    }
    getSnapshot().sessionUserId = owner
    getSnapshot().trips = [...getSnapshot().trips.filter(t => t.id !== requestId), saved]
    state.sessionUserId = owner
    state.savedTrips.set(requestId, {
      id: requestId, owner_id: owner, name: saved.name, creation_kind: 'forked',
      source_pub_id: 'pub_saved', write_version: 5, deleted_at: null,
    })
    state.savedMembers.set(`${requestId}:${owner}`, { trip_id: requestId, user_id: owner, role: 'owner' })
    // An edit to the saved trip is still on the debounce when the retry starts.
    expect(updateTrip(requestId, { name: 'Edited before the retry' })).toBe(true)
    const edited = tripById(requestId)!
    // The retry's insert meets the saved row (23505), and the read that would
    // verify the owned row fails.
    state.readError = { message: 'connection reset' }
    const retry = await duplicateTripPublicPersisted(base, owner, [0], 'wa', { requestId, publicationId: 'pub_saved' })
    expect(retry.persisted).toBe(false)
    // The saved trip stays, with its revision and its members.
    expect(tripById(requestId)).toBe(edited)
    expect(tripById(requestId)?.name).toBe('Edited before the retry')
    expect(tripById(requestId)?.writeVersion).toBe(5)
    expect(tripById(requestId)?.members).toEqual([{ userId: owner, role: 'owner', joinedAt: 1 }])
    expect(getSnapshot().trips.filter(t => t.id === requestId)).toHaveLength(1)
    // The edit that was already queued still reaches the server.
    state.readError = null
    state.inserts.length = 0
    _flushTripWrites()
    await vi.waitFor(() => {
      expect(state.savedTrips.get(requestId)).toMatchObject({ name: 'Edited before the retry', write_version: 6 })
    })
  })

  it('keeps the earlier edit when a retry fails after a copy edit left the debounce', async () => {
    const requestId = crypto.randomUUID()
    const owner = 'late-failure-owner'
    const saved: Trip = {
      ...structuredClone(base), id: requestId, name: 'Saved fork', creationKind: 'forked',
      sourcePubId: 'pub_saved', writeVersion: 5,
      members: [{ userId: owner, role: 'owner', joinedAt: 1 }],
    }
    getSnapshot().sessionUserId = owner
    getSnapshot().trips = [...getSnapshot().trips.filter(t => t.id !== requestId), saved]
    state.sessionUserId = owner
    state.savedTrips.set(requestId, {
      id: requestId, owner_id: owner, name: saved.name, creation_kind: 'forked',
      source_pub_id: 'pub_saved', write_version: 5, deleted_at: null,
    })
    state.savedMembers.set(`${requestId}:${owner}`, { trip_id: requestId, user_id: owner, role: 'owner' })
    expect(updateTrip(requestId, { name: 'Edited before the retry' })).toBe(true)
    state.readError = { message: 'connection reset' }
    const retry = duplicateTripPublicPersisted(base, owner, [0], 'wa', { requestId, publicationId: 'pub_saved' })
    // An edit on the rebuilt copy leaves the debounce before the retry fails.
    expect(updateTrip(requestId, { budgetPerPersonInr: 8200 })).toBe(true)
    _flushTripWrites()
    expect((await retry).persisted).toBe(false)
    await vi.waitFor(async () => {
      expect((await pendingWrites()).find(w => w.tripId === requestId))
        .toMatchObject({ baseVersion: 5, trip: { name: 'Edited before the retry' } })
    })
    state.readError = null
    _flushTripWrites()
    await vi.waitFor(() => {
      expect(state.savedTrips.get(requestId)).toMatchObject({ name: 'Edited before the retry', write_version: 6 })
    })
  })

  /** A saved trip with one unsent rename, which a fork retry then meets. */
  function savedTripWithDraft() {
    const requestId = crypto.randomUUID()
    const owner = `draft-owner-${requestId}`
    const saved: Trip = {
      ...structuredClone(base), id: requestId, name: 'Saved fork', creationKind: 'forked',
      sourcePubId: 'pub_saved', writeVersion: 5,
      members: [{ userId: owner, role: 'owner', joinedAt: 1 }],
    }
    getSnapshot().sessionUserId = owner
    getSnapshot().trips = [...getSnapshot().trips.filter(t => t.id !== requestId), saved]
    state.sessionUserId = owner
    state.savedTrips.set(requestId, {
      id: requestId, owner_id: owner, name: saved.name, creation_kind: 'forked',
      source_pub_id: 'pub_saved', write_version: 5, deleted_at: null,
    })
    state.savedMembers.set(`${requestId}:${owner}`, { trip_id: requestId, user_id: owner, role: 'owner' })
    expect(updateTrip(requestId, { name: 'Unsent rename' })).toBe(true)
    const retry = () => duplicateTripPublicPersisted(base, owner, [0], 'wa', { requestId, publicationId: 'pub_saved' })
    return { requestId, owner, saved, retry }
  }

  it('keeps the unsent edit when a later retry succeeds', async () => {
    const { requestId, retry } = savedTripWithDraft()
    state.readError = { message: 'connection reset' }
    expect((await retry()).persisted).toBe(false)
    state.readError = null
    expect((await retry()).persisted).toBe(true)
    expect(tripById(requestId)?.name).toBe('Unsent rename')
    expect((await pendingWrites()).find(w => w.tripId === requestId))
      .toMatchObject({ baseVersion: 5, trip: { name: 'Unsent rename' } })
  })

  it('leaves a newer edit from another tab in the queue when a retry fails', async () => {
    const { requestId, owner, saved, retry } = savedTripWithDraft()
    state.readError = { message: 'connection reset' }
    const running = retry()
    expect(updateTrip(requestId, { budgetPerPersonInr: 8200 })).toBe(true)
    await queueWrite({ tripId: requestId, ownerId: owner, capturedAt: Date.now() + 10_000,
      revision: 'other-tab', baseVersion: 5, attempts: 0, trip: { ...saved, name: 'Renamed in another tab' } })
    expect((await running).persisted).toBe(false)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect((await pendingWrites()).find(w => w.tripId === requestId)?.revision).toBe('other-tab')
  })

  it('does not insert over a deleted fork when this tab already holds that trip', async () => {
    const requestId = crypto.randomUUID()
    const owner = 'deleted-elsewhere-owner'
    const saved: Trip = {
      ...structuredClone(base),
      id: requestId,
      name: 'Old cached fork',
      creationKind: 'forked',
      sourcePubId: 'pub_saved',
      writeVersion: 5,
      members: [{ userId: owner, role: 'owner', joinedAt: 1 }],
    }
    getSnapshot().sessionUserId = owner
    getSnapshot().trips = [...getSnapshot().trips.filter(t => t.id !== requestId), saved]
    state.sessionUserId = owner
    // Another device deleted the row forever; it is no longer in savedTrips.
    state.savedTrips.delete(requestId)
    const retry = await duplicateTripPublicPersisted(base, owner, [0], 'wa', { requestId, publicationId: 'pub_saved' })
    expect(retry.persisted).toBe(false)
    expect(state.inserts.filter(i => i.table === 'trips')).toEqual([])
    expect(state.savedTrips.has(requestId)).toBe(false)
    expect(tripById(requestId)?.writeVersion).toBe(5)
    expect(tripById(requestId)?.name).toBe('Old cached fork')
  })

  it('rejects a fork retry when no row is cached and the server row is in Trash', async () => {
    const requestId = crypto.randomUUID()
    const owner = 'trashed-fork-owner'
    const deletedAt = new Date().toISOString()
    getSnapshot().sessionUserId = owner
    state.sessionUserId = owner
    state.savedTrips.set(requestId, {
      id: requestId, owner_id: owner, name: 'Trashed fork', creation_kind: 'forked',
      source_pub_id: 'pub_trashed', write_version: 3, deleted_at: deletedAt,
    })
    expect(tripById(requestId)).toBeUndefined()
    const retry = await duplicateTripPublicPersisted(base, owner, [0], 'wa', { requestId, publicationId: 'pub_trashed' })
    expect(retry.persisted).toBe(false)
    expect(tripById(requestId)).toBeUndefined()
    expect(state.rpcCalls.filter(c => c.name === 'change_trip_access')).toEqual([])
    expect(toast).toHaveBeenCalledWith('That trip is in Trash. Restore it first.', 'ok')
    expect(state.savedTrips.get(requestId)?.deleted_at).toBe(deletedAt)
  })

  it('rejects a create retry when no row is cached and the server row is in Trash', async () => {
    const requestId = crypto.randomUUID()
    const owner = 'trashed-create-owner'
    const deletedAt = new Date().toISOString()
    const pendingTrip: Trip = {
      ...structuredClone(base),
      id: requestId,
      name: 'Trashed create',
      creationKind: 'created',
      writeVersion: undefined,
      members: [{ userId: owner, role: 'owner', joinedAt: 1 }],
    }
    getSnapshot().sessionUserId = owner
    state.sessionUserId = owner
    state.savedTrips.set(requestId, {
      id: requestId, owner_id: owner, name: pendingTrip.name, creation_kind: 'created',
      write_version: 2, deleted_at: deletedAt,
    })
    expect(tripById(requestId)).toBeUndefined()
    const persisted = await retryCreateTrip(pendingTrip, owner)
    expect(persisted).toBe(false)
    expect(tripById(requestId)).toBeUndefined()
    expect(state.rpcCalls.filter(c => c.name === 'change_trip_access')).toEqual([])
    expect(toast).toHaveBeenCalledWith('That trip is in Trash. Restore it first.', 'ok')
    expect(state.savedTrips.get(requestId)?.deleted_at).toBe(deletedAt)
  })

  it('keeps the held plan in Saved edits when a retry finds its server row in Trash', async () => {
    const requestId = crypto.randomUUID()
    const owner = 'held-trashed-owner'
    const deletedAt = new Date().toISOString()
    const saved: Trip = {
      ...structuredClone(base),
      id: requestId,
      name: 'Held fork',
      creationKind: 'forked',
      sourcePubId: 'pub_saved',
      writeVersion: 5,
      members: [{ userId: owner, role: 'owner', joinedAt: 1 }],
    }
    getSnapshot().sessionUserId = owner
    getSnapshot().trips = [...getSnapshot().trips.filter(t => t.id !== requestId), saved]
    state.sessionUserId = owner
    state.savedTrips.set(requestId, {
      id: requestId, owner_id: owner, name: 'Server trashed fork', creation_kind: 'forked',
      source_pub_id: 'pub_saved', write_version: 6, deleted_at: deletedAt,
    })
    expect(updateTrip(requestId, { name: 'Local unsent edit' })).toBe(true)
    const retry = await duplicateTripPublicPersisted(base, owner, [0], 'wa', { requestId, publicationId: 'pub_saved' })
    expect(retry.persisted).toBe(false)
    expect(state.inserts.filter(i => i.table === 'trips')).toEqual([])
    expect(state.rpcCalls.filter(c => c.name === 'change_trip_access')).toEqual([])
    expect(tripById(requestId)).toBeUndefined()
    await vi.waitFor(async () => {
      expect((await pendingWrites()).find(w => w.tripId === requestId)).toMatchObject({
        reason: 'trip-unavailable', baseVersion: 5,
        trip: { name: 'Local unsent edit', writeVersion: 5 },
      })
    })
    expect(toast).toHaveBeenCalledWith('That trip is in Trash. Restore it first.', 'ok')
    expect(state.savedTrips.get(requestId)).toMatchObject({ name: 'Server trashed fork', write_version: 6, deleted_at: deletedAt })
  })
})

describe('fork recovery uses the saved trip', () => {
  function fixture() {
    const requestId = crypto.randomUUID()
    const owner = 'fork-recovery-owner'
    const origin = { requestId, publicationId: 'pub_saved', retryOnly: true }
    getSnapshot().sessionUserId = state.sessionUserId = owner
    const row = {
      id: requestId, owner_id: owner, creation_kind: 'forked', source_pub_id: origin.publicationId,
      name: 'Saved server plan', write_version: 5, deleted_at: null as string | null,
    }
    state.savedTrips.set(requestId, row)
    const openFork = () => duplicateTripPublicPersisted(base, owner, [0], 'wa', origin)
    const crew = { data: { status: 'applied', state: {
      version: 2, inviteCode: null, removed: [],
      members: [{ userId: owner, role: 'owner', joinedAt: 1, revision: 1 }],
    } }, error: null }
    return { requestId, owner, row, openFork, crew }
  }

  it('applies the crew receipt to the held plan after a lost reply', async () => {
    const { requestId, owner, openFork, crew } = fixture()
    getSnapshot().trips = [...getSnapshot().trips, {
      ...structuredClone(base), id: requestId, creationKind: 'forked',
      name: 'Held plan', writeVersion: 4, members: [],
    }]
    state.bootstrap = () => crew
    expect((await openFork()).persisted).toBe(true)
    expect(tripsForUser(owner).find(t => t.id === requestId)).toMatchObject({
      name: 'Held plan', writeVersion: 4, accessVersion: 2,
    })
  })

  it('keeps the request pending when crew setup returns no owner', async () => {
    const { openFork, crew } = fixture()
    state.bootstrap = () => ({ ...crew, data: {
      ...crew.data, state: { ...crew.data.state, members: [] },
    } })
    expect((await openFork()).persisted).toBe(false)
    expect(toast).toHaveBeenCalledExactlyOnceWith('Could not save the trip crew. Try again.', 'ok')
  })

  it('removes a verified fork from My Trips if it moved to Trash before crew setup', async () => {
    const { requestId, owner, row, openFork } = fixture()
    state.bootstrap = () => {
      expect(updateTrip(requestId, { name: 'Unsent edit during crew setup' })).toBe(true)
      row.deleted_at = new Date().toISOString()
      return { data: null, error: { code: '42501' } }
    }
    expect((await openFork()).persisted).toBe(false)
    expect(tripsForUser(owner).some(t => t.id === requestId)).toBe(false)
    await vi.waitFor(async () => {
      expect((await pendingWrites()).find(w => w.tripId === requestId)).toMatchObject({
        reason: 'trip-unavailable', trip: { name: 'Unsent edit during crew setup' },
      })
    })
    expect(toast).toHaveBeenCalledExactlyOnceWith('That trip is in Trash. Restore it first.', 'ok')
  })

  it('never inserts a pending fork ID that no longer exists after reload', async () => {
    const { requestId, openFork } = fixture()
    state.savedTrips.delete(requestId)
    expect((await openFork()).persisted).toBe(false)
    expect(state.inserts).toEqual([])
    expect(tripById(requestId)).toBeUndefined()
  })

  it('shares one check and never shows the rebuilt template during two retries', async () => {
    const { requestId, openFork, crew } = fixture()
    let finish!: (result: unknown) => void
    const reply = new Promise(resolve => { finish = resolve })
    state.bootstrap = () => reply
    const first = openFork()
    const second = openFork()
    const before = tripById(requestId)
    await vi.waitFor(() => expect(state.rpcCalls.some(c => c.name === 'change_trip_access')).toBe(true))
    finish(crew)
    const results = await Promise.all([first, second])
    expect(before).toBeUndefined()
    expect(results.map(r => r.persisted)).toEqual([true, true])
    expect(state.rpcCalls.filter(c => c.name === 'change_trip_access')).toHaveLength(1)
    expect(tripById(requestId)?.name).toBe('Saved server plan')
  })

  it('does not apply a crew reply after the account changes', async () => {
    const { requestId, openFork, crew } = fixture()
    let finish!: (result: unknown) => void
    state.bootstrap = () => new Promise(resolve => { finish = resolve })
    const fork = openFork()
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    getSnapshot().sessionUserId = state.sessionUserId = 'another-owner'
    const replacement = { ...structuredClone(base), id: requestId, members: [], name: 'New account plan' }
    getSnapshot().trips = [...getSnapshot().trips.filter(t => t.id !== requestId), replacement]
    finish(crew)
    expect((await fork).persisted).toBe(false)
    expect(tripById(requestId)).toBe(replacement)
    expect(toast).not.toHaveBeenCalled()
  })
})

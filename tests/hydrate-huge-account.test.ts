import { beforeEach, describe, expect, it, vi } from 'vitest'
import { profileSession } from './helpers/profileSession'

// A warm boot (snapshot first, then network refresh) must keep one cached trip
// lookup for the whole account. Per-row scans are quadratic on huge accounts.
const { state } = vi.hoisted(() => ({
  state: {
    session: null as null | { user: { id: string; app_metadata: Record<string, unknown> } },
    tables: {} as Record<string, unknown[]>,
    snapshot: null as null | Record<string, unknown>,
    authHandler: null as null | ((event: string, session: unknown) => void),
    pending: 0,
  },
}))

vi.mock('../src/lib/offlineCache', () => ({
  loadSnapshot: async () => state.snapshot,
  saveSnapshot: async () => true,
  clearSnapshot: async () => undefined,
}))
vi.mock('../src/lib/tripDna', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/tripDna')>()),
  attachDnaAccount: async () => undefined,
}))
vi.mock('../src/lib/writeQueue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/writeQueue')>()),
  pendingWrites: async () => {
    if (new Error().stack?.includes('replayQueuedWrites')) state.pending += 1
    return []
  },
}))
vi.mock('../src/lib/supabase', () => {
  const makeBuilder = (table: string) => {
    let isWrite = false
    const builder: Record<string, unknown> = {}
    const chain = () => builder
    Object.assign(builder, {
      select: chain, eq: chain, is: chain, in: chain, limit: chain, order: chain,
      setHeader: chain,
      maybeSingle: () => { builder.singleUsed = true; return builder },
      single: () => { builder.singleUsed = true; return builder },
      insert: () => { isWrite = true; return builder },
      update: () => { isWrite = true; return builder },
      upsert: () => { isWrite = true; return builder },
      delete: () => { isWrite = true; return builder },
      then: (res: (v: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve().then(() => {
          const rows = state.tables[table] ?? []
          const data = builder.singleUsed === true ? (rows[0] ?? null) : rows
          return { data, error: null, count: isWrite ? 1 : rows.length }
        }).then(res, reject),
    })
    return builder
  }
  const channel: Record<string, unknown> = { on: () => channel, subscribe: () => ({}) }
  return {
    isSupabaseConfigured: true,
    supabase: {
      from: (table: string) => makeBuilder(table),
      channel: () => channel,
      removeChannel: async () => undefined,
      auth: {
        getSession: async () => ({ data: { session: state.session ? profileSession(state.session) : null } }),
        onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
          state.authHandler = (event, session) => cb(event, session && typeof session === 'object' && 'user' in session ? profileSession(session as { user: { id: string } }) : session)
          return { data: { subscription: {} } }
        },
        signOut: async () => ({ error: null }),
      },
      rpc: () => {
        const result = Promise.resolve({ data: [], error: null })
        return { setHeader() { return this }, then: result.then.bind(result) }
      },
    },
  }
})

const N = 1500

function row(id: string, inviteCode: string, accessVersion: number) {
  return {
    id, owner_id: 'userA', name: `Trip ${id}`, start_location: 'Kochi',
    start_location_coords: null, destinations: ['Kochi'], destination_coords: null,
    start_date: '2026-10-01', end_date: '2026-10-03', travellers: 2, transport_mode: 'car',
    budget_per_person_inr: 5000, travel_style: 'balanced', fixed_commitments: [],
    days: [], expenses: [], cover_emoji: '🧭', visibility: 'private', invite_code: inviteCode,
    access_version: accessVersion, created_at: 1, updated_at: 1,
  }
}

function cachedTrips() {
  return Array.from({ length: N }, (_, i) => ({
    id: `t${i}`, name: `Cached ${i}`, startLocation: 'Kochi', destinations: ['Kochi'],
    startDate: '2026-10-01', endDate: '2026-10-03', travellers: 2, transportMode: 'car',
    budgetPerPersonInr: 5000, travelStyle: 'balanced', fixedCommitments: [], days: [], expenses: [],
    inviteCode: 'CACHED-CODE', accessVersion: 5, members: [{ userId: 'userA', role: 'owner', joinedAt: 1 }],
    createdAt: 1, updatedAt: 1,
  }))
}

beforeEach(() => {
  state.session = null
  state.tables = {}
  state.snapshot = null
  state.authHandler = null
  state.pending = 0
})

describe('warm hydrate over a huge cached account', () => {
  it('keeps every cached invite code when server rows carry an older access version', async () => {
    const cached = cachedTrips()
    state.session = { user: { id: 'userA', app_metadata: {} } }
    state.tables = {
      trips: Array.from({ length: N }, (_, i) => row(`t${i}`, 'OLD-CODE', 4)),
      trip_members: Array.from({ length: N }, (_, i) => ({ trip_id: `t${i}`, user_id: 'userA', role: 'owner', joined_at: 1 })),
      profiles: [{ id: 'userA', email: 'a@example.test', created_at: 1, name: 'A', languages: ['en'], travel_styles: ['balanced'], is_creator: false }],
      published_itineraries: [],
    }
    state.snapshot = {
      version: 1, savedAt: 1,
      trips: cached, trashedTrips: [], users: [], published: [],
      suggestions: [], decisions: [], activity: [],
    }
    vi.resetModules()
    const store = await import('../src/store/store')
    store.init()
    for (let i = 0; i < 200 && !store.getSnapshot().ready; i++) await new Promise(r => setTimeout(r, 0))
    expect(store.getSnapshot().trips.length).toBe(N)
    await store.resumeSync()
    const trips = store.getSnapshot().trips
    expect(trips.length).toBe(N)
    expect(trips.every(trip => trip.inviteCode === 'CACHED-CODE' && trip.accessVersion === 5)).toBe(true)
  })
})

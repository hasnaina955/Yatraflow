import { beforeEach, describe, expect, it, vi } from 'vitest'
import { profileSession } from './helpers/profileSession'

// The server caps each page at two rows, so every list below needs more than one
// page. The key pass must name only columns that the table has. trip_members has
// no id column, so a key pass that asks for it fails the whole membership read.
const { state, PAGE_CAP } = vi.hoisted(() => ({
  PAGE_CAP: 2,
  state: {
    session: null as null | { user: { id: string; app_metadata: Record<string, unknown> } },
    tables: {} as Record<string, unknown[]>,
    snapshot: null as null | Record<string, unknown>,
    authHandler: null as null | ((event: string, session: unknown) => void),
    reads: [] as { table: string; columns: string; first: number }[],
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
    return []
  },
}))
vi.mock('../src/lib/supabase', () => {
  const makeBuilder = (table: string) => {
    let columns = '*'
    let isWrite = false
    let first = 0
    let last = Number.MAX_SAFE_INTEGER
    const builder: Record<string, unknown> = {}
    const chain = () => builder
    const write = () => { isWrite = true; return builder }
    Object.assign(builder, {
      select: (names?: string) => { columns = names ?? '*'; return builder },
      range: (from: number, to: number) => { first = from; last = to; return builder },
      eq: chain, is: chain, in: chain, limit: chain, order: chain, setHeader: chain,
      maybeSingle: () => { builder.singleUsed = true; return builder },
      single: () => { builder.singleUsed = true; return builder },
      insert: write, update: write, upsert: write, delete: write,
      then: (res: (v: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve().then(() => {
          const rows = (state.tables[table] ?? []) as Record<string, unknown>[]
          if (isWrite) return { data: rows, error: null, count: 1 }
          state.reads.push({ table, columns, first })
          if (builder.singleUsed === true) return { data: rows[0] ?? null, error: null, count: rows.length }
          const names = columns === '*' ? null : columns.split(',').map(name => name.trim())
          if (table === 'trip_members' && names?.includes('id')) {
            return { data: null, count: null, error: { code: '42703', message: 'column trip_members.id does not exist' } }
          }
          const page = rows.slice(first, Math.min(first + PAGE_CAP, last + 1))
          const data = names ? page.map(row => Object.fromEntries(names.map(name => [name, row[name]]))) : page
          return { data, error: null, count: rows.length }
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

const N = 5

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

beforeEach(() => {
  state.session = null
  state.tables = {}
  state.snapshot = null
  state.authHandler = null
  state.reads = []
})

describe('a hydrate that needs more than one page', () => {
  it('reads trips and members in full, and confirms each list with its own key columns', async () => {
    state.session = { user: { id: 'userA', app_metadata: {} } }
    state.tables = {
      trips: Array.from({ length: N }, (_, i) => row(`t${i}`, 'CODE', 1)),
      trip_members: Array.from({ length: N }, (_, i) => ({ trip_id: `t${i}`, user_id: 'userA', role: 'owner', joined_at: 1 })),
      profiles: [{ id: 'userA', email: 'a@example.test', created_at: 1, name: 'A', languages: ['en'], travel_styles: ['balanced'], is_creator: false }],
      published_itineraries: [],
    }
    vi.resetModules()
    const store = await import('../src/store/store')
    store.init()
    for (let i = 0; i < 200 && !store.getSnapshot().ready; i++) await new Promise(r => setTimeout(r, 0))
    const trips = store.getSnapshot().trips
    expect(trips.map(trip => trip.id)).toEqual(['t0', 't1', 't2', 't3', 't4'])
    expect(trips.every(trip => trip.members?.length === 1 && trip.members[0].role === 'owner')).toBe(true)
    const columnsOf = (table: string) => new Set(state.reads.filter(read => read.table === table).map(read => read.columns))
    expect(columnsOf('trips')).toEqual(new Set(['*', 'id']))
    expect(columnsOf('trip_members')).toEqual(new Set(['*', 'trip_id,user_id']))
  })
})

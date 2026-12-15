// Regression tests for the four blockers and two follow-up fixes of PR #1262.
// Each test runs the real store against synthetic accounts and query results.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const makeToken = (sub: string, sessionId: string): string => {
  const payload = Buffer.from(JSON.stringify({ sub, session_id: sessionId })).toString('base64url')
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`
}

const signedSession = (id: string, sessionId: string, admin = false) => ({
  user: { id, app_metadata: admin ? { role: 'masteradmin' } : {} },
  access_token: makeToken(id, sessionId),
})

type Filter = [string, unknown]
type PageHook = (first: number, order: string[], filters: Filter[], bearer: string | null) => unknown

const { state, toast, clearSnapshot } = vi.hoisted(() => ({
  state: {
    sessionUser: 'u-1' as string | null,
    sessionId: '11111111-1111-4111-8111-111111111111',
    sessionAdmin: false,
    authHandler: null as null | ((event: string, session: unknown) => void),
    subscribeHandler: null as null | ((status: string) => void),
    signOutGate: null as null | Promise<void>,
    signOuts: [] as string[],
    tableReads: [] as string[],
    requests: [] as Array<{ table: string; bearer: string | null }>,
    pinnedHeaders: [] as Array<[string, string]>,
    pages: new Map<string, PageHook>(),
    rows: {} as Record<string, unknown[]>,
    errors: {} as Record<string, unknown>,
    cardsFor: null as null | ((table: string, bearer: string | null) => unknown[] | undefined),
    disabled: false as boolean | null,
    snapshot: null as null | Record<string, unknown>,
  },
  toast: vi.fn(),
  clearSnapshot: vi.fn(async () => undefined),
}))

vi.mock('../src/components/ui', () => ({ toast }))

vi.mock('../src/lib/offlineCache', () => ({
  loadSnapshot: async () => state.snapshot,
  saveSnapshot: async () => undefined,
  clearSnapshot,
}))

vi.mock('../src/lib/supabase', () => {
  const tokenFor = (userId: string) => makeToken(userId, state.sessionId)
  const applyFilters = (table: string, filters: Filter[], bearer: string | null, args: Record<string, unknown> | undefined) => {
    const override = state.cardsFor?.(table, bearer)
    if (override !== undefined) return override
    let rows = [...(state.rows[table] ?? [])]
    if (table === 'get_public_profile_cards' && Array.isArray(args?.p_ids)) {
      const ids = args.p_ids as string[]
      rows = rows.filter(row => ids.includes(String((row as Record<string, unknown>).id)))
    }
    for (const [key, value] of filters) {
      if (key.startsWith('in:')) {
        const column = key.slice(3)
        rows = rows.filter(row => Array.isArray(value) && value.includes(String((row as Record<string, unknown>)[column])))
      } else {
        rows = rows.filter(row => (row as Record<string, unknown>)[key] === value)
      }
    }
    return rows
  }
  const builder = (table: string, args?: Record<string, unknown>) => {
    const filters: Filter[] = []
    const orders: string[] = []
    let bearer: string | null = null
    let single = false
    let write = false
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (key: string, value: unknown) => { filters.push([key, value]); return b },
      in: (key: string, values: unknown) => { filters.push([`in:${key}`, values]); return b },
      is: () => b,
      order: (key: string) => { orders.push(key); return b },
      limit: () => b,
      maybeSingle: () => { single = true; return b },
      single: () => { single = true; return b },
      setHeader: (name: string, value: string) => {
        if (String(name).toLowerCase() === 'authorization') {
          bearer = String(value).replace(/^Bearer\s+/, '')
          state.pinnedHeaders.push([String(name), String(value)])
        }
        return b
      },
      insert: () => { write = true; return b },
      update: () => { write = true; return b },
      upsert: () => { write = true; return b },
      delete: () => { write = true; return b },
      range: (first: number, last: number) => {
        state.tableReads.push(table)
        state.requests.push({ table, bearer })
        const hook = state.pages.get(table)
        if (hook) return Promise.resolve(hook(first, orders, filters, bearer))
        const error = state.errors[table] ?? null
        const rows = error ? [] : applyFilters(table, filters, bearer, args)
        return Promise.resolve({
          data: error ? null : rows.slice(first, last + 1),
          count: error ? null : rows.length,
          error,
        })
      },
      then: (res: (value: unknown) => unknown, rej?: (reason: unknown) => unknown) => {
        state.tableReads.push(table)
        state.requests.push({ table, bearer })
        if (write) return Promise.resolve({ data: [], count: 0, error: null }).then(res, rej)
        const error = state.errors[table] ?? null
        const rows = error ? [] : applyFilters(table, filters, bearer, args)
        const value = table === 'is_disabled' ? state.disabled : (single ? rows[0] ?? null : rows)
        return Promise.resolve({ data: error ? null : value, count: error ? null : rows.length, error }).then(res, rej)
      },
    }
    return b
  }
  const channel = () => {
    const c: Record<string, unknown> = {
      on: () => c,
      subscribe: (cb: (status: string) => void) => { state.subscribeHandler = cb; return c },
    }
    return c
  }
  return {
    isSupabaseConfigured: true,
    supabase: {
      from: (table: string) => builder(table),
      rpc: (fn: string, args?: Record<string, unknown>) => builder(fn, args),
      channel,
      removeChannel: () => Promise.resolve(),
      auth: {
        getSession: () => Promise.resolve({
          data: {
            session: state.sessionUser
              ? {
                  user: { id: state.sessionUser, app_metadata: state.sessionAdmin ? { role: 'masteradmin' } : {} },
                  access_token: tokenFor(state.sessionUser),
                }
              : null,
          },
          error: null,
        }),
        signOut: () => {
          state.signOuts.push(String(state.sessionUser))
          const gate = state.signOutGate
          if (gate) { state.signOutGate = null; return gate.then(() => ({ error: null })) }
          return Promise.resolve({ error: null })
        },
        onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
          state.authHandler = cb
          return { data: { subscription: {} } }
        },
      },
    },
  }
})

const OWNER_PRIVATE = {
  id: 'u-1', email: 'a@example.invalid', name: 'Asha', avatar_url: 'https://cdn/a.png', home_city: 'Kochi',
  languages: ['en'], travel_styles: ['balanced'], is_creator: true, creator_bio: 'Kerala',
  social_links: { youtube: 'https://y/@a' }, is_disabled: false, created_at: 111,
}
const OWNER_CARD = {
  id: 'u-1', name: 'Asha', avatar_url: 'https://cdn/a.png', is_creator: true, creator_bio: 'Kerala',
  social_links: { youtube: 'https://y/@a' }, creator_available: true,
}
const CREW_CARD = {
  id: 'crew-A', name: 'Crew A', avatar_url: null, is_creator: false, creator_bio: null,
  social_links: null, creator_available: true,
}
const WITHDRAWN_PUB = {
  id: 'withdrawn-A', trip_id: 'trip-a', creator_id: 'u-1', title: 'Withdrawn', slug: 'withdrawn',
  tagline: 'Old guide', cover_image_url: null, route_summary: null, duration_days: 1,
  estimated_budget_per_person_inr: 0, travel_style: 'balanced', best_season: null,
  free_day_indexes: [], premium_price_inr: 0, published_at: 1, refreshed_at: 1,
  unpublished_at: 2, views: 0, copies: 0, planned_km: 0, best_months: null,
  reviewed_at: null, reviewed_scope: null, state_codes: [],
}
const TRIP_ROW = {
  id: 'trip-1', owner_id: 'u-1', name: 'Trip trip-1', start_location: 'Kochi',
  start_location_coords: null, destinations: ['Kochi'], destination_coords: null,
  start_date: '2026-10-01', end_date: '2026-10-03', travellers: 2, transport_mode: 'car',
  budget_per_person_inr: 5000, travel_style: 'balanced', fixed_commitments: [],
  days: [], expenses: [], cover_emoji: 'x', visibility: 'private',
  invite_code: null, created_at: 1, updated_at: 1, write_version: 1, flights: [], tank_l: null,
  rent_per_day_inr: null, local_train: null, ref: null, fuel_economy_km_per_l: null,
  fuel_price_per_l: null, round_trip: null, cover_image_url: null, stay_style: null,
  driver_count: null, has_vulnerable: null, drive_after_dinner_min: null,
  vehicle_profile: null, deleted_at: null,
}
const MEMBER_ROW = { trip_id: 'trip-1', user_id: 'u-1', role: 'owner', joined_at: 1 }
const decisionRow = (id: string, status: 'open' | 'resolved' = 'resolved', tripId = 'trip-1') => ({
  id, trip_id: tripId, question: `Question ${id}`, status, options: [],
  raised_by: 'u-1', votes_by_user_id: {}, comments: [], created_at: 1,
})

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

async function freshStore() {
  vi.resetModules()
  return await import('../src/store/store')
}

function signIn(store: Awaited<ReturnType<typeof freshStore>>, userId: string, admin = false): void {
  state.sessionUser = userId
  state.sessionAdmin = admin
  store._setAdminForTest(admin)
}

beforeEach(() => {
  state.sessionUser = 'u-1'
  state.sessionId = '11111111-1111-4111-8111-111111111111'
  state.sessionAdmin = false
  state.authHandler = null
  state.subscribeHandler = null
  state.signOutGate = null
  state.signOuts = []
  state.tableReads = []
  state.requests = []
  state.pinnedHeaders = []
  state.pages = new Map<string, PageHook>()
  state.rows = {}
  state.errors = {}
  state.cardsFor = null
  state.disabled = false
  state.snapshot = null
  toast.mockClear()
  clearSnapshot.mockClear()
})

describe('PR #1262 gate regressions', () => {
  it('a guest retry and browse during pending logout send no old credentials and install no old rows', async () => {
    const store = await freshStore()
    signIn(store, 'u-1')
    const tokenA = makeToken('u-1', state.sessionId)
    state.rows.profiles = [OWNER_PRIVATE]
    state.cardsFor = (table, bearer) => {
      if (bearer !== tokenA) return []
      if (table === 'get_public_profile_cards') return [OWNER_CARD, CREW_CARD]
      if (table === 'published_itineraries') return [WITHDRAWN_PUB]
      return undefined
    }
    store.init('all')
    await flush()
    await flush()
    expect(store.getSnapshot().sessionUserId).toBe('u-1')

    let release!: () => void
    state.signOutGate = new Promise<void>(resolve => { release = resolve })
    state.requests = []
    state.pinnedHeaders = []
    const exiting = store.logout()
    await flush()
    expect(store.getSnapshot().sessionUserId).toBeNull()

    await store.rereadPublicSlices()
    await flush()
    store.init('browse')
    await flush()
    await flush()

    const bearerRequests = state.requests.filter(request => request.bearer !== null)
    expect(bearerRequests).toEqual([])
    expect(state.pinnedHeaders).toEqual([])
    const snapshot = store.getSnapshot()
    expect(snapshot.users.some(user => user.id === 'crew-A')).toBe(false)
    expect(snapshot.users.some(user => user.id === 'u-1')).toBe(false)
    expect(snapshot.published.some(pub => pub.id === 'withdrawn-A')).toBe(false)

    release()
    await exiting
  })

  it('rejects a paged list that shifted between pages with equal totals', async () => {
    const store = await freshStore()
    signIn(store, 'u-1')
    const a = decisionRow('a', 'resolved')
    const b = decisionRow('b', 'open')
    const c = decisionRow('c', 'resolved')
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.get_public_profile_cards = [OWNER_CARD]
    state.rows.trips = [TRIP_ROW]
    state.rows.trip_members = [MEMBER_ROW]
    state.rows.decisions = [a, b]
    store.init('all')
    await flush()
    await flush()
    expect(store.getSnapshot().decisions.map(decision => decision.id)).toEqual(['a', 'b'])

    let reads = 0
    let server = [a, b]
    state.pages.set('decisions', (first: number) => {
      if (reads === 0) {
        reads += 1
        return { data: [a], count: 2, error: null }
      }
      if (reads === 1) {
        reads += 1
        server = [b, c]
        return { data: [c], count: 2, error: null }
      }
      reads += 1
      return { data: server.slice(first, first + 1), count: 2, error: null }
    })

    const result = await store.reloadJoinedTrip('trip-1')
    expect(result).toBe('joined')
    const decisions = store.getSnapshot().decisions
    expect(decisions.map(decision => decision.id)).toEqual(['a', 'b'])
    expect(decisions.find(decision => decision.id === 'b')?.status).toBe('open')
    expect(store.getSnapshot().joinedGroupReads?.['trip-1']?.decisions).toBe('failed')
  })

  it('applies one confirmed removal while another trip check fails', async () => {
    const store = await freshStore()
    signIn(store, 'u-1')
    const tripX = { ...TRIP_ROW, id: 'x', name: 'Trip x' }
    const tripY = { ...TRIP_ROW, id: 'y', name: 'Trip y' }
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.get_public_profile_cards = [OWNER_CARD]
    state.rows.trips = [tripX, tripY]
    state.rows.trip_members = [
      { trip_id: 'x', user_id: 'u-1', role: 'editor', joined_at: 1 },
      { trip_id: 'y', user_id: 'u-1', role: 'editor', joined_at: 1 },
    ]
    state.rows.notifications = [
      { id: 'nx', user_id: 'u-1', trip_id: 'x', text: 'x', read: false, at: 1 },
      { id: 'ny', user_id: 'u-1', trip_id: 'y', text: 'y', read: false, at: 2 },
    ]
    store.init('all')
    await flush()
    await flush()
    expect(store.getSnapshot().trips.map(trip => trip.id).sort()).toEqual(['x', 'y'])
    expect(store.getSnapshot().notifications.map(note => note.id).sort()).toEqual(['nx', 'ny'])
    state.subscribeHandler!('SUBSCRIBED')

    state.pages.set('trip_members', (_first: number, _order: string[], filters: Filter[]) => {
      const tripEq = filters.find(([key]) => key === 'trip_id')?.[1]
      if (tripEq === 'x') return { data: [], count: 0, error: null }
      if (tripEq === 'y') return { data: [], count: 1, error: null }
      return { data: [], count: 0, error: null }
    })
    state.subscribeHandler!('SUBSCRIBED')
    for (let i = 0; i < 8; i += 1) await flush()

    expect(store.tripById('x')).toBeUndefined()
    expect(store.tripById('y')).toBeDefined()
    expect(store.getSnapshot().notifications.map(note => note.id)).toEqual(['ny'])
    expect(clearSnapshot).toHaveBeenCalledWith('u-1')
    expect(store.getSnapshot().sliceReads.members).toBe('failed')
  })

  it('applies a confirmed hydration removal while another trip check fails', async () => {
    const store = await freshStore()
    signIn(store, 'u-1')
    const tripX = { ...TRIP_ROW, id: 'x', name: 'Trip x' }
    const tripY = { ...TRIP_ROW, id: 'y', name: 'Trip y' }
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.get_public_profile_cards = [OWNER_CARD]
    state.rows.trips = [tripX, tripY]
    state.rows.trip_members = [
      { trip_id: 'x', user_id: 'u-1', role: 'editor', joined_at: 1 },
      { trip_id: 'y', user_id: 'u-1', role: 'editor', joined_at: 1 },
    ]
    store.init('all')
    await flush()
    await flush()
    expect(store.getSnapshot().trips.map(trip => trip.id).sort()).toEqual(['x', 'y'])

    state.rows.trip_members = [{ trip_id: 'y', user_id: 'u-1', role: 'viewer', joined_at: 2 }]
    state.rows.trips = [tripY]
    state.pages.set('trip_members', (first: number, _order: string[], filters: Filter[]) => {
      const tripEq = filters.find(([key]) => key === 'trip_id')?.[1]
      if (tripEq === 'x') return { data: [], count: 0, error: null }
      if (tripEq === 'y') return { data: [], count: 1, error: null }
      let rows = state.rows.trip_members
      for (const [key, value] of filters) {
        if (key.startsWith('in:')) {
          const column = key.slice(3)
          rows = rows.filter(row => Array.isArray(value) && value.includes(String((row as Record<string, unknown>)[column])))
        } else {
          rows = rows.filter(row => (row as Record<string, unknown>)[key] === value)
        }
      }
      return { data: rows.slice(first, first + 1000), count: rows.length, error: null }
    })
    await store.rereadTrips()
    expect(store.tripById('x')).toBeUndefined()
    expect(store.tripById('y')).toBeDefined()
    expect(clearSnapshot).toHaveBeenCalledWith('u-1')
    expect(store.getSnapshot().sliceReads.members).toBe('failed')
  })

  it('purges a removed trip from retained rows when a dependent list fails', async () => {
    const store = await freshStore()
    signIn(store, 'u-1')
    const tripX = { ...TRIP_ROW, id: 'x', name: 'Trip x' }
    const tripY = { ...TRIP_ROW, id: 'y', name: 'Trip y' }
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.get_public_profile_cards = [OWNER_CARD]
    state.rows.trips = [tripX, tripY]
    state.rows.trip_members = [
      { trip_id: 'x', user_id: 'u-1', role: 'editor', joined_at: 1 },
      { trip_id: 'y', user_id: 'u-1', role: 'editor', joined_at: 1 },
    ]
    state.rows.decisions = [decisionRow('dx', 'open', 'x'), decisionRow('dy', 'open', 'y')]
    state.rows.notifications = [
      { id: 'nx', user_id: 'u-1', trip_id: 'x', text: 'x', read: false, at: 1 },
      { id: 'ny', user_id: 'u-1', trip_id: 'y', text: 'y', read: false, at: 2 },
    ]
    state.rows.crew_preferences = [
      { trip_id: 'x', user_id: 'u-1', interests: ['food'], updated_at: 1 },
      { trip_id: 'y', user_id: 'u-1', interests: ['food'], updated_at: 2 },
    ]
    store.init('all')
    await flush()
    await flush()
    await store.loadCrewPreferences('x')
    await store.loadCrewPreferences('y')
    expect(store.getSnapshot().notifications.map(note => note.id).sort()).toEqual(['nx', 'ny'])
    expect(store.getSnapshot().crewPreferences.map(row => row.tripId).sort()).toEqual(['x', 'y'])

    state.rows.trip_members = [{ trip_id: 'y', user_id: 'u-1', role: 'editor', joined_at: 1 }]
    state.rows.trips = [tripY]
    state.rows.decisions = [decisionRow('dy', 'open', 'y')]
    state.pages.set('notifications', () => ({ data: [], count: 1, error: null }))
    await store.rereadTrips()

    expect(store.getSnapshot().trips.map(trip => trip.id)).toEqual(['y'])
    expect(store.getSnapshot().notifications.map(note => note.id)).toEqual(['ny'])
    expect(store.getSnapshot().decisions.map(decision => decision.id)).toEqual(['dy'])
    expect(store.getSnapshot().crewPreferences.map(row => row.tripId)).toEqual(['y'])
    expect(store.getSnapshot().crewPreferenceReads.x).toBeUndefined()
    expect(store.getSnapshot().sliceReads.notifications).toBe('failed')
    expect(clearSnapshot).toHaveBeenCalledWith('u-1')
  })

  it('keeps the newer result when two retries finish in reverse order', async () => {
    const store = await freshStore()
    signIn(store, 'u-1')
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.get_public_profile_cards = []
    store.init('all')
    await flush()
    await flush()

    const oldCard = { ...OWNER_CARD, id: 'old-card', name: 'Old card' }
    const newCard = { ...OWNER_CARD, id: 'new-card', name: 'New card' }
    const oldPub = { ...WITHDRAWN_PUB, id: 'old-pub', title: 'Old pub', unpublished_at: undefined }
    const newPub = { ...WITHDRAWN_PUB, id: 'new-pub', title: 'New pub', unpublished_at: undefined }
    let releaseOld!: () => void
    const oldGate = new Promise<void>(resolve => { releaseOld = resolve })
    let cardCalls = 0
    let pubCalls = 0
    state.pages.set('get_public_profile_cards', async () => {
      cardCalls += 1
      if (cardCalls === 1) {
        await oldGate
        return { data: [oldCard], count: 1, error: null }
      }
      return { data: [newCard], count: 1, error: null }
    })
    state.pages.set('published_itineraries', async () => {
      pubCalls += 1
      if (pubCalls === 1) {
        await oldGate
        return { data: null, count: null, error: new Error('offline') }
      }
      return { data: [newPub], count: 1, error: null }
    })

    const older = store.rereadPublicSlices()
    await flush()
    const newer = store.rereadPublicSlices()
    await newer
    const publicIds = () => store.getSnapshot().users.filter(user => user.kind === 'public').map(user => user.id)
    expect(publicIds()).toEqual(['new-card'])
    expect(store.getSnapshot().published.map(pub => pub.id)).toEqual(['new-pub'])
    expect(store.getSnapshot().sliceReads.profiles).toBe('ok')
    expect(store.getSnapshot().sliceReads['suggested itineraries']).toBe('ok')

    releaseOld()
    await older
    expect(publicIds()).toEqual(['new-card'])
    expect(store.getSnapshot().published.map(pub => pub.id)).toEqual(['new-pub'])
    expect(store.getSnapshot().sliceReads.profiles).toBe('ok')
    expect(store.getSnapshot().sliceReads['suggested itineraries']).toBe('ok')
  })

  it('clears covered failure flags after a clean reconnect and keeps unrequested flags', async () => {
    const store = await freshStore()
    signIn(store, 'u-1')
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.get_public_profile_cards = [OWNER_CARD]
    state.rows.trips = [TRIP_ROW]
    state.rows.trip_members = [MEMBER_ROW]
    store.init('all')
    await flush()
    await flush()
    expect(store.getSnapshot().trips.map(trip => trip.id)).toEqual(['trip-1'])
    state.subscribeHandler!('SUBSCRIBED')
    const snapshot = store.getSnapshot() as {
      joinedGroupReads?: Record<string, Record<string, string>>
      sliceReads: Record<string, string>
    }
    snapshot.joinedGroupReads = { 'trip-1': { suggestions: 'ok', decisions: 'failed', activity: 'ok' } }
    snapshot.sliceReads['admin profiles'] = 'failed'

    state.errors = {
      suggestions: { message: 'offline' },
      decisions: { message: 'offline' },
      activity: { message: 'offline' },
      notifications: { message: 'offline' },
      trip_members: { message: 'offline' },
    }
    state.subscribeHandler!('SUBSCRIBED')
    for (let i = 0; i < 8; i += 1) await flush()
    expect(store.getSnapshot().sliceReads.suggestions).toBe('failed')
    expect(store.getSnapshot().sliceReads.decisions).toBe('failed')
    expect(store.getSnapshot().sliceReads.activity).toBe('failed')
    expect(store.getSnapshot().sliceReads.notifications).toBe('failed')
    expect(store.getSnapshot().sliceReads.members).toBe('failed')
    expect(store.getSnapshot().sliceReads.trips).toBe('failed')
    expect(store.getSnapshot().joinedGroupReads?.['trip-1']).toEqual({
      suggestions: 'failed', decisions: 'failed', activity: 'failed',
    })

    state.errors = {}
    state.subscribeHandler!('SUBSCRIBED')
    for (let i = 0; i < 8; i += 1) await flush()
    expect(store.getSnapshot().sliceReads.suggestions).toBe('ok')
    expect(store.getSnapshot().sliceReads.decisions).toBe('ok')
    expect(store.getSnapshot().sliceReads.activity).toBe('ok')
    expect(store.getSnapshot().sliceReads.notifications).toBe('ok')
    expect(store.getSnapshot().joinedGroupReads?.['trip-1']).toEqual({
      suggestions: 'ok', decisions: 'ok', activity: 'ok',
    })
    expect(store.getSnapshot().sliceReads['admin profiles']).toBe('failed')
    expect(store.getSnapshot().sliceReads.members).toBe('failed')
    expect(store.getSnapshot().sliceReads.trips).toBe('failed')
  })

  it('blocks the SDK session header during a pending global sign-out', async () => {
    const store = await freshStore()
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.trips = [TRIP_ROW]
    state.rows.trip_members = [MEMBER_ROW]
    store.init('all')
    await flush()
    await flush()
    const { supabase } = await import('../src/lib/supabase')
    const { createClient } = await import('@supabase/supabase-js')
    const session = signedSession('u-1', state.sessionId)
    const storageKey = 'review-session'
    const disk = new Map([[storageKey, JSON.stringify({
      ...session, refresh_token: 'fixture', expires_at: Math.floor(Date.now() / 1000) + 7200,
    })]])
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const requests: string[] = []
    const client = createClient('https://fixture.invalid', 'anon-example', {
      auth: {
        storageKey, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
        storage: {
          getItem: key => disk.get(key) ?? null,
          setItem: (key, value) => { disk.set(key, value) },
          removeItem: key => { disk.delete(key) },
        },
      },
      global: { fetch: async (url, options) => {
        const path = new URL(String(url)).pathname
        if (path === '/auth/v1/logout') {
          started.resolve()
          await release.promise
          return new Response(null, { status: 204 })
        }
        const authenticated = new Headers(options?.headers).get('authorization') === 'Bearer ' + session.access_token
        if (authenticated) requests.push(path)
        const rows = authenticated ? [path.endsWith('get_public_profile_cards') ? CREW_CARD : WITHDRAWN_PUB] : []
        return Response.json(rows, { headers: { 'content-range': authenticated ? '0-0/1' : '*/0' } })
      } },
    })
    const saved = { auth: supabase.auth, from: supabase.from, rpc: supabase.rpc }
    expect((await client.auth.getSession()).data.session?.user.id).toBe('u-1')
    Object.assign(supabase, { auth: client.auth, from: client.from.bind(client), rpc: client.rpc.bind(client) })
    const exiting = store.logout()
    try {
      await started.promise
      await store.rereadPublicSlices()
      store.init('browse')
      await flush()
      store.init('guide:withdrawn-A')
      await flush()
      expect(requests).toEqual([])
      expect(store.getSnapshot().sessionUserId).toBeNull()
      expect(store.getSnapshot().users).toEqual([])
      expect(store.getSnapshot().published).toEqual([])
    } finally {
      release.resolve()
      await exiting
      Object.assign(supabase, saved)
    }
    state.sessionUser = null
    state.rows.get_public_profile_cards = [OWNER_CARD]
    state.authHandler!('SIGNED_OUT', null)
    await flush()
    await store.rereadPublicSlices()
    expect(store.userById('u-1')).toBeDefined()
  })

  it.each(['join', 'reconnect'])('keeps a poll when both passes cross the same shift on %s', async mode => {
    const store = await freshStore()
    const poll = (id: string) => decisionRow(id, id === 'b' ? 'open' : 'resolved')
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.trips = [TRIP_ROW]
    state.rows.trip_members = [MEMBER_ROW]
    state.rows.decisions = [poll('a'), poll('b')]
    store.init('all')
    await flush()
    await flush()
    expect(store.getSnapshot().decisions.map(row => row.id)).toEqual(['a', 'b'])
    state.subscribeHandler!('SUBSCRIBED')
    let before = 'ab'
    state.pages.set('decisions', first => {
      const current = first === 0 ? 'ab' : 'bc'
      for (const id of before) {
        if (!current.includes(id)) store._applyRealtimeEventForTest('decisions', {
          eventType: 'DELETE', old: poll(id), new: {},
        } as never)
      }
      for (const id of current) {
        if (!before.includes(id)) store._applyRealtimeEventForTest('decisions', {
          eventType: 'INSERT', old: {}, new: poll(id),
        } as never)
      }
      before = current
      return { data: [poll(first === 0 ? 'a' : 'c')], count: 2, error: null }
    })
    if (mode === 'join') expect(await store.reloadJoinedTrip('trip-1')).toBe('joined')
    else {
      state.subscribeHandler!('SUBSCRIBED')
      for (let i = 0; i < 8; i += 1) await flush()
    }
    const snapshot = store.getSnapshot()
    const verdict = mode === 'join' ? snapshot.joinedGroupReads?.['trip-1']?.decisions : snapshot.sliceReads.decisions
    expect([snapshot.decisions.find(row => row.id === 'b')?.status, verdict]).toEqual(['open', 'failed'])
  })

  it('checks omitted poll ids when events arrive after both passes', async () => {
    const store = await freshStore()
    const open = decisionRow('b', 'open')
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.trips = [TRIP_ROW]
    state.rows.trip_members = [MEMBER_ROW]
    state.rows.decisions = [decisionRow('a'), open]
    store.init('all')
    await flush()
    await flush()
    const checks: unknown[] = []
    state.pages.set('decisions', (offset, _order, filters) => {
      const ids = filters.find(([key]) => key === 'in:id')?.[1]
      if (ids) {
        checks.push(ids)
        return { data: [open], count: 1, error: null }
      }
      return { data: [decisionRow(offset === 0 ? 'a' : 'c')], count: 2, error: null }
    })
    expect(await store.reloadJoinedTrip('trip-1')).toBe('joined')
    expect(store.getSnapshot().decisions.find(row => row.id === 'b')?.status).toBe('open')
    expect(store.getSnapshot().joinedGroupReads?.['trip-1']?.decisions).toBe('failed')
    expect(checks).toEqual([['b']])
  })

  it('finishes a stable list when a server cap requires more than 100 pages', async () => {
    const { readProfileCards } = await import('../src/store/publicCatalogue')
    const cards = Array.from({ length: 101 }, (_, i) => ({ id: String(i).padStart(3, '0') }))
    state.pages.set('get_public_profile_cards', offset => ({
      data: cards.slice(offset, offset + 1), count: cards.length, error: null,
    }))
    expect(await readProfileCards()).toEqual({ data: cards, error: null })
  })

  it.each(['removed', 'viewer'])('keeps confirmed access changes for X when Y fails – %s', async outcome => {
    const store = await freshStore()
    const x = { ...TRIP_ROW, owner_id: 'other', id: 'x' }
    const y = { ...TRIP_ROW, owner_id: 'other', id: 'y' }
    const member = (trip_id: string, role: string) => ({ ...MEMBER_ROW, trip_id, role })
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.trips = [x, y]
    state.rows.trip_members = [member('x', 'editor'), member('y', 'editor')]
    store.init('all')
    await flush()
    await flush()
    expect(store.canSendTripWriteForTest('x')).toBe(true)
    const remaining = outcome === 'removed' ? [] : [member('x', 'viewer')]
    state.rows.trips = outcome === 'removed' ? [y] : [x, y]
    const checks: string[] = []
    state.pages.set('trip_members', (_offset, _order, filters) => {
      const id = filters.find(([key]) => key === 'trip_id')?.[1]
      if (id) checks.push(String(id))
      if (id === 'y') {
        if (outcome === 'removed') store._applyRealtimeEventForTest('trips', {
          eventType: 'UPDATE', new: { ...y, updated_at: 5 }, old: y,
        } as never)
        return { data: null, count: null, error: new Error('offline') }
      }
      const data = id === 'x' ? remaining : [...remaining, member('y', 'viewer')]
      return { data, count: data.length, error: null }
    })
    await store.rereadTrips()
    expect(checks).toEqual(['x', 'y'])
    expect(store.canSendTripWriteForTest('x')).toBe(false)
    expect(store.canSendTripWriteForTest('y')).toBe(true)
    expect(store.getSnapshot().sliceReads.members).toBe('failed')
    if (outcome === 'viewer') expect(store.tripById('x')?.members?.[0]?.role).toBe('viewer')
    else {
      expect(store.tripById('x')).toBeUndefined()
      expect(clearSnapshot).toHaveBeenCalledWith('u-1')
    }
  })

  it('keeps revoked notifications out of later recipient reads', async () => {
    const store = await freshStore()
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.trips = [TRIP_ROW, { ...TRIP_ROW, id: 'x' }]
    state.rows.trip_members = [MEMBER_ROW, { ...MEMBER_ROW, trip_id: 'x' }]
    state.rows.notifications = ['x', 'trip-1'].map(id => ({
      id, user_id: 'u-1', trip_id: id, text: id, read: false, at: 1,
    }))
    store.init('all')
    await flush()
    await flush()
    state.subscribeHandler!('SUBSCRIBED')
    state.rows.trips = [TRIP_ROW]
    state.rows.trip_members = [MEMBER_ROW]
    state.errors.notifications = new Error('offline')
    await store.rereadTrips()
    expect(store.getSnapshot().notifications.map(n => n.id)).toEqual(['trip-1'])
    state.errors = {}
    state.subscribeHandler!('SUBSCRIBED')
    for (let i = 0; i < 8; i += 1) await flush()
    expect(store.getSnapshot().sliceReads.notifications).toBe('ok')
    expect(store.getSnapshot().notifications.map(n => n.id)).toEqual(['trip-1'])
  })

  it('keeps a newer failed join verdict when an older reconnect finishes', async () => {
    const store = await freshStore()
    state.rows.profiles = [OWNER_PRIVATE]
    state.rows.trips = [TRIP_ROW]
    state.rows.trip_members = [MEMBER_ROW]
    store.init('all')
    await flush()
    await flush()
    state.subscribeHandler!('SUBSCRIBED')
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    state.pages.set('published_itineraries', async () => {
      started.resolve()
      await release.promise
      return { data: [], count: 0, error: null }
    })
    state.subscribeHandler!('SUBSCRIBED')
    await started.promise
    state.errors.decisions = new Error('offline')
    expect(await store.reloadJoinedTrip('trip-1')).toBe('joined')
    const verdict = () => store.getSnapshot().joinedGroupReads?.['trip-1']?.decisions
    expect(verdict()).toBe('failed')
    release.resolve()
    for (let i = 0; i < 8; i += 1) await flush()
    expect(verdict()).toBe('failed')
  })
})

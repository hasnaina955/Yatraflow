// ============ QA F4 + F5 — publication and visibility follow durable writes ============
//
// F4: a publish of a trip that is not public is two writes, the publication row
// and the trip's visibility. A refused visibility write used to leave a LIVE row
// (listed on Explore) over a closed public page. The publish is now staged: the
// row is written hidden, the page opens, and only then is the row listed. No
// failure may leave a live row over a closed page, or widen the trip's visibility.
//
// F5: unpublish used to stamp the cache at once while its callers toasted
// success, so a refused write showed a removal that never happened. It now
// returns a typed outcome after the server acknowledges the write.
//
// These drive the REAL store through its sign-in path, so the trip write runs
// through `persistTripMetadata` and its write-version guard. Only the wire is
// mocked, and every call it receives is recorded and asserted.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { livePubs } from '../src/lib/livePubs'

type Call = { table: string; method: string; payload?: unknown; filters: Record<string, unknown>; cols?: unknown }
type Answer = { data?: unknown; error?: unknown } | Promise<{ data?: unknown; error?: unknown }>

const { state } = vi.hoisted(() => ({
  state: {
    tables: {} as Record<string, unknown[]>,
    calls: [] as Call[],
    /** Answer one call differently from the default (accept). */
    answer: null as ((call: Call) => Answer | undefined) | null,
    sessionUser: null as string | null,
    sessionLoaded: false,
    resolveSession: null as (() => void) | null,
  },
}))

const { toastSpy } = vi.hoisted(() => ({ toastSpy: vi.fn() }))
vi.mock('../src/components/ui', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  toast: toastSpy,
}))

vi.mock('../src/lib/supabase', () => {
  const makeBuilder = (table: string) => {
    const builder: Record<string, unknown> = {}
    let method: string | undefined
    let payload: unknown
    let cols: unknown
    const filters: Record<string, unknown> = {}
    const self = () => builder
    for (const m of ['in', 'order', 'limit', 'maybeSingle', 'single', 'setHeader', 'is']) builder[m] = self
    for (const m of ['update', 'insert', 'upsert', 'delete']) {
      builder[m] = (p?: unknown) => { method = m; payload = p; return builder }
    }
    builder.select = (c?: unknown) => { if (method) cols = c; else { method = 'select'; cols = c } return builder }
    builder.eq = (key: string, value: unknown) => { filters[key] = value; return builder }
    builder.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
      const call: Call = { table, method: method ?? 'select', payload, filters: { ...filters }, cols }
      state.calls.push(call)
      const custom = state.answer?.(call)
      const fallback = method === 'update' && table === 'trips'
        ? { data: [{ id: filters.id, updated_at: 2, write_version: Number(filters.write_version ?? 0) + 1 }], error: null }
        : method === 'update' && table === 'published_itineraries'
          ? { data: [{ id: filters.id }], error: null }
          : { data: method === 'select' ? state.tables[table] ?? [] : null, error: null }
      return Promise.resolve(custom ?? fallback).then(v => ({
        data: null, error: null, count: Array.isArray(v.data) ? v.data.length : null, ...v,
      })).then(res, rej)
    }
    return builder
  }
  const chain: Record<string, unknown> = { on: () => chain, subscribe: () => ({}) }
  return {
    isSupabaseConfigured: true,
    supabase: {
      from: (t: string) => makeBuilder(t),
      rpc: () => Promise.resolve({ data: [], error: null }),
      channel: () => chain,
      removeChannel: () => Promise.resolve(),
      auth: {
        getSession: () => {
          const response = () => ({ data: { session: state.sessionUser
            ? { user: { id: state.sessionUser }, access_token: `fixture-${state.sessionUser}` } : null } })
          if (state.sessionLoaded) return Promise.resolve(response())
          return new Promise(resolve => {
            state.resolveSession = () => { state.sessionLoaded = true; resolve(response()) }
          })
        },
        onAuthStateChange: () => ({ data: { subscription: {} } }),
        signOut: () => Promise.resolve({ error: null }),
      },
    },
  }
})

const OWNER = 'u-owner'
const TRIP = 'tripA'

function tripRow(visibility: string) {
  return {
    id: TRIP, owner_id: OWNER, name: 'Trip A', start_location: 'Kochi',
    start_location_coords: null, destinations: ['Kochi'], destination_coords: null,
    start_date: '2026-10-01', end_date: '2026-10-03', travellers: 2, transport_mode: 'car',
    budget_per_person_inr: 5000, travel_style: 'balanced', fixed_commitments: [],
    days: [], expenses: [], cover_emoji: '🧭', visibility,
    created_at: 1, updated_at: 1, write_version: 0,
  }
}

function pubRow(unpublishedAt: number | null) {
  return {
    id: 'pub-1', trip_id: TRIP, creator_id: OWNER, title: 'Plan A', tagline: 'A route',
    cover_image_url: 'https://images.example.test/k.jpg', route_summary: ['Kochi', 'Munnar'],
    duration_days: 3, estimated_budget_per_person_inr: 5000, travel_style: 'balanced',
    best_season: null, travel_tips: [], warnings_and_assumptions: [], free_day_indexes: [0],
    premium_price_inr: null, subscriber_cta: null, published_at: 1,
    refreshed_at: 1, unpublished_at: unpublishedAt, views: 0, copies: 0,
  }
}

/** A valid publication, free on every day, so no price rule applies. */
const payload = {
  tripId: TRIP, creatorId: OWNER, title: 'Plan A', tagline: 'A route',
  coverImageUrl: 'https://images.example.test/k.jpg', routeSummary: ['Kochi', 'Munnar'],
  durationDays: 3, estimatedBudgetPerPersonInr: 5000, travelStyle: 'balanced' as const,
  travelTips: [], warningsAndAssumptions: [], freeDayIndexes: [0],
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))

/** A signed-in owner with one trip, hydrated through the real store. */
async function signedInStore(visibility: string, published: unknown[] = []) {
  vi.resetModules()
  state.sessionUser = OWNER
  state.tables = {
    profiles: [{ id: OWNER, email: 'o@example.com', name: OWNER, created_at: 1 }],
    published_itineraries: published,
    trip_members: [{ trip_id: TRIP, user_id: OWNER, role: 'owner', joined_at: 1 }],
    trips: [tripRow(visibility)],
  }
  const store = await import('../src/store/store')
  store.init()
  state.resolveSession!()
  await flush()
  await flush()
  state.calls.length = 0
  toastSpy.mockClear()
  return store
}

type Store = Awaited<ReturnType<typeof signedInStore>>
const writes = () => state.calls.filter(c => c.method !== 'select')
const pubWrites = () => writes().filter(c => c.table === 'published_itineraries')
const tripWrites = () => writes().filter(c => c.table === 'trips')
const visibilityOf = (store: Store) => store.getSnapshot().trips.find(t => t.id === TRIP)?.visibility
const rowOf = (store: Store) => store.getSnapshot().published.find(p => p.tripId === TRIP)
const listed = (store: Store) => livePubs(store.getSnapshot().published).some(p => p.tripId === TRIP)
const isUnhide = (c: Call) => c.table === 'published_itineraries' && c.method === 'update'
  && (c.payload as { unpublished_at?: unknown }).unpublished_at === null
const isTripFlip = (to: string) => (c: Call) => c.table === 'trips' && c.method === 'update'
  && (c.payload as { visibility?: unknown }).visibility === to

beforeEach(() => {
  state.tables = {}
  state.calls = []
  state.answer = null
  state.sessionUser = null
  state.sessionLoaded = false
  state.resolveSession = null
})

describe('QA F4 — a publish of a private trip is staged: hidden row, open page, then listed', () => {
  it('all stages accepted: the row is written hidden, the page opens, then the row is listed', async () => {
    const store = await signedInStore('private')

    expect(await store.publishItinerary(payload)).toEqual({ ok: true })

    const order = writes().map(c => `${c.table}.${c.method}`)
    expect(order).toEqual(['published_itineraries.upsert', 'trips.update', 'published_itineraries.update'])
    // The first write lists nothing: the row goes out with its hidden marker.
    expect(typeof (pubWrites()[0].payload as { unpublished_at: unknown }).unpublished_at).toBe('number')
    expect(tripWrites()[0].payload).toEqual({ visibility: 'public' })
    expect(pubWrites()[1].payload).toEqual({ unpublished_at: null })
    expect(pubWrites()[1].cols, 'the listing write asks for its row back as the acknowledgement').toBe('id')
    expect(listed(store)).toBe(true)
    expect(visibilityOf(store)).toBe('public')
    expect(toastSpy).not.toHaveBeenCalled()
  })

  it('the row write refused: nothing is listed and the trip is never written', async () => {
    const store = await signedInStore('private')
    state.answer = c => (c.table === 'published_itineraries' && c.method === 'upsert' ? { error: { message: 'refused' } } : undefined)

    expect(await store.publishItinerary(payload)).toEqual({
      ok: false, error: 'Could not save the publication. Nothing was published. Try again.',
    })
    expect(tripWrites(), 'a private trip is not widened for a row that did not save').toHaveLength(0)
    expect(rowOf(store)).toBeUndefined()
    expect(visibilityOf(store)).toBe('private')
  })

  it('the visibility write refused (the QA repro): the row stays hidden, no listing, the trip stays private', async () => {
    const store = await signedInStore('private')
    state.answer = c => (isTripFlip('public')(c) ? { error: { message: 'visibility refused' } } : undefined)

    const outcome = await store.publishItinerary(payload)

    expect(outcome.ok).toBe(false)
    expect(outcome.error).toContain('stays hidden from Explore')
    // The server holds a HIDDEN row: the only row write carried the marker,
    // and no write ever cleared it.
    expect(pubWrites()).toHaveLength(1)
    expect((pubWrites()[0].payload as { unpublished_at: unknown }).unpublished_at).not.toBeNull()
    expect(writes().some(isUnhide)).toBe(false)
    // The cache agrees: the row exists, but Explore and the storefront do not list it.
    expect(rowOf(store)).toBeDefined()
    expect(listed(store), 'no live orphan listing over a closed page').toBe(false)
    expect(visibilityOf(store)).toBe('private')
    expect(toastSpy).not.toHaveBeenCalled()
  })

  it('a link-shared trip goes back to link, never to a guessed private or a widened public', async () => {
    const store = await signedInStore('link')
    state.answer = c => (isTripFlip('public')(c) ? { error: { message: 'visibility refused' } } : undefined)

    expect((await store.publishItinerary(payload)).ok).toBe(false)
    expect(visibilityOf(store)).toBe('link')
    expect(listed(store)).toBe(false)
  })

  it('the listing write refused after the page opened: the row is hidden again and the page closes', async () => {
    const store = await signedInStore('private')
    state.answer = c => (isUnhide(c) ? { error: { message: 'listing refused' } } : undefined)

    const outcome = await store.publishItinerary(payload)

    expect(outcome.ok).toBe(false)
    expect(outcome.error).toContain('could not go on Explore')
    const order = writes().map(c => `${c.table}.${c.method}`)
    expect(order).toEqual([
      'published_itineraries.upsert', 'trips.update', 'published_itineraries.update',
      'published_itineraries.update', 'trips.update',
    ])
    // A lost reply could mean the listing landed, so the row is hidden again
    // BEFORE the page closes.
    expect(typeof (pubWrites()[2].payload as { unpublished_at: unknown }).unpublished_at).toBe('number')
    expect(tripWrites()[1].payload).toEqual({ visibility: 'private' })
    expect(visibilityOf(store), 'the private trip is not left widened').toBe('private')
    expect(listed(store)).toBe(false)
  })

  it('a listing write that returns no row (RLS) is a failure, not a success', async () => {
    const store = await signedInStore('private')
    state.answer = c => (isUnhide(c) ? { data: [] } : undefined)

    expect((await store.publishItinerary(payload)).ok).toBe(false)
    expect(listed(store)).toBe(false)
    expect(visibilityOf(store)).toBe('private')
  })

  it('the listing and the page close both refused: the message says the trip is public now', async () => {
    const store = await signedInStore('private')
    state.answer = c => {
      if (c.table === 'trips' && c.method === 'select') return { data: [tripRow('public')] }
      if (isUnhide(c) || isTripFlip('private')(c)) return { error: { message: 'refused' } }
    }

    const outcome = await store.publishItinerary(payload)

    expect(outcome.ok).toBe(false)
    expect(outcome.error).toContain('The trip is public now')
    // The cache tells the truth the server holds, rather than a hoped-for private.
    expect(visibilityOf(store)).toBe('public')
    expect(listed(store)).toBe(false)
  })

  it('confirms a lost page reply by reading the server before listing', async () => {
    const store = await signedInStore('private')
    state.answer = c => {
      if (isTripFlip('public')(c)) return Promise.reject(new Error('lost reply'))
      if (c.table === 'trips' && c.method === 'select') return { data: [tripRow('public')] }
    }
    expect(await store.publishItinerary(payload)).toEqual({ ok: true })
    expect(visibilityOf(store)).toBe('public')
    expect(listed(store)).toBe(true)
  })

  it('reports uncertainty if the listing and both rollback replies are lost', async () => {
    const store = await signedInStore('private')
    state.answer = c => {
      if (c.method === 'update' && !isTripFlip('public')(c)) return { error: { message: 'no reply' } }
      if (c.table === 'trips' && c.method === 'select') return { data: [tripRow('public')] }
      if (c.table === 'published_itineraries' && c.cols === 'id, unpublished_at') {
        return { data: [{ id: c.filters.id, unpublished_at: null }] }
      }
    }
    expect(await store.publishItinerary(payload)).toEqual({ ok: false, error: store.PUBLISH_UNCONFIRMED })
    expect(visibilityOf(store)).toBe('public')
    expect(listed(store)).toBe(true)
  })

  it('a pre-migration database refuses to publish a private trip, before any write', async () => {
    const store = await signedInStore('private')
    state.answer = c => (c.table === 'published_itineraries' && c.method === 'select' && c.cols === 'unpublished_at'
      ? { error: { code: '42703', message: 'column published_itineraries.unpublished_at does not exist' } }
      : undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const outcome = await store.publishItinerary(payload)

    expect(outcome.ok).toBe(false)
    expect(outcome.error).toContain('20260925_publication_soft_unpublish.sql')
    expect(writes()).toHaveLength(0)
    expect(rowOf(store)).toBeUndefined()
    warn.mockRestore()
  })
})

describe('QA F4 — a trip that is already public keeps the one-write publish', () => {
  it('a live publication is updated in place: one upsert that clears the marker, no trip write', async () => {
    const store = await signedInStore('public', [pubRow(null)])

    expect(await store.publishItinerary({ ...payload, tagline: 'A newer route' })).toEqual({ ok: true })

    expect(writes().map(c => `${c.table}.${c.method}`)).toEqual(['published_itineraries.upsert'])
    expect((pubWrites()[0].payload as { unpublished_at: unknown }).unpublished_at).toBeNull()
    expect(listed(store)).toBe(true)
  })

  it('a refused update puts the earlier live publication back, unchanged', async () => {
    const store = await signedInStore('public', [pubRow(null)])
    state.answer = c => (c.method === 'upsert' ? { error: { message: 'refused' } } : undefined)

    expect((await store.publishItinerary({ ...payload, tagline: 'A newer route' })).ok).toBe(false)
    expect(rowOf(store)?.tagline).toBe('A route')
    expect(listed(store)).toBe(true)
  })
})

describe('QA F5 — unpublish reports removal only after the server acknowledges it', () => {
  it('in flight the plan stays live; an accepted write then marks it and reports ok', async () => {
    const store = await signedInStore('public', [pubRow(null)])
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    state.answer = c => (c.table === 'published_itineraries' && c.method === 'update'
      ? gate.then(() => ({ data: [{ id: c.filters.id }] }))
      : undefined)

    const pending = store.unpublishItinerary(TRIP)
    // A second press while the first is in flight joins it: one write.
    const again = store.unpublishItinerary(TRIP)
    expect((await store.publishItinerary(payload)).ok).toBe(false)
    await flush()
    expect(listed(store), 'nothing claims removal before the acknowledgement').toBe(true)

    release()
    expect(await pending).toEqual({ ok: true })
    expect(await again).toEqual({ ok: true })
    expect(pubWrites()).toHaveLength(1)
    expect(pubWrites()[0].cols).toBe('id')
    expect(listed(store)).toBe(false)
    expect(rowOf(store), 'the row survives for its buyers').toBeDefined()
    expect(tripWrites(), 'the trip stays public for buyers').toHaveLength(0)
    expect(toastSpy).not.toHaveBeenCalled()
  })

  it('refuses removal during an update and permits it once the update finishes', async () => {
    const store = await signedInStore('public', [pubRow(null)])
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    state.answer = c => c.method === 'upsert' ? gate.then(() => ({ error: null })) : undefined
    const update = store.publishItinerary(payload)
    await flush()
    expect((await store.unpublishItinerary(TRIP)).ok).toBe(false)
    release()
    expect((await update).ok).toBe(true)
    expect((await store.unpublishItinerary(TRIP)).ok).toBe(true)
    expect(pubWrites().map(c => c.method)).toEqual(['upsert', 'update'])
  })

  it('accepts removal only after a lost reply is confirmed by a new read', async () => {
    const store = await signedInStore('public', [pubRow(null)])
    state.answer = c => {
      if (c.method === 'update') return Promise.reject(new Error('lost reply'))
      if (c.cols === 'id, unpublished_at') return { data: [pubRow(123)] }
    }
    expect((await store.unpublishItinerary(TRIP)).ok).toBe(true)
    expect(listed(store)).toBe(false)
  })

  it('a refused write reports failure, and the plan is never shown as removed', async () => {
    const store = await signedInStore('public', [pubRow(null)])
    state.answer = c => (c.table === 'published_itineraries' && c.method === 'update' ? { error: { message: 'refused' } } : undefined)

    const outcome = await store.unpublishItinerary(TRIP)

    expect(outcome).toEqual({ ok: false, reason: 'failed', error: 'Could not unpublish. The plan is still live on Explore. (refused)' })
    expect(listed(store)).toBe(true)
    expect(toastSpy).not.toHaveBeenCalled()
  })

  it('a write that returns no row (RLS) is a failure, and a retry can then succeed', async () => {
    const store = await signedInStore('public', [pubRow(null)])
    state.answer = c => (c.table === 'published_itineraries' && c.method === 'update' ? { data: [] } : undefined)

    expect((await store.unpublishItinerary(TRIP)).ok).toBe(false)
    expect(listed(store)).toBe(true)

    state.answer = null
    expect(await store.unpublishItinerary(TRIP)).toEqual({ ok: true })
    expect(listed(store)).toBe(false)
  })
})

describe('QA F5 — every unpublish surface awaits the outcome before it confirms', () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const codeOf = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  for (const file of ['../src/pages/trip/ShareTab.tsx', '../src/pages/CreatorHubPage.tsx']) {
    it(`${file.split('/').pop()} toasts removal only on an ok outcome`, () => {
      const src = codeOf(read(file))
      expect(src).toMatch(/const outcome = await unpublishItinerary\(/)
      expect(src).toMatch(/if \(outcome\.ok\) toast\('Unpublished\. Removed from Explore'\)\s*else toast\(outcome\.error, 'err'\)/)
      // Exactly one removal toast, and it is the guarded one.
      expect(src.match(/Unpublished\. Removed from Explore/g)).toHaveLength(1)
      expect(src).toContain("'Unpublishing…'")
      expect(src).not.toContain('It leaves Explore immediately')
    })
  }
})

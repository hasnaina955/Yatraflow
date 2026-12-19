import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DnaEvent } from '../src/lib/tripDna'
import { profileSession } from './helpers/profileSession'

const auth = vi.hoisted(() => ({
  notify: (_event: string, _session: unknown) => {},
}))
vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: () => new Promise(() => {}),
      onAuthStateChange: (callback: typeof auth.notify) => { auth.notify = callback },
      signOut: async () => ({ error: null }),
    },
  },
}))
vi.mock('../src/components/ui', () => ({ toast: vi.fn() }))
vi.mock('../src/lib/offlineCache', () => ({
  loadSnapshot: () => new Promise(() => {}),
  clearSnapshot: vi.fn(),
}))
vi.mock('../src/lib/writeQueue', () => ({
  pendingWrites: async () => [],
  clearWritesFor: vi.fn(),
}))

const a: DnaEvent = { tripId: 'private-A', action: 'accept', category: 'temple' }
const b: DnaEvent = { tripId: 'private-B', action: 'accept', category: 'museum' }
const guest: DnaEvent = { tripId: 'guest', action: 'decline', category: 'park' }
const legacy = JSON.stringify([{ tripId: 'unknown', action: 'accept', category: 'lake' }])

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

interface Payload { user_id: string; log: DnaEvent[] }

function backend(
  read: (user: string) => Promise<DnaEvent[]> = async () => [],
  write: () => Promise<void> = async () => {},
) {
  const writes: Payload[] = []
  const requests: { authorization?: string; signal?: AbortSignal }[] = []
  const client = {
    from(table: string) {
      if (table !== 'user_dna') throw new Error(table)
      const request: typeof requests[number] = {}
      requests.push(request)
      const transport = {
        setHeader(name: string, value: string) {
          if (name === 'Authorization') request.authorization = value
          return this
        },
        abortSignal(signal: AbortSignal) { request.signal = signal; return this },
      }
      return {
        select: () => ({
          eq: (_column: string, user: string) => ({
            ...transport,
            maybeSingle: async () => ({ data: { log: await read(user) }, error: null }),
          }),
        }),
        upsert({ user_id, log }: Payload) {
          writes.push({ user_id, log })
          return Object.assign(write().then(() => ({ error: null })), transport)
        },
      }
    },
  } as unknown as SupabaseClient
  return { client, requests, writes }
}

async function reload() {
  vi.resetModules()
  return import('../src/lib/tripDna')
}

beforeEach(() => {
  vi.useFakeTimers()
  const storage = new Map([['yatraflow_dna_log', legacy]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Trip DNA account boundaries', () => {
  it('keeps guest and legacy data out of both accounts and retries only for the owner after reload', async () => {
    const { client, writes } = backend()
    const dna = await reload()
    expect(dna.loadDnaLog()).toEqual([])
    dna.recordDnaEvent(guest)
    await dna.attachDnaAccount(client, 'A')
    expect(dna.loadDnaLog()).toEqual([])
    dna.recordDnaEvent(a)
    dna.detachDnaAccount()
    expect(dna.loadDnaLog()).toEqual([guest])
    await dna.attachDnaAccount(client, 'B')
    expect(dna.loadDnaLog()).toEqual([])
    dna.recordDnaEvent(b)
    await vi.runAllTimersAsync()
    expect(writes).toEqual([{ user_id: 'B', log: [b] }])

    const fresh = await reload()
    expect(fresh.loadDnaLog()).toEqual([guest])
    const restored = fresh.attachDnaAccount(client, 'B')
    expect(fresh.loadDnaLog()).toEqual([b])
    await restored
    await fresh.attachDnaAccount(client, 'A')
    await vi.runAllTimersAsync()
    expect(writes).toEqual([{ user_id: 'B', log: [b] }, { user_id: 'A', log: [a] }])
    expect(localStorage.getItem('yatraflow_dna_log')).toBe(legacy)
  })

  it('selects local storage at the real store boundary while snapshots are pending', async () => {
    const dna = await reload()
    const store = await import('../src/store/store')
    store.init()
    const login = (id: string) => auth.notify('SIGNED_IN', profileSession({ user: { id } }))
    dna.recordDnaEvent(guest)
    auth.notify('SIGNED_IN', { user: { id: 'unverified' } })
    expect(dna.loadDnaLog()).toEqual([])
    dna.recordDnaEvent(a)
    login('A')
    expect(dna.loadDnaLog()).toEqual([])
    const late = dna.captureDnaRecorder()
    late(a)
    login('B')
    late(a)
    expect(dna.loadDnaLog()).toEqual([])
    dna.recordDnaEvent(b)
    const logout = store.logout()
    expect(dna.loadDnaLog()).toEqual([guest])
    await logout
    login('A')
    expect(dna.loadDnaLog()).toEqual([a])
    login('B')
    expect(dna.loadDnaLog()).toEqual([b])
  })

  it('waits for the current read and rejects late reads and callbacks across A → B → A', async () => {
    const dna = await reload()
    const first = deferred<DnaEvent[]>()
    const second = deferred<DnaEvent[]>()
    const old = backend(() => first.promise)
    const current = backend(() => second.promise)
    const pending = dna.attachDnaAccount(old.client, 'A')
    const late = dna.captureDnaRecorder()
    await dna.attachDnaAccount(backend(async () => [b]).client, 'B')
    expect(dna.loadDnaLog()).toEqual([b])
    const next = dna.attachDnaAccount(current.client, 'A')
    dna.recordDnaEvent(a)
    late({ ...a, tripId: 'old-callback' })
    first.resolve([{ ...a, tripId: 'old-read' }])
    await pending
    await vi.runAllTimersAsync()
    expect(old.writes).toEqual([])
    expect(current.writes).toEqual([])
    expect(dna.loadDnaLog()).toEqual([a])
    const remote = { ...a, tripId: 'other-device' }
    second.resolve([remote])
    await next
    await vi.runAllTimersAsync()
    expect(current.writes).toEqual([{ user_id: 'A', log: [remote, a] }])
  })

  it('pins the bearer and aborts an in-flight write without sending its follow-up under B', async () => {
    const dna = await reload()
    const hold = deferred<void>()
    const old = backend(undefined, () => hold.promise)
    let token = 'session-A'
    await dna.attachDnaAccount(old.client, 'A', () => token)
    dna.recordDnaEvent(a)
    token = 'refreshed-A'
    await vi.runAllTimersAsync()
    expect(old.writes).toEqual([{ user_id: 'A', log: [a] }])
    expect(old.requests.map(r => r.authorization)).toEqual(['Bearer session-A', 'Bearer refreshed-A'])
    dna.recordDnaEvent({ ...a, tripId: 'pending-A' })
    const next = backend()
    token = 'session-B'
    await dna.attachDnaAccount(next.client, 'B', () => token)
    expect(old.requests[1].signal?.aborted).toBe(true)
    hold.resolve()
    dna.recordDnaEvent(b)
    await vi.runAllTimersAsync()
    expect(old.writes).toHaveLength(1)
    expect(next.writes).toEqual([{ user_id: 'B', log: [b] }])
    expect(next.requests[1].authorization).toBe('Bearer session-B')
  })

  it('retries a failed write only when the owner returns and stops once the row matches', async () => {
    const dna = await reload()
    const offline = backend(undefined, async () => { throw new Error('offline') })
    await dna.attachDnaAccount(offline.client, 'A')
    dna.recordDnaEvent(a)
    await vi.runAllTimersAsync()
    expect(offline.writes).toEqual([{ user_id: 'A', log: [a] }])

    const fresh = await reload()
    const online = backend(async user => user === 'B' ? [b] : [])
    await fresh.attachDnaAccount(online.client, 'B')
    await vi.runAllTimersAsync()
    expect(online.writes).toEqual([])
    expect(fresh.loadDnaLog()).toEqual([b])
    await fresh.attachDnaAccount(online.client, 'A')
    await vi.runAllTimersAsync()
    expect(online.writes).toEqual([{ user_id: 'A', log: [a] }])
    const synced = backend(async () => [a])
    await fresh.attachDnaAccount(synced.client, 'A')
    await vi.runAllTimersAsync()
    expect(synced.writes).toEqual([])
  })

  it('keeps a failed read local and retries a changed full log even when the length is unchanged', async () => {
    const dna = await reload()
    const offline = backend(async () => { throw new Error('offline') })
    await dna.attachDnaAccount(offline.client, 'A')
    dna.recordDnaEvent(a)
    await vi.runAllTimersAsync()
    expect(offline.writes).toEqual([])
    const remote = Array.from({ length: 500 }, (_, i) => ({ ...a, tripId: String(i) }))
    const online = backend(async () => remote)
    await dna.attachDnaAccount(online.client, 'A')
    await vi.runAllTimersAsync()
    expect(online.writes).toEqual([{ user_id: 'A', log: [...remote.slice(1), a] }])
  })

  it('does not push an older cached event back over a newer full account row', async () => {
    const dna = await reload()
    const events = Array.from({ length: 501 }, (_, i) => ({ ...a, tripId: String(i) }))
    await dna.attachDnaAccount(backend(async () => events.slice(0, 500)).client, 'A')
    const otherDevice = backend(async () => events.slice(1))
    await dna.attachDnaAccount(otherDevice.client, 'A')
    await vi.runAllTimersAsync()
    expect(dna.loadDnaLog()).toEqual(events.slice(1))
    expect(otherDevice.writes).toEqual([])
  })

  it('keeps an action made during a write until a second write sends it', async () => {
    const dna = await reload()
    const hold = deferred<void>()
    const account = backend(undefined, () => hold.promise)
    await dna.attachDnaAccount(account.client, 'A')
    dna.recordDnaEvent(a)
    await vi.runAllTimersAsync()
    const followUp = { ...a, tripId: 'follow-up' }
    dna.recordDnaEvent(followUp)
    hold.resolve()
    await vi.runAllTimersAsync()
    expect(account.writes.map(row => row.log)).toEqual([[a], [a, followUp]])
    const fresh = await reload()
    const remote = backend(async () => [a])
    await fresh.attachDnaAccount(remote.client, 'A')
    await vi.runAllTimersAsync()
    expect(remote.writes).toEqual([])
  })
})

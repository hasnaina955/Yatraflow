import { afterEach, describe, expect, it, vi } from 'vitest'
import { seedData } from '../src/data/seed'
import type { PlaceHit } from '../src/lib/providers/hits'
import { discoverSmartDay, prepareSmartDay, type SmartDayResult } from '../src/pages/trip/journey/smartDayDiscovery'
import { createSmartDaySession, mapRevision, type SmartDayRequest } from '../src/pages/trip/journey/smartDaySession'

const gallery: PlaceHit = {
  id: 'gallery', kind: 'poi', category: 'museum', name: 'Old Town Gallery',
  latitude: 10.01, longitude: 76, source: 'osm',
}

function request(dayIndex = 0, identityGeneration = 7): SmartDayRequest {
  const trip = structuredClone(seedData.trips[0])
  trip.startLocationCoords = { lat: 10, lng: 76 }
  trip.destinations = []
  trip.destinationCoords = []
  trip.flights = []
  trip.transportMode = 'car'
  trip.roundTrip = false
  trip.days = Array.from({ length: 9 }, (_, index) => ({
    id: 'day-' + index, index, stops: [{
      id: 'inn-' + index, title: 'The Inn', category: 'hotel', locationName: 'Village', lat: 10, lng: 76.02,
      orderInDay: 1, status: 'confirmed', priority: 'must-do', visitMinutes: 20,
      entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
    }],
  }))
  const query = prepareSmartDay({ trip, dayIndex, identityGeneration })
  if (!query) throw new Error('No test query')
  return { query, tripId: trip.id, dayIndex, identityGeneration, mapRevision: null }
}

function setup() {
  const session = createSmartDaySession()
  const search = vi.fn(async (): Promise<PlaceHit[]> => [gallery])
  const open = async (r: SmartDayRequest) => {
    const job = session.acquire(r, signal => discoverSmartDay(r.query, signal, search))
    try { return await job.promise } finally { job.release() }
  }
  return { session, search, open }
}

afterEach(() => vi.useRealTimers())

describe('Active Timeline day search', () => {
  it('reuses the same day after close and after visiting another day, within one tab only', async () => {
    const { open, search } = setup()
    const first = await open(request())
    expect(first.status).toBe('ready')
    expect(await open(request())).toBe(first)
    await open(request(1))
    expect(await open(request())).toBe(first)
    expect(search).toHaveBeenCalledTimes(2)
    expect(await setup().open(request())).not.toBe(first)
  })

  it('expires from the original fetch and respects explicit refresh', async () => {
    vi.useFakeTimers()
    const { open, search } = setup()
    const first = await open(request())
    vi.advanceTimersByTime(299_999)
    expect(await open(request())).toBe(first)
    vi.advanceTimersByTime(1)
    expect(await open(request())).not.toBe(first)
    await open({ ...request(), refresh: true })
    expect(search).toHaveBeenCalledTimes(3)
  })

  it('briefly reuses successful empty searches and never retains outages or quota errors', async () => {
    vi.useFakeTimers()
    const { open, search, session } = setup()
    search.mockResolvedValueOnce([])
    const empty = await open(request())
    expect(empty.status).toBe('empty')
    expect(await open(request())).toBe(empty)
    vi.advanceTimersByTime(20_000)
    expect((await open(request())).status).toBe('ready')
    for (const status of ['failed', 'quota'] as const) {
      await session.acquire({ ...request(), refresh: true }, async () => ({ status, snapshot: null, hits: [] })).promise
      expect((await open(request())).status).toBe('ready')
    }
    expect(search).toHaveBeenCalledTimes(4)
  })

  it('evicts the least recently used day and keeps the other days intact', async () => {
    const { open, search } = setup()
    for (let i = 0; i < 8; i++) await open(request(i))
    const first = await open(request())
    await open(request(8))
    expect(await open(request())).toBe(first)
    await open(request(1))
    expect(search).toHaveBeenCalledTimes(10)
  })

  it('invalidates a different route, owner, scope or Map scan', async () => {
    const { open, search } = setup()
    const base = request()
    const original = await open(base)
    const map = { ...original.snapshot!, identityGeneration: 7, providerMode: 'free' as const, fetchedAt: 101 }
    await open({ ...base, mapRevision: mapRevision(map) })
    await open({ ...base, mapRevision: mapRevision({ ...map }) })
    await open({ ...base, mapRevision: mapRevision({ ...map, fetchedAt: 102 }) })
    expect(search).toHaveBeenCalledTimes(3)
    const query = base.query!
    const changed = { trip: query.trip, identityGeneration: 7, dayIndex: 0, scopeMinutes: 15 as const }
    await open({ ...base, query: prepareSmartDay(changed) })
    changed.trip.startLocationCoords!.lng += 0.01
    await open({ ...base, query: prepareSmartDay(changed) })
    await open(request(1))
    await open(request(0, 8))
    await open(request(1))
    expect(search).toHaveBeenCalledTimes(8)
  })

  it('checks a stay again when the planner can now assess the same locations', async () => {
    const { open, search } = setup()
    const nearby = await open({ ...request(), assessmentKey: 'unmeasured' })
    const checked = await open({ ...request(), assessmentKey: 'ready' })
    expect(checked).not.toBe(nearby)
    expect(await open({ ...request(), assessmentKey: 'ready' })).toBe(checked)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('stops reuse at the Map expiry even after a recent planner open', async () => {
    vi.useFakeTimers()
    const { open, search } = setup()
    const original = await setup().open(request())
    const map = { ...original.snapshot!, identityGeneration: 7, providerMode: 'free' as const,
      fetchedAt: Date.now() - 899_999 }
    const day = () => ({ ...request(), mapRevision: mapRevision(map, Date.now()) })
    const warm = await open(day())
    expect(await open(day())).toBe(warm)
    vi.advanceTimersByTime(1)
    expect(await open(day())).not.toBe(warm)
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('shares pending work across effect replay and detaches listeners independently', async () => {
    const { session, open, search } = setup()
    const result = Promise.withResolvers<SmartDayResult>()
    const load = vi.fn((_signal: AbortSignal) => result.promise)
    const old = session.acquire(request(), load)
    old.release()
    const a = session.acquire(request(), load)
    const b = session.acquire(request(), load)
    await Promise.resolve()
    a.release()
    a.release()
    await Promise.resolve()
    expect(load).toHaveBeenCalledTimes(1)
    expect(load.mock.calls[0][0].aborted).toBe(false)
    const ready = await setup().open(request())
    result.resolve(ready)
    expect(await b.promise).toBe(ready)
    b.release()
    expect(await open(request())).toBe(ready)
    expect(search).not.toHaveBeenCalled()
  })

  it('does not send a request if the sheet has already closed', async () => {
    const { session } = setup()
    const load = vi.fn<() => Promise<SmartDayResult>>()
    const job = session.acquire(request(), load)
    job.release()
    await expect(job.promise).rejects.toMatchObject({ name: 'AbortError' })
    expect(load).not.toHaveBeenCalled()
  })

  it.each(['unmount', 'owner', 'day'])('drops a late reply after %s', async change => {
    const { session, open, search } = setup()
    const result = Promise.withResolvers<SmartDayResult>()
    const load = vi.fn((_signal: AbortSignal) => result.promise)
    const job = session.acquire(request(), load)
    await Promise.resolve()
    if (change === 'unmount') job.release()
    else await open(change === 'owner' ? request(0, 8) : request(1))
    await Promise.resolve()
    expect(load.mock.calls[0][0].aborted).toBe(true)
    const stale = await setup().open(request())
    result.resolve(stale)
    await expect(job.promise).rejects.toMatchObject({ name: 'AbortError' })
    expect(await open(request())).not.toBe(stale)
    expect(search).toHaveBeenCalledTimes(change === 'unmount' ? 1 : 2)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  slots: [] as unknown[], cursor: 0,
  effects: [] as (() => void | (() => void))[],
  scan: vi.fn(),
}))
vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = runtime.cursor++
    if (!(index in runtime.slots)) runtime.slots[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial
    return [runtime.slots[index], (value: unknown) => {
      runtime.slots[index] = typeof value === 'function'
        ? (value as (previous: unknown) => unknown)(runtime.slots[index])
        : value
    }]
  },
  useRef: (initial: unknown) => {
    const index = runtime.cursor++
    if (!(index in runtime.slots)) runtime.slots[index] = { current: initial }
    return runtime.slots[index]
  },
  useMemo: (read: () => unknown) => read(),
  useEffect: (effect: () => void | (() => void)) => { runtime.effects.push(effect) },
}))
vi.mock('../src/lib/geocode', async importOriginal => ({
  ...await importOriginal<typeof import('../src/lib/geocode')>(),
  searchNearbyPoisMulti: runtime.scan,
}))
vi.mock('../src/lib/tripDna', async importOriginal => ({
  ...await importOriginal<typeof import('../src/lib/tripDna')>(),
  loadDnaLog: () => [], buildDnaVectorAcrossTrips: () => null,
}))

import { useCorridorCache, type CorridorCacheArgs } from '../src/pages/trip/map/useCorridorCache'
import { useRailContent } from '../src/pages/trip/map/useRailContent'
import { placeIdentity } from '../src/lib/placeIdentity'
import { NearbyIdeas } from '../src/lib/nearbyIdeas'
import { MAP_RESULT_TTL_MS, MAP_SESSION_LIMIT, MapScanBudget, MapScanContinuation } from '../src/lib/providers/mapScanBudget'
import { QuotaExhaustedError } from '../src/lib/providers/google'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const hit = { id: 'sight-a', name: 'Museum', latitude: 12.01, longitude: 77.01, kind: 'poi' as const, category: 'museum' }

function input(dayIndex = 0): CorridorCacheArgs {
  const mapScanContinuation = new MapScanContinuation()
  const cache = { map: null as CorridorCacheArgs['suggestionCache']['cache']['map'], fraction: null as CorridorCacheArgs['suggestionCache']['cache']['fraction'], halts: {} }
  return {
    trip: { id: 'trip', days: [{ id: 'a', index: 0, stops: [] }, { id: 'b', index: 1, stops: [] }], travelStyle: 'balanced', transportMode: 'car', travellers: 2, budgetPerPersonInr: 1000 } as unknown as CorridorCacheArgs['trip'],
    discoveryDay: { dayIndex, routeGeometry: null, stayBase: { lat: 12 + dayIndex, lng: 77 }, purposes: ['sight'] },
    anchors: [{ lat: 25, lng: 80 }], routeGeometry: null, scopeKm: 10,
    dayRainPct: null, dayWeatherCode: null, crewSeeds: [], dnaTick: 0,
    setPois: vi.fn(), nearbyOpts: {}, planKm: 0, wholeTripMin: 0,
    drivingPlan: { outbound: [], inbound: [], clock: { verdict: 'defer' } } as unknown as CorridorCacheArgs['drivingPlan'],
    refreshTick: 0,
    suggestionCache: {
      nearbyIdeas: new NearbyIdeas(),
      cache,
      setMapCache: vi.fn((segments, inputsHash, scopeKm, _plan, evidence) => { cache.map = { segments, inputsHash, scopeKm, ts: Date.now(), ...evidence } }),
      setFractionCache: vi.fn(), setHaltCache: vi.fn(), clearMap: vi.fn(),
      mapScanContinuation,
    },
  }
}
function render(args: CorridorCacheArgs) {
  runtime.cursor = 0
  runtime.effects = []
  const result = useCorridorCache(args)
  return { result, start: (keepBudget = false) => runtime.effects
    .map((effect, index) => keepBudget && index === 2 ? undefined : effect())
    .filter((cleanup): cleanup is () => void => typeof cleanup === 'function') }
}
async function settle() { await new Promise(resolve => setImmediate(resolve)) }

beforeEach(() => { runtime.slots = []; runtime.scan.mockReset() })

describe('day scan ownership and evidence', () => {
  it('keeps day needs through the cache, rails and alternatives without disguising them as sights', async () => {
    const args = input()
    args.discoveryDay!.purposes = ['meal', 'sight', 'overnight', 'fuel', 'stretch']
    const categories = ['food', 'hotel', 'cafe', 'museum', 'transport-hub']
    runtime.scan.mockResolvedValue(categories.map(category => ({ ...hit, id: category, category, name: category })))
    render(args).start()
    await settle()
    const pois = render(args).result.discoveryRows
    expect(runtime.scan).toHaveBeenCalledTimes(1)
    expect(args.suggestionCache.cache.map?.segments).toEqual(pois)
    expect(new Set(pois.map(p => p.segment.index)).size).toBe(5)
    const rail = useRailContent({ pois, identity: placeIdentity(args.trip), detourKmFor: () => null })
    expect(rail.seeAndDoLive.map(p => p.hit?.category)).toEqual(['museum'])
    expect(rail.needs.map(p => p.segment.purpose)).toEqual(['meal', 'overnight', 'stretch', 'fuel'])
    expect(rail.altPool.all).toHaveLength(5)
    expect(rail.altPool.byPurpose.get('overnight')?.[0].h.category).toBe('hotel')
    expect(rail.altPool.byPurpose.get('fuel')?.[0].h.category).toBe('transport-hub')
  })

  it('keeps cafés on stay days and omits unrequested fuel and overnight rows', async () => {
    const args = input()
    args.discoveryDay!.purposes = ['meal', 'sight']
    runtime.scan.mockResolvedValue(['cafe', 'food', 'hotel', 'museum', 'transport-hub']
      .map(category => ({ ...hit, id: category, category })))
    render(args).start()
    await settle()
    expect(render(args).result.discoveryRows.map(p => [p.hit?.category, p.segment.purpose])).toEqual([
      ['museum', 'sight'], ['cafe', 'meal'], ['food', 'meal'],
    ])
  })

  it('distinguishes trips with the same route and copied day ids', () => {
    const args = input()
    const original = render(args).result.mapInputsHash
    expect(render({ ...args, trip: { ...args.trip, id: 'another-trip' } }).result.mapInputsHash).not.toBe(original)
  })

  it('cancels day one and discards its late result after day two wins', async () => {
    const first = deferred<typeof hit[]>()
    const second = deferred<typeof hit[]>()
    runtime.scan.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const args = input()
    const cleanups = render(args).start()
    await settle()
    const signal: AbortSignal = runtime.scan.mock.calls[0][3].signal
    cleanups.forEach(cleanup => cleanup())
    const next = { ...args, discoveryDay: input(1).discoveryDay }
    render(next).start()
    second.resolve([{ ...hit, id: 'day-two' }])
    await settle()
    first.resolve([hit])
    await settle()
    expect(signal.aborted).toBe(true)
    expect(render(next).result.discoveryRows.map(row => row.hit?.id)).toEqual(['day-two'])
  })

  it.each([new Error('network'), new QuotaExhaustedError('textSearchPro')])('retains same-context rows and their real timestamp after %s', async error => {
    runtime.scan.mockResolvedValueOnce([hit]).mockRejectedValueOnce(error)
    const args = input()
    const cleanups = render(args).start()
    await settle()
    const fetchedAt = render(args).result.fetchedAt
    expect(fetchedAt).toBeTypeOf('number')
    cleanups.forEach(cleanup => cleanup())
    render({ ...args, refreshTick: 1 }).start()
    await settle()
    const result = render(args).result
    expect(result.discoveryRows.map(row => row.hit?.id)).toEqual([hit.id])
    expect(result.corridorSource).toBe('retained')
    expect(result.fetchedAt).toBe(fetchedAt)
    expect(result.scanFailed || result.scanQuotaOut).toBe(true)
  })

  it('does not scan an anchorless day or borrow trip anchors', async () => {
    const args = input()
    args.discoveryDay = { ...args.discoveryDay!, stayBase: null }
    render(args).start()
    await settle()
    expect(runtime.scan).not.toHaveBeenCalled()
    expect(render(args).result.discoveryStatus).toBe('needs-anchor')
    expect(render(args).result.fetchedAt).toBeNull()
  })

  it('never retains a previous day after the new day fails', async () => {
    runtime.scan.mockResolvedValueOnce([hit]).mockRejectedValueOnce(new Error('network'))
    const args = input()
    const cleanups = render(args).start()
    await settle()
    cleanups.forEach(cleanup => cleanup())
    const next = { ...args, discoveryDay: input(1).discoveryDay }
    render(next).start()
    await settle()
    expect(render(next).result).toMatchObject({ discoveryRows: [], fetchedAt: null, discoveryStatus: 'failed' })
  })

  it('keeps a completed empty scan separate from a failure', async () => {
    runtime.scan.mockResolvedValueOnce([])
    const args = input()
    render(args).start()
    await settle()
    expect(render(args).result).toMatchObject({ discoveryRows: [], discoveryStatus: 'empty', scanFailed: false })
    expect(render(args).result.fetchedAt).toBeTypeOf('number')
  })

  it('loads the recorded fetch time from cache and never substitutes its storage time', async () => {
    const args = input()
    const hash = render(args).result.mapInputsHash
    args.suggestionCache.cache.map = { segments: [], inputsHash: hash, scopeKm: 10, ts: Date.now(), fetchedAt: 1234 }
    render(args).start()
    await settle()
    expect(runtime.scan).not.toHaveBeenCalled()
    expect(render(args).result.fetchedAt).toBe(1234)
  })

  it('keeps the age unknown for cache rows without a recorded fetch time', async () => {
    const args = input()
    const hash = render(args).result.mapInputsHash
    args.suggestionCache.cache.map = { segments: [], inputsHash: hash, scopeKm: 10, ts: Date.now() }
    render(args).start()
    await settle()
    expect(render(args).result.fetchedAt).toBeNull()
  })
})

describe('Map scan quota and repeated visits', () => {
  it('does not start a fallback when the daily limit is returned', async () => {
    const resetAt = Date.now() + 60_000
    runtime.scan.mockRejectedValueOnce(new QuotaExhaustedError('textSearchPro', resetAt))
    const args = input()
    const cleanups = render(args).start()
    await settle()
    expect(render(args).result).toMatchObject({ dailyResetAt: resetAt, scanQuotaOut: true, scanFailed: false })
    cleanups.forEach(cleanup => cleanup())
    render({ ...args, refreshTick: 1 }).start()
    await settle()
    expect(runtime.scan).toHaveBeenCalledTimes(1)
  })

  it('keeps the daily reset pause when cached rows are restored after a remount', async () => {
    const args = input()
    const resetAt = Date.now() + 60_000
    args.suggestionCache.mapScanContinuation.setDailyResetAt(resetAt)
    const hash = render(args).result.mapInputsHash
    args.suggestionCache.cache.map = { segments: [{ hit } as unknown as NonNullable<typeof args.suggestionCache.cache.map>['segments'][number]], inputsHash: hash, scopeKm: 10, ts: Date.now() }
    render(args).start()
    await settle()
    expect(render(args).result).toMatchObject({ dailyResetAt: resetAt, scanQuotaOut: true })
    expect(runtime.scan).not.toHaveBeenCalled()
  })

  it('clears old day rows before a quota pause blocks the next scan', async () => {
    const args = input()
    runtime.scan.mockResolvedValueOnce([hit]).mockRejectedValueOnce(new QuotaExhaustedError('textSearchPro', Date.now() + 60_000))
    let cleanups = render(args).start()
    await settle()
    cleanups.forEach(cleanup => cleanup())
    cleanups = render({ ...args, refreshTick: 1 }).start()
    await settle()

    const nextDay = { ...args, discoveryDay: input(1).discoveryDay }
    render(nextDay).start()
    await settle()
    expect(runtime.scan).toHaveBeenCalledTimes(2)
    expect(render(nextDay).result).toMatchObject({ discoveryRows: [], discoveryStatus: 'quota' })
    expect(args.setPois).toHaveBeenLastCalledWith([])
    cleanups.forEach(cleanup => cleanup())
  })

  it('replaces a quota-stopped budget after the daily reset', async () => {
    const args = input()
    vi.useFakeTimers()
    const resetAt = Date.now() + 60_000
    const sent: number[] = []
    runtime.scan.mockImplementation(async (_, __, ___, opts) => {
      const rows = await Promise.all(Array.from({ length: 8 }, (_, id) => opts.mapBudget.request(String(id), async () => {
        sent.push(id)
        if (Date.now() < resetAt) throw new QuotaExhaustedError('textSearchPro', resetAt)
        return { id }
      }, opts.signal)))
      return rows.flatMap((row, id) => row.id != null && id < 4 ? [{ ...hit, id: `reset-pick-${id}` }] : [])
    })
    const flushAsyncWork = async () => {
      await vi.runAllTicks()
      for (let i = 0; i < 8; i++) await Promise.resolve()
    }
    try {
      const failedCleanup = render(args).start()
      await flushAsyncWork()
      expect(sent).toEqual([0, 1])
      expect(render(args).result).toMatchObject({ dailyResetAt: resetAt, scanQuotaOut: true })
      failedCleanup.forEach(cleanup => cleanup())

      render(args).start()
      await vi.advanceTimersByTimeAsync(60_000)
      const cleanups = render(args).start()
      await vi.runAllTimersAsync()
      await flushAsyncWork()
      expect(sent).toEqual([0, 1, 0, 1, 2, 3])
      expect(render(args).result).toMatchObject({ scanQuotaOut: false, canSearchMore: true })
      cleanups.forEach(cleanup => cleanup())

      runtime.slots = []
      render(args).start()
      await vi.runAllTimersAsync()
      await flushAsyncWork()
      expect(runtime.scan).toHaveBeenCalledTimes(2)
      expect(render(args).result.canSearchMore).toBe(true)
      render({ ...args, moreTick: 1 }).start(true)
      await vi.runAllTimersAsync()
      await flushAsyncWork()
      expect(sent).toEqual([0, 1, 0, 1, 2, 3, 4, 5, 6, 7])
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits for whole-trip road measurement before starting a scan', async () => {
    const args = { ...input(), discoveryDay: undefined, roadPending: true }
    render(args).start()
    await settle()
    expect(runtime.scan).not.toHaveBeenCalled()
  })

  it('reuses a complete empty whole-trip result without a fraction request', async () => {
    const args = { ...input(), discoveryDay: undefined,
      anchors: [{ lat: 12, lng: 77 }, { lat: 12.2, lng: 77.2 }] }
    const hash = render(args).result.mapInputsHash
    args.suggestionCache.cache.map = { segments: [], inputsHash: hash, scopeKm: 10, ts: Date.now() }
    args.suggestionCache.cache.fraction = { hits: [hit], inputsHash: hash, scopeKm: 10, ts: Date.now() }
    render(args).start()
    await settle()
    expect(runtime.scan).not.toHaveBeenCalled()
    expect(render(args).result.fractionPois).toEqual([hit])
  })
})

describe('adaptive Places scans', () => {
  function fakePass(hits: number, onPaid: (id: number) => void) {
    runtime.scan.mockImplementation(async (_, __, ___, opts) => {
      const budget: MapScanBudget = opts.mapBudget
      const rows = await Promise.all(Array.from({ length: 8 }, (_, id) => budget.request(String(id), async () => {
        onPaid(id)
        return { id }
      })))
      return rows.flatMap((row, id) => row.id != null && (id < hits || id >= 4)
        ? [{ ...hit, id: `option-${id}`, latitude: 12.01 + id * 0.001, name: `Test pick ${id}` }] : [])
    })
  }

  it('reuses a recent day and its unused request allowance after another day', async () => {
    const sent: number[] = []
    fakePass(4, n => sent.push(n))
    const args = input()
    const first = render(args).start()
    await settle()
    const fetchedAt = render(args).result.fetchedAt
    first.forEach(cleanup => cleanup())
    const second = render({ ...args, discoveryDay: input(1).discoveryDay }).start()
    await settle()
    second.forEach(cleanup => cleanup())
    // A different day now owns the cache that Overview reads.
    runtime.slots = []
    render(args).start()
    await settle()
    expect(runtime.scan).toHaveBeenCalledTimes(2)
    expect(sent).toEqual([0, 1, 2, 3, 0, 1, 2, 3])
    expect(render(args).result).toMatchObject({ fetchedAt, corridorSource: 'cache', canSearchMore: true })
    expect(args.suggestionCache.cache.map?.inputsHash).toBe(render(args).result.mapInputsHash)
    render({ ...args, moreTick: 1 }).start(true)
    await settle()
    expect(sent.slice(8)).toEqual([4, 5, 6, 7])
  })

  it('does not extend freshness when a day is revisited, or reuse expired requests', async () => {
    const sent: number[] = []
    fakePass(4, n => sent.push(n))
    const args = input()
    const time = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(time)
    try {
      const visit = async (day: number, minute: number) => {
        clock.mockReturnValue(time + minute * 60_000)
        const cleanup = render({ ...args, discoveryDay: input(day).discoveryDay }).start()
        await settle()
        cleanup.forEach(fn => fn())
      }
      await visit(0, 0)
      await visit(1, 2)
      await visit(0, 230)
      expect(sent).toHaveLength(8)
      expect(render(args).result.fetchedAt).toBe(time)
      await visit(1, 231)
      await visit(0, MAP_RESULT_TTL_MS / 60_000)
      expect(sent).toHaveLength(12)
    } finally { clock.mockRestore() }
  })

  it('bounds completed results, releases evicted budgets and clears the entire workspace', () => {
    const scans = new MapScanContinuation()
    const owner = {}
    const add = (key: string) => {
      const budget = scans.get(key, owner, null, () => new MapScanBudget(() => false))
      scans.complete(key, owner, key, { segments: [], inputsHash: key, ts: Date.now(), scopeKm: 10 })
      return budget
    }
    const entries = Array.from({ length: MAP_SESSION_LIMIT }, (_, n) => add(String(n)))
    scans.get('0', owner, '0', () => { throw new Error('lost warm day') })
    const next = add('other')
    expect(scans.cached('0', '0')).not.toBeNull()
    expect(scans.cached('0', 'changed')).toBeNull()
    expect(scans.cached('1', '1')).toBeNull()
    expect(entries[1].signal.aborted).toBe(true)
    scans.clear()
    expect(next.signal.aborted).toBe(true)
    expect(scans.cached('0', '0')).toBeNull()
  })

  it('refreshes one day without evicting another and rejects an old scope', async () => {
    const sent: number[] = []
    fakePass(4, n => sent.push(n))
    const args = input()
    const visit = async (day: number, refreshTick: number, scopeKm = 10) => {
      const cleanup = render({ ...args, discoveryDay: input(day).discoveryDay, refreshTick, scopeKm }).start()
      await settle()
      cleanup.forEach(fn => fn())
    }
    await visit(0, 0)
    await visit(1, 0)
    await visit(1, 1)
    await visit(0, 1)
    expect(sent).toHaveLength(12)
    await visit(0, 1, 20)
    expect(sent).toHaveLength(16)
  })

  it('shows only matching picks while a search pause blocks calls on another day', async () => {
    const sent: number[] = []
    fakePass(4, n => sent.push(n))
    const args = input()
    const cleanup = render(args).start()
    await settle()
    const original = render(args).result
    const reset = Date.now() + 60_000
    original.pauseSearch(new QuotaExhaustedError('textSearchPro', reset))
    cleanup.forEach(fn => fn())
    const nextDay = { ...args, discoveryDay: input(1).discoveryDay }
    const second = render(nextDay).start()
    await settle()
    expect(render(nextDay).result.discoveryRows).toHaveLength(0)
    second.forEach(fn => fn())
    const restored = render(args).start()
    await settle()
    const current = render(args).result
    expect(current).toMatchObject({ canSearchMore: false, dailyResetAt: reset, fetchedAt: original.fetchedAt })
    expect(current.discoveryRows).toEqual(original.discoveryRows)
    expect(sent).toHaveLength(4)
    restored.forEach(fn => fn())
  })

  it('does not infer a daily time or spend more calls for an undated provider limit', async () => {
    const args = input()
    runtime.scan.mockRejectedValueOnce(new QuotaExhaustedError('textSearchPro'))
    const first = render(args).start()
    await settle()
    first.forEach(fn => fn())
    runtime.slots = []
    const next = { ...args, discoveryDay: input(1).discoveryDay }
    render(next).start()
    await settle()
    expect(runtime.scan).toHaveBeenCalledTimes(1)
    expect(render(next).result).toMatchObject({ dailyResetAt: null, corridorQuotaOut: true, discoveryStatus: 'quota' })
  })

  it('stops after four requests when there are enough distinct picks', async () => {
    const sent: number[] = []
    fakePass(4, n => sent.push(n))
    const args = input()
    render(args).start()
    await settle()
    expect(sent).toEqual([0, 1, 2, 3])
    expect(render(args).result.canSearchMore).toBe(true)
  })

  it('spends only the remaining four when the user asks for more', async () => {
    const sent: number[] = []
    fakePass(4, n => sent.push(n))
    const args = input()
    const cleanups = render(args).start()
    await settle()
    expect(render(args).result.canSearchMore).toBe(true)
    // The click changes only the scan effect, not the provider scope.
    cleanups.at(-1)?.()
    render({ ...args, moreTick: 1 }).start(true)
    await settle()
    expect(sent).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(render(args).result.canSearchMore).toBe(false)
  })

  it('keeps the unused four-call expansion after the Map tab remounts', async () => {
    const sent: number[] = []
    fakePass(4, n => sent.push(n))
    const args = input()
    args.refreshTick = 1
    const cleanups = render(args).start()
    await settle()
    expect(sent).toEqual([0, 1, 2, 3])
    cleanups.forEach(cleanup => cleanup())

    // MapTab unmounts between trip workspace tabs. The workspace suggestion
    // cache and its completed scan budget remain mounted.
    runtime.slots = []
    args.refreshTick = 0
    render(args).start()
    await settle()
    expect(render(args).result.canSearchMore).toBe(true)
    expect(runtime.scan).toHaveBeenCalledTimes(1)

    render({ ...args, moreTick: 1 }).start(true)
    await settle()
    expect(sent).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(render(args).result.canSearchMore).toBe(false)
  })

  it('cancels queued paid calls when an expanded scan is interrupted', async () => {
    const continuation = new MapScanContinuation()
    const owner = {}
    const key = 'trip-map-search'
    const budget = continuation.get(key, owner, null, () => new MapScanBudget(() => false, undefined, 4))
    await Promise.all(Array.from({ length: 8 }, (_, id) => budget.request(String(id), async () => ({ id }))))
    continuation.complete(key, owner, 'completed-inputs')
    expect(budget.canExpand()).toBe(true)
    expect(budget.expand()).toBe(true)
    expect(budget.isComplete).toBe(false)

    const started: number[] = []
    const expansion = Promise.allSettled(Array.from({ length: 4 }, (_, offset) => {
      const id = offset + 4
      return budget.request(String(id), () => new Promise<Record<string, unknown>>((resolve, reject) => {
        started.push(id)
        budget.signal.addEventListener('abort', () => reject(new DOMException('Scan cancelled', 'AbortError')), { once: true })
      }), budget.signal)
    }))
    await settle()
    expect(started).toHaveLength(2)

    continuation.release(key, owner)
    await expansion
    expect(budget.signal.aborted).toBe(true)
    expect(started).toHaveLength(2)
    const replacement = continuation.get(key, {}, 'completed-inputs', () => new MapScanBudget(() => false, undefined, 4))
    expect(replacement).not.toBe(budget)
    expect(replacement.canExpand()).toBe(false)
    expect(started).toHaveLength(2)
  })

  it('automatically extends a sparse result without sending the first four again', async () => {
    const sent: number[] = []
    fakePass(1, n => sent.push(n))
    const args = input()
    render(args).start()
    await settle()
    expect(sent).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(render(args).result).toMatchObject({ canSearchMore: false, scanFailed: false })
  })
})

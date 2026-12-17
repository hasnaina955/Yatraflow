import type { SegmentHit, DrivingPlanDay } from '../ridePlan'
import type { DiscoveryCoverage } from './hits'

// One shared budget for all Places requests in one Map scan.
export const MAP_SCAN_FIRST_PASS = 4
export const MAP_SCAN_CALL_LIMIT = 8
export const MAP_SCAN_CONCURRENCY = 2
export const DEFERRED_MAP_RESPONSE: Record<string, unknown> = Object.freeze({})

export class MapScanBudget {
  private readonly requests = new Map<string, Promise<Record<string, unknown>>>()
  private readonly queue: (() => void)[] = []
  private active = 0
  private stopped: { error: unknown } | null = null
  private readonly controller = new AbortController()
  readonly signal: AbortSignal
  private completed = false

  private deferred = false
  private failed = false

  constructor(
    private readonly isQuotaError: (error: unknown) => boolean,
    signal?: AbortSignal,
    private limit: typeof MAP_SCAN_FIRST_PASS | typeof MAP_SCAN_CALL_LIMIT = MAP_SCAN_CALL_LIMIT,
  ) {
    this.signal = this.controller.signal
    if (signal?.aborted) this.controller.abort(signal.reason)
    else signal?.addEventListener('abort', () => this.controller.abort(signal.reason), { once: true })
  }

  get isComplete() { return this.completed }

  complete() { this.completed = true }

  canExpand() {
    return this.deferred && !this.failed && !this.stopped && !this.signal?.aborted && this.limit === MAP_SCAN_FIRST_PASS
  }

  /** Prevent queued work from starting when a workspace cache is discarded. */
  abort() {
    this.controller.abort()
    this.stopped ??= { error: new DOMException('Scan cancelled', 'AbortError') }
    this.queue.splice(0).forEach(run => run())
  }

  expand() {
    if (!this.canExpand()) return false
    this.limit = MAP_SCAN_CALL_LIMIT
    this.completed = false
    return true
  }

  request(key: string, send: () => Promise<Record<string, unknown>>, signal?: AbortSignal) {
    const existing = this.requests.get(key)
    if (existing) return existing
    if (this.stopped) return Promise.reject(this.stopped.error)
    if (this.requests.size >= this.limit) {
      this.deferred = true
      return Promise.resolve(DEFERRED_MAP_RESPONSE)
    }
    const result = new Promise<Record<string, unknown>>((resolve, reject) => {
      this.queue.push(() => {
        if (this.stopped) { reject(this.stopped.error); return }
        if (signal?.aborted) { reject(new DOMException('Scan cancelled', 'AbortError')); return }
        this.active++
        void Promise.resolve().then(send).then(resolve, (error: unknown) => {
          this.failed = true
          if (this.isQuotaError(error)) this.stopped ??= { error }
          reject(error)
        }).finally(() => { this.active--; this.pump() })
      })
    })
    this.requests.set(key, result)
    this.pump()
    return result
  }

  private pump() {
    while (this.queue.length && this.active < MAP_SCAN_CONCURRENCY) this.queue.shift()?.()
  }
}

// Keep only the latest view in storage. The extra day results and request
// promises live together in this workspace and expire on the original clock.
export const MAP_RESULT_TTL_MS = 4 * 60 * 60 * 1000
export const MAP_SESSION_LIMIT = 6

export interface MapResult {
  segments: SegmentHit[]
  plan?: DrivingPlanDay[]
  inputsHash: string
  scopeKm: number
  ts: number
  fetchedAt?: number | null
  coverage?: DiscoveryCoverage
}

interface ScanEntry {
  owner: object
  budget: MapScanBudget
  completedHash: string | null
  result?: MapResult
}

export function currentMapResult(result: MapResult | null | undefined, now = Date.now()) {
  return result && result.ts <= now && now - result.ts < MAP_RESULT_TTL_MS ? result : null
}

export class MapScanContinuation {
  private readonly scans = new Map<string, ScanEntry>()
  private dailyResetAt: number | null = null
  private pausedWithoutReset = false

  cached(key: string, hash: string) {
    const result = currentMapResult(this.scans.get(key)?.result)
    return result?.inputsHash === hash ? result : null
  }

  get(key: string, owner: object, resumeHash: string | null, create: () => MapScanBudget) {
    const entry = this.scans.get(key)
    const live = entry && (!entry.result || currentMapResult(entry.result))
    if (live && (entry.owner === owner || (resumeHash != null && entry.completedHash === resumeHash))) {
      entry.owner = owner
      this.scans.delete(key)
      this.scans.set(key, entry)
      return entry.budget
    }
    this.discard(key)
    if (this.scans.size >= MAP_SESSION_LIMIT) {
      const oldest = this.scans.keys().next().value
      if (oldest !== undefined) this.discard(oldest)
    }
    const budget = create()
    this.scans.set(key, { budget, owner, completedHash: null })
    return budget
  }

  complete(key: string, owner: object, inputsHash: string, result?: MapResult) {
    const entry = this.scans.get(key)
    if (entry?.owner !== owner) return
    entry.completedHash = inputsHash
    entry.result = result
    entry.budget.complete()
  }

  release(key: string, owner: object) {
    const entry = this.scans.get(key)
    if (entry?.owner === owner && !entry.budget.isComplete) this.discard(key)
  }

  setDailyResetAt(resetAt: number | null) {
    this.dailyResetAt = resetAt
    this.pausedWithoutReset = false
  }

  pauseSearch(resetAt: number | null) {
    this.pausedWithoutReset = resetAt == null
    this.dailyResetAt = resetAt
  }

  searchPaused() { return this.pausedWithoutReset || this.getDailyResetAt() != null }

  getDailyResetAt(now = Date.now()) {
    if (this.dailyResetAt != null && this.dailyResetAt <= now) this.dailyResetAt = null
    return this.dailyResetAt
  }

  discard(key: string) {
    this.scans.get(key)?.budget.abort()
    this.scans.delete(key)
  }

  clear() {
    for (const key of this.scans.keys()) this.discard(key)
  }
}

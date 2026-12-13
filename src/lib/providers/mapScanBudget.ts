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

/** One completed scan can survive a Map tab remount inside the trip workspace. */
export class MapScanContinuation {
  private current: { key: string; budget: MapScanBudget; owner: object; completedHash: string | null } | null = null
  private dailyResetAt: number | null = null

  get(key: string, owner: object, resumeHash: string | null, create: () => MapScanBudget) {
    const current = this.current
    if (current?.key === key && current.owner === owner) return current.budget
    if (current?.key === key && resumeHash != null && current.completedHash === resumeHash) {
      current.owner = owner
      return current.budget
    }
    this.clear()
    const budget = create()
    this.current = { key, budget, owner, completedHash: null }
    return budget
  }

  complete(key: string, owner: object, inputsHash: string) {
    const current = this.current
    if (current?.key !== key || current.owner !== owner) return
    current.completedHash = inputsHash
    current.budget.complete()
  }

  release(key: string, owner: object) {
    if (this.current?.key !== key || this.current.owner !== owner || this.current.budget.isComplete) return
    this.clear()
  }

  setDailyResetAt(resetAt: number | null) { this.dailyResetAt = resetAt }

  getDailyResetAt(now = Date.now()) {
    if (this.dailyResetAt != null && this.dailyResetAt <= now) this.dailyResetAt = null
    return this.dailyResetAt
  }

  clear() {
    this.current?.budget.abort()
    this.current = null
  }
}

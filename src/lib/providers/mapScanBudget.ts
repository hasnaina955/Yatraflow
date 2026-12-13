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

  private deferred = false
  private failed = false

  constructor(
    private readonly isQuotaError: (error: unknown) => boolean,
    readonly signal?: AbortSignal,
    private limit: typeof MAP_SCAN_FIRST_PASS | typeof MAP_SCAN_CALL_LIMIT = MAP_SCAN_CALL_LIMIT,
  ) {}

  canExpand() {
    return this.deferred && !this.failed && !this.stopped && !this.signal?.aborted && this.limit === MAP_SCAN_FIRST_PASS
  }

  expand() {
    if (!this.canExpand()) return false
    this.limit = MAP_SCAN_CALL_LIMIT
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

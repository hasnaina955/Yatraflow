import { isSupabaseConfigured, supabase } from '../supabase'
import { Capacitor } from '@capacitor/core'
import { reserveLocalQuota, type QuotaSku } from './quota'

export const MAX_RETRY_AFTER_MS = 5000
export const DEFAULT_RETRY_AFTER_MS = 1000

/** Thrown when Google upstream returns HTTP 429 (distinct from connectivity and quota caps). */
export class UpstreamRateLimitError extends Error {
  readonly status = 429
  readonly sku: QuotaSku
  readonly retryAfterMs: number
  constructor(sku: QuotaSku, retryAfterMs: number) {
    super(`Google Maps rate limit reached for ${sku}. Retry after ${retryAfterMs}ms.`)
    this.name = 'UpstreamRateLimitError'
    this.sku = sku
    this.retryAfterMs = retryAfterMs
  }
}

export function fixtureGoogleKey(): string {
  return import.meta.env.MODE === 'test' ? (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim() : ''
}

export function googleMapsProxyEnabled(): boolean {
  return import.meta.env.VITE_GOOGLE_MAPS_PROXY === 'on' && isSupabaseConfigured &&
    typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && !Capacitor.isNativePlatform()
}

// A refused account stays paused across Map remounts without consuming more
// proxy requests. Keep only the last account, never the token.
let dailyRefusal: { accountId: string; resetAt: number } | null = null
let upstreamCooldownUntil = 0

interface BufferedResponse {
  status: number
  statusText: string
  headers: [string, string][]
  bodyText: string
}

interface InFlightProxyEntry {
  controller: AbortController
  subscribers: number
  promise: Promise<BufferedResponse>
}

const inFlightProxyRequests = new Map<string, InFlightProxyEntry>()

export function nextMapsDailyReset(now = Date.now()): number {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
}

export function parseRetryAfterMs(bodyRetryAfterMs?: unknown, headerValue?: string | null): number {
  if (typeof bodyRetryAfterMs === 'number' && Number.isFinite(bodyRetryAfterMs) && bodyRetryAfterMs >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, Math.round(bodyRetryAfterMs)))
  }
  if (typeof headerValue === 'string' && headerValue.trim()) {
    const trimmed = headerValue.trim()
    let ms = Number.NaN
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      ms = Math.round(Number(trimmed) * 1000)
    } else {
      const at = Date.parse(trimmed)
      if (Number.isFinite(at)) ms = Math.max(0, at - Date.now())
    }
    if (Number.isFinite(ms)) return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, ms))
  }
  return DEFAULT_RETRY_AFTER_MS
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('The request was aborted.', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function bufferResponse(response: Response): Promise<BufferedResponse> {
  const status = response.status
  const statusText = response.statusText ?? ''
  const headers: [string, string][] = response.headers && typeof response.headers.entries === 'function'
    ? Array.from(response.headers.entries())
    : []
  let bodyText = ''
  if (typeof response.clone === 'function' && typeof response.text === 'function') {
    bodyText = await response.clone().text().catch(() => '')
  } else if (typeof response.json === 'function') {
    const jsonVal = await response.json().catch(() => null)
    bodyText = jsonVal == null ? '' : JSON.stringify(jsonVal)
  }
  return { status, statusText, headers, bodyText }
}

function hydrateResponse(buffered: BufferedResponse): Response {
  const nullBody = buffered.status === 204 || buffered.status === 304
  return new Response(nullBody ? null : buffered.bodyText, {
    status: buffered.status,
    statusText: buffered.statusText,
    headers: buffered.headers,
  })
}

function combineRequestSignal(signal: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(14000)
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal
}

async function read429Payload(response: Response): Promise<Record<string, unknown> | null> {
  if (typeof response.clone === 'function') {
    return response.clone().json().catch(() => null)
  }
  if (typeof response.json === 'function') {
    return response.json().catch(() => null)
  }
  return null
}

export function recordUpstreamCooldown(retryAfterMs: number): void {
  const bounded = Math.min(MAX_RETRY_AFTER_MS, Math.max(0, Math.round(retryAfterMs)))
  if (bounded > 0) {
    upstreamCooldownUntil = Math.max(upstreamCooldownUntil, Date.now() + bounded)
  }
}

// Preserve immediate dispatch on the normal path. Only an active throttle needs a timer.
export function waitForUpstreamCooldown(signal?: AbortSignal): Promise<void> | undefined {
  signal?.throwIfAborted()
  const cooldownMs = Math.min(MAX_RETRY_AFTER_MS, upstreamCooldownUntil - Date.now())
  if (cooldownMs > 0) return sleepWithSignal(cooldownMs, signal).then(() => signal?.throwIfAborted())
}

type ProxyOperation = 'route' | 'text' | 'nearby' | 'autocomplete' | 'detail'

function proxySku(op: ProxyOperation): QuotaSku {
  switch (op) {
    case 'route': return 'routes'
    case 'text': return 'textSearchPro'
    case 'nearby': return 'nearbySearch'
    case 'autocomplete': return 'autocomplete'
    case 'detail': return 'placeDetails'
  }
}

// One paid request may have several subscribers. Only the shared transport
// owns a slot. The last available slot can serve duplicate subscribers too.
async function executeProxyRequest(
  op: ProxyOperation,
  request: unknown,
  token: string,
  accountId: string | undefined,
  sharedSignal: AbortSignal,
): Promise<BufferedResponse> {
  const slot = reserveLocalQuota(proxySku(op))
  if (!slot) return bufferResponse(Response.json({ code: 'MAPS_LOCAL_QUOTA_LIMIT' }, { status: 429 }))
  try {
    const result = await sendProxyRequest(op, request, token, accountId, sharedSignal)
    if (!sharedSignal.aborted && result.status >= 200 && result.status < 300) slot.commit()
    return result
  } finally {
    slot.release()
  }
}

async function sendProxyRequest(
  op: string,
  request: unknown,
  token: string,
  accountId: string | undefined,
  sharedSignal: AbortSignal,
): Promise<BufferedResponse> {
  await waitForUpstreamCooldown(sharedSignal)

  const response = await fetch('/api/google-maps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, request }),
    signal: combineRequestSignal(sharedSignal),
  })

  if (response.status === 429) {
    const payload = await read429Payload(response)
    if (accountId && payload?.code === 'MAPS_USER_DAILY_LIMIT') {
      dailyRefusal = {
        accountId,
        resetAt: typeof payload.resetAt === 'number' ? payload.resetAt : nextMapsDailyReset(),
      }
    } else if (payload?.code === 'MAPS_UPSTREAM_RATE_LIMIT') {
      const retryAfterMs = parseRetryAfterMs(payload.retryAfterMs, response.headers?.get?.('retry-after'))
      recordUpstreamCooldown(retryAfterMs)
    }
  }
  return bufferResponse(response)
}

export async function requestGoogleMaps(op: ProxyOperation, request: unknown, signal?: AbortSignal): Promise<Response> {
  signal?.throwIfAborted()
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const accountId = data.session?.user?.id
  if (!token) return new Response(null, { status: 401 })
  signal?.throwIfAborted()
  if (accountId && dailyRefusal?.accountId === accountId && dailyRefusal.resetAt > Date.now()) {
    return Response.json({ code: 'MAPS_USER_DAILY_LIMIT', resetAt: dailyRefusal.resetAt }, { status: 429 })
  }

  const ownerKey = accountId || token
  const dedupKey = JSON.stringify([ownerKey, op, request ?? null])
  let entry = inFlightProxyRequests.get(dedupKey)
  if (!entry) {
    const controller = new AbortController()
    const created: InFlightProxyEntry = {
      controller,
      subscribers: 0,
      promise: Promise.resolve({ status: 500, statusText: '', headers: [], bodyText: '' }),
    }
    created.promise = executeProxyRequest(op, request, token, accountId, controller.signal).finally(() => {
      if (inFlightProxyRequests.get(dedupKey) === created) inFlightProxyRequests.delete(dedupKey)
    })
    inFlightProxyRequests.set(dedupKey, created)
    entry = created
  }

  entry.subscribers++
  let detached = false
  const detach = () => {
    if (detached) return
    detached = true
    entry.subscribers = Math.max(0, entry.subscribers - 1)
    if (entry.subscribers === 0) {
      if (inFlightProxyRequests.get(dedupKey) === entry) inFlightProxyRequests.delete(dedupKey)
      if (!entry.controller.signal.aborted) entry.controller.abort()
    }
  }

  return new Promise<Response>((resolve, reject) => {
    const onAbort = () => {
      detach()
      reject(new DOMException('The request was aborted.', 'AbortError'))
    }
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    entry.promise.then(
      buffered => {
        signal?.removeEventListener('abort', onAbort)
        detach()
        if (signal?.aborted) {
          reject(new DOMException('The request was aborted.', 'AbortError'))
          return
        }
        resolve(hydrateResponse(buffered))
      },
      err => {
        signal?.removeEventListener('abort', onAbort)
        detach()
        reject(err)
      },
    )
  })
}

export function resetGoogleMapsTransportForTests(): void {
  dailyRefusal = null
  upstreamCooldownUntil = 0
  for (const entry of inFlightProxyRequests.values()) {
    if (!entry.controller.signal.aborted) entry.controller.abort()
  }
  inFlightProxyRequests.clear()
}

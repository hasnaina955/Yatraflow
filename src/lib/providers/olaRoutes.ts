// ============ Ola Maps routing provider (#791) ============
// Client transport for the server-side /api/ola-routes proxy. The proxy holds
// the Ola API key, checks sign-in and account verification, reserves quota
// under the shared `ola_routes` SKU, decodes overview_polyline and splits it
// per leg, returning only { km, min, coords } per leg.
import { Capacitor } from '@capacitor/core'
import { isSupabaseConfigured, supabase } from '../supabase'
import {
  nextMapsDailyReset,
  parseRetryAfterMs,
  recordUpstreamCooldown,
  UpstreamRateLimitError,
  waitForUpstreamCooldown,
} from './googleMapsTransport'
import { requestSignal } from './requestSignal'

export { UpstreamRateLimitError }

export function olaRoutesEnabled(): boolean {
  return import.meta.env.VITE_OLA_ROUTES === 'on' && isSupabaseConfigured &&
    typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && !Capacitor.isNativePlatform()
}

export interface RoadLegResult {
  km: number
  min: number
  /** road geometry [lng, lat][] for this leg only */
  coords: [number, number][]
}

export interface CorridorResult {
  legs: RoadLegResult[]
}

export class OlaRoutesHttpError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`ola-routes → HTTP ${status}`)
    this.name = 'OlaRoutesHttpError'
    this.status = status
  }
}

export class OlaRoutesRefusalError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OlaRoutesRefusalError'
  }
}

export class OlaQuotaExhaustedError extends Error {
  readonly code?: string
  readonly resetAt?: number
  constructor(meta?: { code?: string; resetAt?: number }) {
    super('Ola Maps route quota reached. Falling back to estimates')
    this.name = 'OlaQuotaExhaustedError'
    this.code = meta?.code
    this.resetAt = meta?.resetAt
  }
}

/** Proxy calls are never split after a refusal so one outage cannot multiply quota spend. */
export function olaRouteFailureIsSplittable(): boolean {
  return false
}

// Keep only the last refused account ID (never the token) so remounts stay paused.
let dailyRefusal: { accountId: string; resetAt: number } | null = null

export function resetOlaRoutesTransportForTests(): void {
  dailyRefusal = null
}

function validCoordPair(pair: unknown): pair is [number, number] {
  return Array.isArray(pair) && pair.length === 2 &&
    typeof pair[0] === 'number' && Number.isFinite(pair[0]) &&
    typeof pair[1] === 'number' && Number.isFinite(pair[1])
}

/**
 * Request road legs from /api/ola-routes for origin -> ...via -> destination.
 * Returns one leg per consecutive pair. Throws typed errors on any failure so
 * src/lib/routing.ts can classify and degrade to labelled estimates.
 */
export async function olaRoute(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  via: { lat: number; lng: number }[] = [],
  signal?: AbortSignal,
): Promise<CorridorResult> {
  if (!olaRoutesEnabled()) throw new Error('ola-routes: disabled')
  signal?.throwIfAborted()
  const { data: sessionData } = await supabase.auth.getSession()
  const token = sessionData.session?.access_token
  const accountId = sessionData.session?.user?.id
  if (!token) throw new OlaRoutesHttpError(401)
  signal?.throwIfAborted()

  if (accountId && dailyRefusal?.accountId === accountId && dailyRefusal.resetAt > Date.now()) {
    throw new OlaQuotaExhaustedError({ code: 'MAPS_USER_DAILY_LIMIT', resetAt: dailyRefusal.resetAt })
  }

  const cooldown = waitForUpstreamCooldown(signal)
  if (cooldown) await cooldown

  const res = await fetch('/api/ola-routes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      origin: { lat: a.lat, lng: a.lng },
      destination: { lat: b.lat, lng: b.lng },
      ...(via.length ? { waypoints: via.map(p => ({ lat: p.lat, lng: p.lng })) } : {}),
    }),
    signal: requestSignal(signal, 14000),
  })

  if (res.status === 429) {
    const details = await (typeof res.clone === 'function' ? res.clone().json() : res.json()).catch(() => null) as Record<string, unknown> | null
    if (details?.code === 'MAPS_UPSTREAM_RATE_LIMIT') {
      const retryAfterMs = parseRetryAfterMs(details.retryAfterMs, res.headers?.get?.('retry-after'))
      recordUpstreamCooldown(retryAfterMs)
      throw new UpstreamRateLimitError('routes', retryAfterMs)
    }
    const code = typeof details?.code === 'string' ? details.code : undefined
    const resetAt = typeof details?.resetAt === 'number' && Number.isFinite(details.resetAt)
      ? details.resetAt
      : code === 'MAPS_USER_DAILY_LIMIT' ? nextMapsDailyReset() : undefined
    if (accountId && code === 'MAPS_USER_DAILY_LIMIT' && resetAt != null) {
      dailyRefusal = { accountId, resetAt }
    }
    throw new OlaQuotaExhaustedError({ code, resetAt })
  }

  if (!res.ok) throw new OlaRoutesHttpError(res.status)
  signal?.throwIfAborted()
  const payload = (await res.json().catch(() => null)) as { legs?: unknown } | null
  signal?.throwIfAborted()

  const expectedLegs = via.length + 1
  if (!payload || !Array.isArray(payload.legs) || payload.legs.length !== expectedLegs) {
    throw new OlaRoutesRefusalError('ola-routes: malformed leg count')
  }

  const legs: RoadLegResult[] = []
  for (const raw of payload.legs) {
    if (!raw || typeof raw !== 'object') throw new OlaRoutesRefusalError('ola-routes: malformed leg')
    const rec = raw as Record<string, unknown>
    const km = rec.km
    const min = rec.min
    const coords = rec.coords
    if (typeof km !== 'number' || !Number.isFinite(km) || km < 0) {
      throw new OlaRoutesRefusalError('ola-routes: malformed leg distance')
    }
    if (typeof min !== 'number' || !Number.isFinite(min) || min < 0) {
      throw new OlaRoutesRefusalError('ola-routes: malformed leg duration')
    }
    if (!Array.isArray(coords) || coords.length < 2 || !coords.every(validCoordPair) ||
        coords.some(([lng, lat]) => Math.abs(lng) > 180 || Math.abs(lat) > 90) ||
        (km > 0 && coords.every(([lng, lat]) => lng === coords[0][0] && lat === coords[0][1]))) {
      throw new OlaRoutesRefusalError('ola-routes: malformed leg geometry')
    }
    legs.push({ km, min, coords })
  }

  return { legs }
}

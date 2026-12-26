// ============ Google Routes API provider (issue #6) ============
// The only source for leg road distances/times (#791 removed the public OSRM
// demo fallback). computeRoutes returns India-tuned road geometry + polyline
// (the same [lng, lat][] shape the rest of the app already draws), so the map
// and the distance numbers come from the same provider.
//
// Every entry point throws on failure — the routing facade (src/lib/routing.ts)
// catches and degrades to the engine's labelled estimate. The Phase-B quota
// guard (quota.ts) gates each call BEFORE it goes out, so the app drops to
// estimates long before paid events can fire.
import { reserveLocalQuota, reserveSharedQuota, type QuotaSku } from './quota'
import { decodePolyline } from './polyline'
import { requestSignal } from './requestSignal'
import {
  fixtureGoogleKey,
  googleMapsProxyEnabled,
  parseRetryAfterMs,
  recordUpstreamCooldown,
  requestGoogleMaps,
  UpstreamRateLimitError,
  waitForUpstreamCooldown,
} from './googleMapsTransport'

export { UpstreamRateLimitError }

const ROUTES = 'https://routes.googleapis.com/directions/v2:computeRoutes'

export function routesEnabled(): boolean {
  return googleMapsProxyEnabled() || fixtureGoogleKey().length > 0
}

/**
 * Maps an engine transport mode to a Google Routes travelMode. Every mode is
 * DRIVE. Routes accepts DRIVE, BICYCLE, WALK, TWO_WHEELER and TRANSIT. BUS, TRAIN
 * and FLYING answer HTTP 400. A 400 makes the app retry each leg, and each retry
 * spends a shared quota unit. TWO_WHEELER is billed as Enterprise. DRIVE matches
 * the driving geometry the rest of the app draws.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- every mode is DRIVE; the parameter keeps one call shape
export function travelModeFor(mode: string | undefined): string {
  return 'DRIVE'
}

export interface RouteResult {
  /** road distance in km */
  km: number
  /** drive time in minutes */
  min: number
  /** decoded polyline as [lng, lat][] (OSRM-compatible) */
  coords: [number, number][]
}

interface RoutesResponse {
  routes?: Array<{
    distanceMeters?: number
    duration?: string // ISO 8601 duration, e.g. "1234s"
    polyline?: { encodedPolyline?: string }
    /** present when intermediates are requested: one leg per waypoint pair */
    legs?: Array<{
      distanceMeters?: number
      duration?: string
      polyline?: { encodedPolyline?: string }
    }>
  }>
}

/** Per-leg slice of a corridor (intermediates) measurement. */
export interface RoadLegResult {
  km: number
  min: number
  /** road geometry [lng, lat][] for this leg only */
  coords: [number, number][]
}

/** Corridor result: legs aligned with the requested waypoint pairs. */
export interface CorridorResult {
  legs: RoadLegResult[]
}

// The codec lives in ./polyline. It re-exports decodePolyline, so existing imports keep working.
export { decodePolyline }

/**
 * Road route between two points via Google Routes API computeRoutes.
 * Throws on any failure (quota, network, non-OK) so the facade can fall back.
 * `via` waypoints (at most 12 total points, the Essentials tier cap) make this a
 * corridor measurement: ONE quota event covers the whole chain (#polylines).
 * The returned per-leg split is aligned with the requested legs.
 * `signal` is the caller's cancellation; it is combined with the request
 * timeout, so an abandoned caller stops the fetch instead of only ignoring it.
 */
export async function googleRoute(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  travelMode: string,
  via: { lat: number; lng: number }[] = [],
  signal?: AbortSignal,
): Promise<CorridorResult | RouteResult> {
  const sku: QuotaSku = 'routes'
  if (!routesEnabled()) throw new Error('routes: no Google key configured')
  if (signal?.aborted) throw new DOMException('routes: caller aborted', 'AbortError')
  const proxy = googleMapsProxyEnabled()
  const reservation = proxy ? null : reserveLocalQuota(sku)
  if (!proxy && !reservation) throw new QuotaExhaustedError(sku)
  try {
    // The server reserves quota atomically. The RPC below remains for mocked tests.
    if (!proxy && !(await reserveSharedQuota(sku, signal))) throw new QuotaExhaustedError(sku)
    const body = {
      origin: { location: { latLng: { latitude: a.lat, longitude: a.lng } } },
      destination: { location: { latLng: { latitude: b.lat, longitude: b.lng } } },
      ...(via.length ? { intermediates: via.map(p => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } })) } : {}),
      travelMode: travelModeFor(travelMode),
      routingPreference: 'TRAFFIC_UNAWARE',
      units: 'METRIC',
    }
    const sendDirect = () => fetch(ROUTES, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': fixtureGoogleKey(),
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs',
      },
      body: JSON.stringify(body),
      signal: requestSignal(signal),
    })
    const cooldown = !proxy && waitForUpstreamCooldown(signal)
    if (cooldown) await cooldown
    const res = proxy
      ? await requestGoogleMaps('route', body, signal)
      : await sendDirect()
    if (!proxy && res.status === 429 && res.headers?.has?.('retry-after')) {
      const retryAfterMs = parseRetryAfterMs(undefined, res.headers.get('retry-after'))
      recordUpstreamCooldown(retryAfterMs)
      throw new UpstreamRateLimitError(sku, retryAfterMs)
    }
    if (res.status === 429 && proxy) {
      const details = typeof res.clone === 'function'
        ? await res.clone().json().catch(() => null)
        : await res.json().catch(() => null)
      if (details?.code === 'MAPS_UPSTREAM_RATE_LIMIT') {
        const retryAfterMs = parseRetryAfterMs(details.retryAfterMs, res.headers?.get?.('retry-after'))
        throw new UpstreamRateLimitError(sku, retryAfterMs)
      }
      const code = typeof details?.code === 'string' ? details.code : undefined
      const resetAt = typeof details?.resetAt === 'number' && Number.isFinite(details.resetAt) ? details.resetAt : undefined
      throw new QuotaExhaustedError(sku, { code, resetAt })
    }
    if (!res.ok) throw new RoutesHttpError(res.status)
    if (signal?.aborted) throw new DOMException('routes: caller aborted', 'AbortError')
    const data = (await res.json()) as RoutesResponse
    if (signal?.aborted) throw new DOMException('routes: caller aborted', 'AbortError')
    reservation?.commit() // count only once a request actually went out
  const r = data.routes?.[0]
  if (!r || typeof r.distanceMeters !== 'number' || !r.duration) {
    throw new RoutesRefusalError('routes: empty/malformed response')
  }
  const seconds = parseIsoDuration(r.duration)
  const coords = r.polyline?.encodedPolyline ? decodePolyline(r.polyline.encodedPolyline) : []
  // Corridor shape: prefer validated per-leg polylines when every leg carries
  // one; otherwise project waypoints monotonically onto overview polyline
  // segments (#187, #1381).
  if (via.length) {
    const points = [a, ...via, b]
    const legs = r.legs ?? []
    const ok = legs.length === points.length - 1 && legs.every(l => typeof l.distanceMeters === 'number' && typeof l.duration === 'string')
    if (!ok) {
      throw new RoutesRefusalError('routes: corridor response missing per-leg data')
    }
    const perLeg = tryPerLegPolylines(legs, points)
    if (perLeg) {
      return {
        legs: legs.map((leg, i) => ({
          km: leg.distanceMeters! / 1000,
          min: parseIsoDuration(leg.duration!) / 60,
          coords: perLeg[i],
        })),
      }
    }
    if (coords.length < 2) {
      throw new RoutesRefusalError('routes: corridor response missing per-leg data')
    }
    const sliced = sliceOverviewBySegments(coords, points, legs)
    return {
      legs: legs.map((leg, i) => ({
        km: leg.distanceMeters! / 1000,
        min: parseIsoDuration(leg.duration!) / 60,
        coords: sliced[i],
      })),
    }
  }
  return { km: r.distanceMeters / 1000, min: seconds / 60, coords }
  } finally {
    reservation?.release()
  }
}

/** The server answered with a non-OK status. */
export class RoutesHttpError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`routes → HTTP ${status}`)
    this.name = 'RoutesHttpError'
    this.status = status
  }
}

/**
 * Google answered, but the answer cannot be used as asked. Examples: a
 * mismatched leg count, a waypoint off the returned polyline, a degenerate
 * split. Per-leg calls can fix this. They cannot fix a transport, auth or quota
 * failure. The facade classifies on this type, never on message text.
 */
export class RoutesRefusalError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RoutesRefusalError'
  }
}

/**
 * Can asking Google again, one leg at a time, plausibly fix this failure?
 * Allowlist: only a refusal of the response shape, or an HTTP 400 (the request
 * itself was wrong, for example too many intermediates). A rejected fetch,
 * 401/403/429, a 5xx, a quota-guard refusal and an abort all mean "Google is not
 * reachable or not allowed", so fourteen more requests would only fail fourteen
 * more times.
 */
export function routeFailureIsSplittable(err: unknown): boolean {
  if (googleMapsProxyEnabled()) return false
  if (err instanceof RoutesRefusalError) return true
  return err instanceof RoutesHttpError && err.status === 400
}

/** Thrown when the Phase-B soft cap or proxy quota says no more Routes events. */
export class QuotaExhaustedError extends Error {
  readonly code?: string
  readonly resetAt?: number
  constructor(sku: QuotaSku, meta?: { code?: string; resetAt?: number }) {
    super(`Google Routes quota soft-cap reached for ${sku}. Falling back to estimates`)
    this.name = 'QuotaExhaustedError'
    this.code = meta?.code
    this.resetAt = meta?.resetAt
  }
}

/** Parse an ISO 8601 duration ("1234s", "PT1H2M3S") into seconds. */
function parseIsoDuration(s: string): number {
  if (/^\d+s$/.test(s)) return Number(s.slice(0, -1))
  const m = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(s)
  if (!m) return Number.NaN
  const d = Number(m[1] ?? 0)
  const h = Number(m[2] ?? 0)
  const min = Number(m[3] ?? 0)
  const sec = Number(m[4] ?? 0)
  return (d * 86400 + h * 3600 + min * 60 + sec)
}

const WAYPOINT_TOLERANCE_M = 150
const M_PER_DEG = 111_320

function sameCoord(a: [number, number], b: [number, number]): boolean {
  return Math.abs(a[0] - b[0]) < 1e-11 && Math.abs(a[1] - b[1]) < 1e-11
}

/**
 * Use Google's per-leg polylines when every leg carries one and both ends sit
 * within 150 m of its requested waypoint pair. Returns null to fall back to
 * slicing the overview polyline when any leg omits or fails its polyline.
 */
function tryPerLegPolylines(
  legs: NonNullable<NonNullable<RoutesResponse['routes']>[number]['legs']>,
  points: { lat: number; lng: number }[],
): [number, number][][] | null {
  if (legs.some(l => !l.polyline?.encodedPolyline)) return null
  const out: [number, number][][] = []
  for (let i = 0; i < legs.length; i++) {
    const seg = decodePolyline(legs[i].polyline!.encodedPolyline!)
    if (seg.length < 2) return null
    const startDist = haversineMeters(seg[0][1], seg[0][0], points[i].lat, points[i].lng)
    const endDist = haversineMeters(seg[seg.length - 1][1], seg[seg.length - 1][0], points[i + 1].lat, points[i + 1].lng)
    if (startDist > WAYPOINT_TOLERANCE_M || endDist > WAYPOINT_TOLERANCE_M) return null
    out.push(seg)
  }
  return out
}

interface SegmentProjection {
  segIndex: number
  t: number
  point: [number, number]
  distM: number
}

/** Closest point on segment [a, b] with parameter t >= minT (clamped to [minT, 1]). */
function projectOntoSegment(
  a: [number, number],
  b: [number, number],
  p: { lat: number; lng: number },
  segIndex: number,
  minT: number,
): SegmentProjection {
  const scaleLng = Math.cos(p.lat * Math.PI / 180) * M_PER_DEG
  const ax = (a[0] - p.lng) * scaleLng
  const ay = (a[1] - p.lat) * M_PER_DEG
  const bx = (b[0] - p.lng) * scaleLng
  const by = (b[1] - p.lat) * M_PER_DEG
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  const rawT = lenSq > 0 ? -(ax * dx + ay * dy) / lenSq : minT
  const t = Math.min(1, Math.max(minT, rawT))
  const point: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  return { segIndex, t, point, distM: haversineMeters(point[1], point[0], p.lat, p.lng) }
}

/**
 * Monotonic match for waypoint `p` along the polyline starting at (cursorSeg, cursorT).
 * Uses a basin stop: once a pass within 150 m is found, searching stops as soon
 * as the line leaves that band, so loops and out-and-backs match the current
 * visit instead of jumping ahead to a later pass.
 */
function findMonotonicMatch(
  coords: [number, number][],
  cursorSeg: number,
  cursorT: number,
  p: { lat: number; lng: number },
): SegmentProjection {
  let best: SegmentProjection | null = null
  for (let seg = cursorSeg; seg < coords.length - 1; seg++) {
    const minT = seg === cursorSeg ? cursorT : 0
    const cand = projectOntoSegment(coords[seg], coords[seg + 1], p, seg, minT)
    if (!best || cand.distM < best.distM) best = cand
    if (best.distM <= WAYPOINT_TOLERANCE_M && cand.distM > WAYPOINT_TOLERANCE_M) break
  }
  return best ?? projectOntoSegment(coords[coords.length - 2], coords[coords.length - 1], p, coords.length - 2, 1)
}

function sliceBetweenProjections(
  coords: [number, number][],
  start: SegmentProjection,
  end: SegmentProjection,
): [number, number][] {
  const out: [number, number][] = [start.point]
  const push = (pt: [number, number]) => {
    if (!sameCoord(out[out.length - 1], pt)) out.push(pt)
  }
  for (let idx = start.segIndex + 1; idx <= end.segIndex; idx++) {
    push(coords[idx])
  }
  push(end.point)
  return out
}

/**
 * Check and slice an overview polyline into per-leg geometry using monotonic
 * segment projection (#187, #1381). Handles sparse polylines where a waypoint
 * lies on a segment without its own vertex, as well as loops and out-and-backs.
 */
function sliceOverviewBySegments(
  coords: [number, number][],
  points: { lat: number; lng: number }[],
  legs: NonNullable<NonNullable<RoutesResponse['routes']>[number]['legs']>,
): [number, number][][] {
  const matches: SegmentProjection[] = []
  let cursorSeg = 0
  let cursorT = 0
  for (const w of points) {
    const m = findMonotonicMatch(coords, cursorSeg, cursorT, w)
    if (m.distM > WAYPOINT_TOLERANCE_M) {
      throw new RoutesRefusalError(`routes: waypoint ${m.distM.toFixed(0)}m off the returned polyline`)
    }
    matches.push(m)
    cursorSeg = m.segIndex
    cursorT = m.t
  }
  const out: [number, number][][] = []
  for (let i = 0; i < legs.length; i++) {
    const seg = sliceBetweenProjections(coords, matches[i], matches[i + 1])
    if (seg.length < 2) {
      if ((legs[i].distanceMeters ?? 0) > WAYPOINT_TOLERANCE_M) {
        throw new RoutesRefusalError('routes: corridor leg split is degenerate')
      }
      out.push([matches[i].point, matches[i + 1].point])
    } else {
      out.push(seg)
    }
  }
  return out
}

/** Haversine in meters (local, avoids importing the engine into the provider). */
function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

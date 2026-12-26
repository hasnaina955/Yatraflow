// ============ Real road routing ============
// One source: Google Routes API (computeRoutes) for India-tuned road
// distance/time + geometry (issue #6). #791 removed the public OSRM demo
// server: its policy forbids commercial traffic, so the app has no free road
// fallback. When Google is off, over its quota, refused or unreachable, a leg
// degrades to the engine's haversine estimate. Estimate legs carry
// `source: 'estimate'` and the straight chord, so no surface paints them as a
// measured road (#188, #370). Planning never blocks on routing.
//
// #polylines (Sep 2026) and the cold-load work still hold:
//   1. one Google request carries a whole span (origin, up to 10
//      intermediates, destination), so a 20-stop trip is two requests, not 19;
//   2. only route and geometry refusals can split a chain into per-leg calls;
//   3. every fetch takes the caller's AbortSignal, so a cancelled effect stops
//      spending the quota instead of discarding results;
//   4. a small session cache remembers measured legs (rounded pair + mode),
//      so the workspace chain, the map's day lines, the Board and the stop
//      editor share one measurement instead of re-fetching the same roads;
//   5. a request that is still in flight is shared. Each caller keeps its own
//      cancellation;
//   6. a chain that failed in TRANSPORT (rejected fetch, 401/403/429, a quota
//      refusal, no provider) is not split, because splitting cannot fix it.
//      It degrades to estimates and flags `transportFailed` (#959).
// Estimate legs are deliberately NOT cached: a leg that failed must stay free
// to succeed on the next open, never pinned as a chord for the session.
import { legBetween } from './engine'
import { appRoadMeasurementEnabled } from './appRoadPolicy'
import type { EngineAssumptions, LegEstimate } from './engine'
import {
  googleRoute, routesEnabled, routeFailureIsSplittable, RoutesRefusalError, RoutesHttpError,
  type RouteResult, type CorridorResult, type RoadLegResult,
} from './providers/routes'
import type { RoadProfilePoint } from './ridePlan'

/**
 * A stop's coordinates, validated at the untyped-JSON boundary. Stop data
 * hydrates from Supabase without runtime types, so values are strictly
 * checked HERE — before they may reach a cache key or a request URL (a
 * malformed or out-of-range coordinate refuses the measurement and the
 * caller falls back to the estimate path, exactly like a network failure).
 *
 * #403: exported, and STRENGTHENED. The Overview's route snapshot and its
 * weather centroid each re-implemented a weaker version of this test
 * (`Number.isFinite` alone) and therefore accepted the provider's `(0,0)`
 * placeholder — finite, in range, and not a place on Earth. It stretched the
 * snapshot across the Atlantic and moved the weather centroid halfway to Null
 * Island, where the fetch SUCCEEDED for the wrong ocean, which is worse than
 * failing.
 *
 * The zero-axis rule is NOT new to the repo: `hasCoords` (providers/hits.ts) has
 * rejected a zero latitude OR longitude for every provider pick since the
 * Null-Island incident of 2026-09-14, and `itinerarySpec.ts` names the exact
 * string a hydration row carries. What was missing was that this boundary — the
 * one that guards the ROAD — never asked the question, so a `(0,0)` that reached
 * the store by any other path still measured a drive through the ocean. One
 * predicate, imported by all three surfaces, is the only way they can agree on
 * what a coordinate is; a caller cannot be trusted to re-derive it.
 *
 * A genuine point on the equator or the prime meridian (lat 0 / lng 0 with the
 * other axis real) is still valid — that is a real place, and #326's
 * either-zero rule is deliberately about the PAIR, not each axis alone.
 */
export function coordValid(p: LatLng): { lat: number; lng: number } | null {
  // typeof-first: Number() coercion would accept '12.9' (a malformed row) and
  // — far worse — turn null into 0, the Null-Island sentinel (#151's guard).
  if (typeof p.lat !== 'number' || typeof p.lng !== 'number') return null
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null
  if (p.lat < -90 || p.lat > 90 || p.lng < -180 || p.lng > 180) return null
  // The Null-Island placeholder, which no provider has ever returned as a real
  // result: a trip measured through it is an ocean round-trip (#326, #151).
  if (p.lat === 0 && p.lng === 0) return null
  return { lat: p.lat, lng: p.lng }
}

export interface LatLng { lat: number; lng: number }

export interface RoadLeg extends LegEstimate {
  /** which provider produced this leg */
  source: 'google' | 'estimate'
  /** Exact local zero. There is no road to measure between these two stops. */
  stationary?: true
  /** Road shape, estimate chord or one stationary pin in [lng, lat] order. */
  geometry: [number, number][]
  /** Per-coordinate (km, min) profile of THIS leg (#204), when a provider
   *  returns annotations. Google Routes and the estimate path do not, so the
   *  profile builder falls back to the leg's totals. */
  segments?: RoadProfilePoint[]
}

/** `routePath` returns a plain `RoadLeg[]` that may carry a `transportFailed`
 *  flag. When true, Google was unreachable or not configured (rejected fetch,
 *  401/403/429, quota refusal, no provider) — retrying after a backoff would only send the same doomed
 *  request again (#959). The flag is on the ARRAY, not on each leg, because a
 *  single transport outage affects every leg at once. Callers that treat the
 *  value as a plain `RoadLeg[]` lose only the flag. */
export type RoutePathResult = RoadLeg[] & { transportFailed?: boolean }

// Compare before rounding cache keys. Nearby pins can still need a road.
function samePin(a: LatLng, b: LatLng): boolean {
  return a.lat === b.lat && a.lng === b.lng && coordValid(a) !== null
}

function stationaryLeg(point: LatLng): RoadLeg {
  // Keep a vertex for the stop binding. A local result must never count as
  // a Google measurement or hide a failure on the rest of the route.
  return {
    source: 'estimate', stationary: true, distanceKm: 0, durationMinutes: 0,
    geometry: [[point.lng, point.lat]],
  }
}

// ---- session leg cache -----------------------------------------------------
// Measured legs are remembered for the tab's lifetime, keyed by the rounded
// pair + mode. This is what makes the map's day chips instant on revisit and
// stops the workspace chain / Board / stop editor from re-fetching the same
// roads. LRU-capped; estimate legs never enter it (see header note).
const legCache = new Map<string, RoadLeg>()
const LEG_CACHE_MAX = 240

function legCacheKey(a: LatLng, b: LatLng, mode: string): string {
  const va = coordValid(a)
  const vb = coordValid(b)
  // Unvalidated coordinates never form a cache key either — the leg simply
  // won't cache (the measurement refuses at the URL boundary and estimates
  // are never stored). A FIXED sentinel is safe: valid keys always begin
  // `${mode}:`, and invalid legs never reach cacheSet. (No Math.random —
  // Codacy's weak-RNG rule rightly objects, and determinism costs nothing.)
  if (!va || !vb) return UNCACHEABLE_SENTINEL
  return `${mode}:${va.lat.toFixed(5)},${va.lng.toFixed(5)}>${vb.lat.toFixed(5)},${vb.lng.toFixed(5)}`
}

function cacheGet(key: string): RoadLeg | undefined {
  const hit = legCache.get(key)
  if (!hit) return undefined
  legCache.delete(key) // refresh LRU position
  legCache.set(key, hit)
  return hit
}

function cacheSet(key: string, leg: RoadLeg): void {
  if (leg.source === 'estimate') return
  legCache.set(key, leg)
  if (legCache.size > LEG_CACHE_MAX) {
    const oldest = legCache.keys().next().value
    if (oldest !== undefined) legCache.delete(oldest)
  }
}

/**
 * The measured legs and local zeros for a chain, read without a fetch
 * and without moving anything in the LRU order. A leg the cache does not know
 * comes back `undefined`. This is how a list page (My Trips, Home) reuses the
 * road the workspace measured, so a trip card and the trip itself show the
 * same km and hours instead of a straight-line guess next to a road number.
 */
export function peekMeasuredLegs(points: LatLng[], mode: string): (RoadLeg | undefined)[] {
  const out: (RoadLeg | undefined)[] = []
  for (let i = 0; i < points.length - 1; i++) {
    if (samePin(points[i], points[i + 1])) {
      out.push(stationaryLeg(points[i]))
      continue
    }
    // #791: no provider road data while measurement is off.
    if (!appRoadMeasurementEnabled()) {
      out.push(undefined)
      continue
    }
    const key = legCacheKey(points[i], points[i + 1], mode)
    out.push(key === UNCACHEABLE_SENTINEL ? undefined : legCache.get(key))
  }
  return out
}

/** Test seam: drop every cached leg (routing-routes tests re-stub fetch). */
export function clearRouteCacheForTests(): void {
  legCache.clear()
  pendingChains.clear()
  pendingLegs.clear()
}

/** Test seam: how many legs are currently cached. */
export function routeCacheSizeForTests(): number {
  return legCache.size
}

/** The key `legCacheKey` gives every unvalidated pair — never a shareable key. */
const UNCACHEABLE_SENTINEL = 'invalid:uncacheable'

// ---- in-flight sharing -----------------------------------------------------
// The cache above stores COMPLETED legs only. A second caller that arrives while
// the first request is still out used to start a second request. Pending work is
// now shared by key, and every caller keeps its OWN cancellation: the shared
// request belongs to its subscribers, not to the first one. It is cancelled only
// when the last subscriber has gone, and only after a short grace period — React
// StrictMode runs effect, cleanup, effect in one task, so the replay must be able
// to adopt the request its own cleanup just released.
interface InFlight<T> {
  promise: Promise<T>
  controller: AbortController
  subscribers: number
  stopTimer: ReturnType<typeof setTimeout> | undefined
}

const ABANDON_GRACE_MS = 0
const pendingChains = new Map<string, InFlight<ChainOutcome>>()
const pendingLegs = new Map<string, InFlight<RoadLeg | 'no-route' | null>>()

/**
 * Run `start` once per `key` while it is pending; every caller gets its result.
 * `start` runs on the SHARED signal, never a caller's. The shared promise never
 * rejects (a failure resolves `whenAborted`), so a request that lost every
 * subscriber cannot surface as an unhandled rejection. A caller whose own
 * `signal` aborts gets `whenAborted` at once and leaves the others undisturbed.
 */
function shareInFlight<T>(
  pending: Map<string, InFlight<T>>,
  key: string,
  start: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal | undefined,
  whenAborted: T,
): Promise<T> {
  if (signal?.aborted) return Promise.resolve(whenAborted)
  let entry = pending.get(key)
  if (!entry) {
    const made: InFlight<T> = {
      promise: Promise.resolve(whenAborted),
      controller: new AbortController(),
      subscribers: 0,
      stopTimer: undefined,
    }
    made.promise = start(made.controller.signal)
      .catch(() => whenAborted)
      .finally(() => { if (pending.get(key) === made) pending.delete(key) })
    pending.set(key, made)
    entry = made
  }
  const live = entry
  live.subscribers++
  if (live.stopTimer !== undefined) {
    clearTimeout(live.stopTimer)
    live.stopTimer = undefined
  }
  return new Promise<T>(resolve => {
    let released = false
    const release = (): boolean => {
      if (released) return false
      released = true
      signal?.removeEventListener('abort', onAbort)
      live.subscribers--
      return true
    }
    const onAbort = (): void => {
      if (!release()) return
      resolve(whenAborted)
      if (live.subscribers > 0) return
      live.stopTimer = setTimeout(() => {
        if (live.subscribers > 0) return
        live.controller.abort()
        if (pending.get(key) === live) pending.delete(key)
      }, ABANDON_GRACE_MS)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    void live.promise.then(value => { if (release()) resolve(value) })
  })
}

/** What one chain measurement came to. */
type ChainOutcome =
  | { legs: RoadLeg[] }
  /** A shorter span can resolve a route refusal or an unusable shape. */
  | { legs: null; perLeg: boolean }

const CHAIN_REFUSED: ChainOutcome = { legs: null, perLeg: false }

/** Chain key: mode plus the ordered rounded coordinates; null if any is invalid. */
function chainKey(span: LatLng[], mode: string): string | null {
  const parts: string[] = []
  for (const p of span) {
    const v = coordValid(p)
    if (!v) return null
    parts.push(`${v.lat.toFixed(5)},${v.lng.toFixed(5)}`)
  }
  return `chain:${mode}:${parts.join('>')}`
}

/** The haversine leg a failed or abandoned measurement degrades to. */
function estimateRoadLeg(a: LatLng, b: LatLng, assumptions: EngineAssumptions): RoadLeg {
  return { ...legBetween(a, b, assumptions), source: 'estimate', geometry: [[a.lng, a.lat], [b.lng, b.lat]] }
}

/** Straight-line legs for a whole chain, with no provider call. A stay at one
 *  pin stays an exact zero. Every leg is an estimate, never a measurement. */
export function estimateRoadLegs(points: LatLng[], assumptions: EngineAssumptions): RoadLeg[] {
  return points.slice(1).map((point, i) => samePin(points[i], point)
    ? stationaryLeg(point)
    : estimateRoadLeg(points[i], point, assumptions))
}

/** A single Google route (no intermediates) as one road leg. */
function routeToLeg(r: RouteResult, a: LatLng, b: LatLng): RoadLeg {
  return {
    distanceKm: r.km,
    durationMinutes: Math.round(r.min),
    source: 'google',
    geometry: r.coords.length ? r.coords : [[a.lng, a.lat], [b.lng, b.lat]],
  }
}

/**
 * One leg from Google, shared while pending. 'no-route' means Google answered
 * but cannot route this pair (a refusal or HTTP 400): the caller uses the
 * estimate. Any other failure, or no provider at all, throws. The in-flight
 * share turns that into null, which the chain reports as `transportFailed`.
 * There is no second provider to try (#791).
 */
async function bestRoute(a: LatLng, b: LatLng, mode: string, signal?: AbortSignal): Promise<RoadLeg | 'no-route'> {
  if (!routesEnabled()) throw new Error('routing: no road provider configured')
  try {
    const r = await googleRoute(a, b, mode, [], signal) as RouteResult | CorridorResult
    if (!('legs' in r)) return routeToLeg(r, a, b)
    // a corridor-shaped response cannot come back without `via` — treat as refusal
    return {
      distanceKm: r.legs.reduce((s, l) => s + l.km, 0),
      durationMinutes: Math.round(r.legs.reduce((s, l) => s + l.min, 0)),
      source: 'google',
      geometry: r.legs.flatMap(l => l.coords),
    }
  } catch (err) {
    if (err instanceof RoutesRefusalError || (err instanceof RoutesHttpError && err.status === 400)) return 'no-route'
    throw err
  }
}

/**
 * Road leg between two points: Google Routes, else the haversine estimate.
 * `assumptions` only matters in the estimate fallback.
 */
export async function roadLegBetween(
  a: LatLng,
  b: LatLng,
  assumptions: EngineAssumptions,
  signal?: AbortSignal,
): Promise<RoadLeg> {
  // A stay at one pin is an exact zero, never an estimate (#791).
  if (samePin(a, b)) return stationaryLeg(a)
  if (!appRoadMeasurementEnabled()) return estimateRoadLeg(a, b, assumptions)
  return (await measureLeg(a, b, assumptions, signal)) ?? estimateRoadLeg(a, b, assumptions)
}

/** Null means the request failed in transport or the caller cancelled it. */
async function measureLeg(
  a: LatLng,
  b: LatLng,
  assumptions: EngineAssumptions,
  signal?: AbortSignal,
): Promise<RoadLeg | null> {
  if (samePin(a, b)) return stationaryLeg(a)
  const key = legCacheKey(a, b, assumptions.mode)
  if (key === UNCACHEABLE_SENTINEL) return estimateRoadLeg(a, b, assumptions)
  const cached = cacheGet(key)
  if (cached) return cached
  const leg = await shareInFlight(pendingLegs, key, s => bestRoute(a, b, assumptions.mode, s), signal, null)
  if (!leg) return null
  if (leg === 'no-route') return estimateRoadLeg(a, b, assumptions)
  cacheSet(key, leg)
  return leg
}

/**
 * Google Routes chain for a span: one request per chunk of up to 12 waypoints.
 * Throws on any failure; the caller classifies it. A chunk of exactly two points
 * (a short span, or the tail of a long one) has no intermediates, so Google
 * answers with ONE route and no `legs` — that is the whole answer, one leg.
 */
async function googleChainLegs(span: LatLng[], mode: string, signal: AbortSignal): Promise<RoadLeg[]> {
  const chunked: RoadLeg[][] = []
  for (let i = 0; i < span.length - 1; i += GOOGLE_CHAIN_WAYPOINTS - 1) {
    const chunk = span.slice(i, i + GOOGLE_CHAIN_WAYPOINTS)
    const a = chunk[0]
    const b = chunk[chunk.length - 1]
    const via = chunk.slice(1, -1)
    const r: Awaited<ReturnType<typeof googleRoute>> = await googleRoute(a, b, mode, via, signal)
    if (!('legs' in r)) {
      if (via.length > 0) throw new RoutesRefusalError('routes: chain response carried no per-leg data')
      chunked.push([routeToLeg(r, a, b)])
      continue
    }
    if (r.legs.length !== chunk.length - 1) throw new RoutesRefusalError('routes: chain leg count mismatch')
    chunked.push(r.legs.map((l: RoadLegResult) => ({
      distanceKm: l.km,
      durationMinutes: Math.round(l.min),
      source: 'google' as const,
      geometry: l.coords.length ? l.coords : [[a.lng, a.lat], [b.lng, b.lat]],
    })))
  }
  return chunked.flat()
}

/**
 * One measurement of a waypoint span through Google Routes `intermediates`.
 *
 * Failure ladder: a refusal that SPLITTING CAN FIX (leg-count mismatch,
 * geometry assertion) reports `perLeg: true`. Any other failure — a rejected
 * fetch, 401/403/429, a quota refusal, or no provider configured — means
 * Google is unreachable or disallowed, so per-leg calls would only fail again.
 * It reports `perLeg: false`, and the legs degrade to estimates (#791: no
 * public demo fallback).
 */
async function measureSpanChainOnce(span: LatLng[], mode: string, signal: AbortSignal): Promise<ChainOutcome> {
  if (!routesEnabled()) return CHAIN_REFUSED
  // A malformed or out-of-range stop never reaches a request body. The per-leg
  // path then measures the valid pairs and gives the others an estimate.
  const valid = span.map(coordValid)
  if (valid.some(p => p === null)) return { legs: null, perLeg: true }
  try {
    return { legs: await googleChainLegs(valid as LatLng[], mode, signal) }
  } catch (err) {
    if (signal.aborted) return CHAIN_REFUSED
    return routeFailureIsSplittable(err) ? { legs: null, perLeg: true } : CHAIN_REFUSED
  }
}

/** `measureSpanChainOnce`, shared while pending (same span + mode = one fetch). */
async function measureSpanChain(span: LatLng[], mode: string, signal?: AbortSignal): Promise<ChainOutcome> {
  const key = chainKey(span, mode)
  if (!key) return measureSpanChainOnce(span, mode, signal ?? new AbortController().signal)
  return shareInFlight(pendingChains, key, s => measureSpanChainOnce(span, mode, s), signal, CHAIN_REFUSED)
}

/**
 * Points per Google Routes chain request: origin, up to 10 intermediates, destination.
 * Essentials covers up to 10 intermediates, so 12 points keeps each request in that tier.
 */
const GOOGLE_CHAIN_WAYPOINTS = 12

/**
 * Route every consecutive pair of points — the corridor as one Google chain
 * request per 12 waypoints, with legs the cache already knows skipped from
 * the measured span. A chain refusal that splitting can fix falls back to parallel per-leg measurement:
 * the sequential loop this used to be was the reason a day's road line took
 * half a minute to finish drawing (#polylines). A chain that failed in
 * transport does NOT split (see measureSpanChainOnce). Unmeasured legs degrade
 * to the engine's haversine estimate, as always — planning never blocks.
 */
export async function routePath(
  points: LatLng[],
  assumptions: EngineAssumptions,
  signal?: AbortSignal,
): Promise<RoutePathResult> {
  if (points.length < 2) return []
  // A new trip starts at its first automatic stop. Remove only adjacent
  // repeats before cache lookup and chunking, so A → B → A stays intact.
  const pins = [points[0]]
  const aligned: RoutePathResult = []
  for (let i = 1; i < points.length; i++) {
    if (samePin(points[i - 1], points[i])) aligned[i - 1] = stationaryLeg(points[i])
    else pins.push(points[i])
  }
  if (pins.length === 1) return aligned
  if (pins.length === points.length) return routeDistinctPath(points, assumptions, signal)

  const routed = await routeDistinctPath(pins, assumptions, signal)
  let next = 0
  for (let i = 0; i < points.length - 1; i++) {
    aligned[i] ??= routed[next++]
  }
  if (routed.transportFailed) aligned.transportFailed = true
  return aligned
}

async function routeDistinctPath(
  points: LatLng[],
  assumptions: EngineAssumptions,
  signal?: AbortSignal,
): Promise<RoutePathResult> {
  if (!appRoadMeasurementEnabled()) {
    const estimates: RoutePathResult = estimateRoadLegs(points, assumptions)
    estimates.transportFailed = true // No provider can answer a retry.
    return estimates
  }
  const legs: RoadLeg[] = new Array(points.length - 1)
  const missing: number[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const hit = cacheGet(legCacheKey(points[i], points[i + 1], assumptions.mode))
    if (hit) legs[i] = hit
    else missing.push(i)
  }
  if (missing.length === 0) return legs

  // Measure the missing span. ONE request covers first→last missing leg
  // through Google Routes intermediates — a single quota event per chunk of
  // the corridor (#polylines; the old keyed path spent one Google event PER LEG, 19× the quota for the
  // same corridor). Per-leg fallback runs in parallel when the chain refuses.
  const first = missing[0]
  const last = missing[missing.length - 1]
  const span = points.slice(first, last + 2)
  const outcome = await measureSpanChain(span, assumptions.mode, signal)
  const chainLegs = outcome.legs
  if (chainLegs && chainLegs.length === span.length - 1) {
    missing.forEach(legIndex => {
      // Cached legs inside the span shift missing's index; use the span offset.
      const leg = chainLegs[legIndex - first]
      legs[legIndex] = leg
      cacheSet(legCacheKey(points[legIndex], points[legIndex + 1], assumptions.mode), leg)
    })
    return legs
  }

  // Per-leg measurement after a shape refusal. A transport failure during the
  // split stops the remaining requests.
  let transportFailed = 'perLeg' in outcome && !outcome.perLeg
  if (!transportFailed && !signal?.aborted) {
    const limit = missing.length
    let next = 0
    await Promise.all(Array.from({ length: limit }, async () => {
      while (next < missing.length && !signal?.aborted && !transportFailed) {
        const i = missing[next++]
        const leg = await measureLeg(points[i], points[i + 1], assumptions, signal)
        if (leg) legs[i] = leg
        else transportFailed = true
      }
    }))
  }
  for (const i of missing) {
    legs[i] ??= estimateRoadLeg(points[i], points[i + 1], assumptions)
  }
  if (transportFailed) (legs as RoutePathResult).transportFailed = true
  return legs
}

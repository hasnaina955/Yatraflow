import type { MapScanBudget } from './providers/mapScanBudget'
// ============ Place search facade ============
// The web app can use Google through its quota-guarded server endpoint.
// Provider errors fall back to the non-Google stack. The route and the trip
// anchors still drive ranking, no matter which provider returns a place.
export { DEBOUNCE_MS } from './providers/free'
export { mapplsEnabled, fetchOpeningHours } from './providers/free'
export { HOME_ZONE_KM, corridorAnchors, detourKm, asymmetricDetourKm, asymmetricDetourMinutes, filterPlannedNearby, anchorHash, routeHash, alongRouteKmOf, directionalKm } from './providers/hits'
export type { NearbyOpts, PlaceHit } from './providers/hits'
export { googleEnabled } from './providers/google'
export { googleCitiesAlong } from './providers/google'
export { searchCitiesAlong } from './providers/free'
export { planRideSegments, assignSegmentHits, leftoverAsSight, reasonForSegmentHit, reasonForHit, kmFromStartForHit, planDriveDays, planTravelClock, deriveDrivingPlan, effectiveDrivingDays, drivingPlanFingerprint, anchorsForCrew, isSelfDrivenMode, rainFactorFor, DEFER_START, type SegmentHit, type RideSegment, type DriveDaysPlan, type TravelClockVerdict, type DrivingPlan, type DrivingPlanDay, type DrivingPlanInput } from './ridePlan'
export { hasCoords } from './providers/hits'
import { plannerDrives } from './transportPolicy'
import type { TransportMode } from '../data/types'

import { canonicalPlaceName, foldPlaceName, hasCoords, rankAndCap, filterPlannedNearby, kmFromStartForHit, circleCoverage, type HaltPurpose, type NearbyOpts, type PlaceHit } from './providers/hits'
import type { PlaceFamily } from './providers/families'
import { haversineKm } from './geo'
import {
  searchPlacesFree,
  verifiedStateSuggestion,
  searchNearbyPoisMultiFree,
  searchCitiesAlong,
  resolveHitCoords as resolveFreeHitCoords,
} from './providers/free'
import {
  googleEnabled,
  googleAutocomplete,
  googleNearbyAlongRoute,
  googleNearbyAtPoint,
  googleResolveHitCoords,
  googleSearchText,
  QuotaExhaustedError,
} from './providers/google'
import { googleCitiesAlong } from './providers/google'
import { quotaAllows } from './providers/quota'
import { googleMapsProxyEnabled } from './providers/googleMapsTransport'
import {
  planRideSegments, assignSegmentHits, annotateSegmentHits, cadenceForCrew, leftoverAsSight,
  preferTownGrade,
  type DrivingPlan, type SegmentHit,
} from './ridePlan'
import { visitDatesForPlan } from './hoursContext'
import { resolveVehicleRange } from './vehicleProfile'
import { addMinutesToClock } from './engine'

class MapSharedQuotaFallbackError extends Error {
  constructor(readonly fallbackError: unknown) {
    super('Free Maps search failed after the shared Places quota was reached')
    this.name = 'MapSharedQuotaFallbackError'
  }
}

// Page-local diagnostics only. No query, address or provider response is stored.
const fallbackCounts = { disabled: 0, quota: 0, failed: 0, empty: 0, ineligible: 0 }
export function autocompleteFallbackCounts() {
  return { ...fallbackCounts }
}

interface SuggestionOptions {
  signal?: AbortSignal
  indiaOnly?: boolean
  /** Automatic picks can use only a result that matches the destination. */
  acceptSuggestions?: (hits: readonly PlaceHit[]) => boolean
}

export async function searchPlaces(q: string, opts?: SuggestionOptions): Promise<PlaceHit[]> {
  const needle = q.trim()
  if (needle.length < 2) return []
  opts?.signal?.throwIfAborted()
  const indiaOnly = opts?.indiaOnly ?? true
  if (!googleEnabled()) {
    fallbackCounts.disabled++
  } else {
    const suggestions = await googleAutocomplete(needle, indiaOnly, opts?.signal).catch(error => {
      opts?.signal?.throwIfAborted()
      if (error instanceof QuotaExhaustedError) fallbackCounts.quota++
      else fallbackCounts.failed++
      return null
    })
    opts?.signal?.throwIfAborted()
    if (suggestions) {
      if (!suggestions.length) fallbackCounts.empty++
      else if (opts?.acceptSuggestions && !opts.acceptSuggestions(suggestions)) fallbackCounts.ineligible++
      else {
        const state = verifiedStateSuggestion(needle)
        if (state && !suggestions.some(h =>
          h.placeType === 'state' && foldPlaceName(canonicalPlaceName(h)) === foldPlaceName(state.name))) {
          suggestions.push(state)
        }
        return suggestions
      }
    }
  }
  return searchPlacesFree(needle, { indiaOnly, autocomplete: true, signal: opts?.signal })
}

/** Cross-provider dedupe: same name AND same ~100 m location is one place.
 *  `limit` caps the returned pool — the geocode box keeps the UI-sized 8, while
 *  the route-aware search-to-add passes a larger pool so its detour ranking can
 *  still surface a closer free-stack hit that would otherwise be sliced off in
 *  provider order before ranking ever saw it. */
function dedupePlaceHits(hits: PlaceHit[], limit = 8): PlaceHit[] {
  // Dedupe across providers, but only when the hits actually point at the
  // same location — Open-Meteo and Google can legitimately both return
  // "Munnar" with different precision/coords, and both belong in the list.
  const keyOf = (h: PlaceHit) =>
    `${h.name.toLowerCase()}@${h.latitude != null ? h.latitude.toFixed(2) : ''},${h.longitude != null ? h.longitude.toFixed(2) : ''}`
  const seen = new Set<string>()
  const out: PlaceHit[] = []
  for (const hit of hits) {
    if (!hit.name) continue
    const key = keyOf(hit)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(hit)
  }
  return out.slice(0, limit)
}

/**
 * Search for the Map tab's add-to-trip box — the surface that RANKS and
 * ANNOTATES every row by road position BEFORE any pick. It cannot use
 * `searchPlaces`: autocomplete hits are deliberate (0,0) placeholders there
 * (resolved on pick, see providers/google §1), and projecting a placeholder
 * onto the route measures Null Island — live 2026-09-14, every result row
 * showed the identical "~1675 km into the trip · 8448 km off-route".
 *
 * Google mode runs ONE Text Search (real locations in the same single Text
 * Search Pro event the corridor scan already pays), free stack merged
 * underneath. When the caller passes the trip's route geometry the search is
 * biased ALONG THAT ROAD (Search-Along-Route) — without it the request carries
 * no spatial constraint and Google applies its implicit IP-based bias, which
 * fills the rows with the searcher's own city (found live 2026-09-24: a lunch
 * search on a slot showed the user's city, not the corridor). Quota
 * exhaustion THROWS (surfaced honestly by the caller — no silent fallback);
 * other Google failures degrade to the free stack like the geocode box always
 * has. Any remaining coord-less hit (Mappls "coords pending") is resolved,
 * and still-placeholder rows are dropped — a route-aware list never measures
 * Null Island.
 */
export interface SearchTextOpts {
  indiaOnly?: boolean
  /** The trip's route geometry ([lng, lat][], OSRM format) — biases the search along the trip's road. */
  routeCoords?: [number, number][] | null
  /** Fallback corridor anchors when no route geometry is available — the free stack ranks against these. */
  anchors?: { lat: number; lng: number }[] | null
  signal?: AbortSignal
}

export async function searchPlacesText(q: string, opts?: SearchTextOpts): Promise<PlaceHit[]> {
  const needle = q.trim()
  if (needle.length < 2) return []
  const signal = opts?.signal
  signal?.throwIfAborted()
  // Text search ranks both result sets. Start them together, then merge in
  // provider order regardless of which arrives first. Autocomplete still
  // waits for a Google miss before it asks the free providers.
  const enabled = googleEnabled()
  if (enabled && !googleMapsProxyEnabled() && !quotaAllows('textSearchPro')) {
    throw new QuotaExhaustedError('textSearchPro')
  }
  const [google, free] = await Promise.all([
    enabled ? googleSearchText(needle, { routeCoords: opts?.routeCoords, signal }).catch(error => {
      if (error instanceof QuotaExhaustedError && !googleMapsProxyEnabled()) throw error
      if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error
      return []
    }) : [],
    searchPlacesFree(q, opts).catch(() => []),
  ])
  signal?.throwIfAborted()
  // Larger pool than the geocode box's 8: the caller ranks every hit by its
  // road detour and only then slices, so a closer free-stack hit must survive
  // the merge to be ranked in (see MapTab onSearch).
  const merged = dedupePlaceHits([...google, ...free], 24)
  const resolved = await Promise.all(merged.map(h => (hasCoords(h) ? h : resolveHitCoords(h, signal).catch(() => h))))
  signal?.throwIfAborted()
  return resolved.filter(hasCoords)
}

/**
 * Resolve coordinates for a picked hit. Google suggestions resolve via one
 * Place Details (Essentials) call; free-stack Mappls hits keep the Nominatim
 * fallback. Returns the hit untouched on failure — callers treat a miss as
 * manual entry exactly like an unmatched text.
 */
export async function resolveHitCoords(hit: PlaceHit, signal?: AbortSignal): Promise<PlaceHit> {
  signal?.throwIfAborted()
  if (hasCoords(hit)) return hit
  if (hit.source === 'google' && hit.placeId) {
    try {
      const resolved = googleEnabled() ? await googleResolveHitCoords(hit, signal) : hit
      signal?.throwIfAborted()
      if (hasCoords(resolved)) return resolved
    } catch { signal?.throwIfAborted() }
    const state = hit.placeType === 'state' ? verifiedStateSuggestion(canonicalPlaceName(hit)) : undefined
    if (state && foldPlaceName(canonicalPlaceName(hit)) === foldPlaceName(state.name)) return state
    if (!googleMapsProxyEnabled()) return hit
    const free = await searchPlacesFree(hit.name, { signal }).catch(() => [])
    signal?.throwIfAborted()
    return free.find(other => hasCoords(other) && other.name.trim().toLowerCase() === hit.name.trim().toLowerCase() &&
      (!hit.admin1 || other.admin1?.trim().toLowerCase() === hit.admin1.trim().toLowerCase())) ?? hit
  }
  return resolveFreeHitCoords(hit, signal)
}

/**
 * Resolve-or-tell: like resolveHitCoords, but reports failure instead of
 * silently returning the (0,0) placeholder. Every write-into-a-trip path
 * must use this one — a placeholder stop pins the journey to Null Island
 * and every downstream honest number (legs, split verdicts, impact previews,
 * halt targets) measures an ocean round-trip. Returns null when the hit
 * could not be resolved; the caller keeps the stop out of the trip.
 */
export async function requireHitCoords(hit: PlaceHit, signal?: AbortSignal): Promise<PlaceHit | null> {
  const resolved = await resolveHitCoords(hit, signal)
  if (hasCoords(resolved)) return resolved
  return null
}

/**
 * Facade options that may also ask for specific place families (ticket 09).
 * The family table and its query entries already exist; this is the input the
 * provider scan consumes. Family SELECTION stays the caller's decision, so an
 * absent or empty list leaves every request exactly as it was.
 */
export type FamilyScanOpts = NearbyOpts & { families?: readonly PlaceFamily[]; mapBudget?: MapScanBudget }

/** Single-anchor convenience wrapper (empty-day chips). */
export async function searchNearbyPois(lat: number, lng: number, radiusM = 10000, count = 10, opts: FamilyScanOpts = {}): Promise<PlaceHit[]> {
  return searchNearbyPoisMulti([{ lat, lng }], radiusM, count, opts)
}

/** routeCoords are [lng, lat] pairs (GeoJSON order). True when start ≈ end. */
function isRoundTripRoute(route: [number, number][]): boolean {
  const a = route[0]
  const b = route[route.length - 1]
  if (!a || !b || a.length < 2 || b.length < 2) return false
  return haversineKm(a[1], a[0], b[1], b[0]) <= 5
}

/**
 * Google-only round-trip supplement: point searches at the first few anchors.
 * Each anchor fails on its own, so one failing anchor doesn't kill the scan.
 * An unbounded scan walks the anchors in turn and early-exits once the result
 * count is met.
 */
async function googlePointScan(
  anchors: { lat: number; lng: number }[],
  radiusM: number,
  count: number,
  maxAnchors = 4,
  signal?: AbortSignal,
  families?: readonly PlaceFamily[],
  purposes?: HaltPurpose[],
  onCoverage?: NearbyOpts['onCoverage'],
  routeCoords?: NearbyOpts['routeCoords'],
  budget?: MapScanBudget,
  pointQueryLimit = 2,
): Promise<PlaceHit[]> {
  const out: PlaceHit[] = []
  const seen = new Set<string | number>()
  let failedAnchors = 0
  let lastError: unknown = null
  const scanned: typeof anchors = []
  const samples = budget && anchors.length > maxAnchors
    ? Array.from({ length: maxAnchors }, (_, index) => anchors[Math.round(index * (anchors.length - 1) / (maxAnchors - 1))])
    : anchors.slice(0, maxAnchors)
  // A bounded scan gives every point one query, in route order, before any
  // point gets its next query. The first pass then reaches the middle of the
  // route, and enough results at the start cannot stop it before the end.
  const rounds = budget ? pointQueryLimit : 1
  const failed = new Set<number>()
  const searchPoint = async (a: { lat: number; lng: number }, index: number, round: number) => {
    let searched = false
    const hits = await googleNearbyAtPoint({
      lat: a.lat, lng: a.lng, radiusM, count, signal,
      ...(budget ? { budget, queryLimit: round, queryOffset: index * pointQueryLimit, onSearched: () => { searched = true } } : {}),
      ...(purposes && purposes.length > 0 ? { purposes } : {}),
      ...(families && families.length > 0 ? { families } : {}),
    })
    return { hits, searched }
  }
  for (let round = 1; round <= rounds; round++) {
    if (round > 1 && out.length >= count) break
    if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError')
    // A bounded scan starts the whole round at once. Its budget limits the
    // requests in flight. The empty handler keeps an unread failure handled.
    const started = budget ? samples.map((a, index) => {
      if (failed.has(index)) return null
      const search = searchPoint(a, index, round)
      search.catch(() => {})
      return search
    }) : null
    for (const [index, a] of samples.entries()) {
      if (failed.has(index)) continue
      try {
        if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError')
        const { hits, searched } = await (started?.[index] ?? searchPoint(a, index, round))
        if ((!budget || searched) && !scanned.includes(a)) scanned.push(a)
        for (const h of hits) {
          if (!h.id || seen.has(h.id)) continue
          seen.add(h.id)
          out.push(h)
        }
        if (!budget && out.length >= count) break
      } catch (err) {
        if (err instanceof QuotaExhaustedError || signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err
        /* this anchor failed — try the next one */
        failed.add(index)
        failedAnchors++
        lastError = err
      }
    }
  }
  // No hits and at least one anchor failed: the scan failed, it did not come back empty (#704).
  if (out.length === 0 && failedAnchors > 0) throw lastError
  onCoverage?.(circleCoverage(routeCoords?.map(([lng, lat]) => ({ lat, lng })) ?? null, scanned, radiusM))
  return out
}

/**
 * Find nearby ideas along a route or near its anchors. Google uses Text Search
 * Pro; the app ranks hits using its own geometry. An unavailable provider or
 * exhausted quota uses the non-Google stack. Empty round trips can use a
 * separate point scan because route bias can miss places near their origin.
 */
export async function searchNearbyPoisMulti(
  anchors: { lat: number; lng: number }[],
  radiusM = 10000,
  count = 16,
  opts: FamilyScanOpts = {},
): Promise<PlaceHit[]> {
  const valid = anchors.filter(a => Number.isFinite(a.lat) && Number.isFinite(a.lng))
  const distinct = opts.mapBudget ? [...new Map(valid.map(a => [`${a.lat.toFixed(4)}|${a.lng.toFixed(4)}`, a])).values()] : valid
  const capped = distinct.length > 12 && opts.mapBudget
    ? Array.from({ length: 12 }, (_, index) => distinct[Math.round(index * (distinct.length - 1) / 11)])
    : distinct.slice(0, 12)
  if (capped.length === 0) return []
  const route = opts.routeCoords ?? []
  const freeFallback = async (cause: unknown) => {
    try {
      return await searchNearbyPoisMultiFree(capped, radiusM, count, opts, opts.purposes, opts.families)
    } catch (fallbackError) {
      if (opts.signal?.aborted || (fallbackError instanceof DOMException && fallbackError.name === 'AbortError')) throw fallbackError
      if (opts.mapBudget && opts.rejectOnFailure && cause instanceof QuotaExhaustedError && cause.dailyResetAt == null) {
        throw new MapSharedQuotaFallbackError(fallbackError)
      }
      throw fallbackError
    }
  }
  if (googleEnabled() && route.length >= 2) {
    try {
      const hits = await googleNearbyAlongRoute({
        routeCoords: route, count,
        ...(opts.mapBudget ? { budget: opts.mapBudget, queryLimit: isRoundTripRoute(route) ? 4 : 5 } : {}),
        includeFuel: opts.includeFuel, purposes: opts.purposes, signal: opts.signal,
        // Ticket 09: the provider already turns families into text queries and
        // classifies their hits. Forward them; an empty list changes nothing.
        ...(opts.families && opts.families.length > 0 ? { families: opts.families } : {}),
      })
      const reach = circleCoverage(route.map(([lng, lat]) => ({ lat, lng })), [], radiusM)
      opts.onCoverage?.({ ...reach, method: 'route-bias', coveredKm: null, complete: false })
      if (hits.length > 0) return rankAndCap(hits, capped, radiusM, count, opts)
      // Round-trip routes (origin ≈ destination) legitimately return zero
      // Search-Along-Route results — the road never leaves the start area.
      // Supplement with point searches at the first anchors.
      if (isRoundTripRoute(route)) {
        const pointHits = await googlePointScan(capped, radiusM, count, opts.mapBudget ? 2 : 4, opts.signal, opts.families, opts.purposes, opts.onCoverage, opts.routeCoords, opts.mapBudget, 1)
        return rankAndCap(pointHits, capped, radiusM, count, opts)
      }
      return rankAndCap(hits, capped, radiusM, count, opts)
    } catch (err) {
      if (opts.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err
      // A tagged account-day refusal must reach the Map UI. An untagged
      // refusal from the shared provider budget stops paid work, then uses
      // the free providers below.
      if (err instanceof QuotaExhaustedError && err.dailyResetAt != null) throw err
      if (!googleMapsProxyEnabled()) {
        if (opts.rejectOnFailure || err instanceof QuotaExhaustedError) throw err
        return []
      }
      return freeFallback(err)
    }
  } else if (googleEnabled()) {
    // No route geometry (road measurement failed/pending): a multi-anchor
    // corridor must NOT collapse to one point search at the trip start —
    // that is the "suggestions starved at the origin" failure (#185). Point-
    // scan the first corridor anchors instead; googlePointScan is sequential
    // with early exit, so the cost stays bounded. Single-anchor flows (empty-
    // day chips) keep the one-anchor search.
    try {
      const hits = capped.length >= 2
        ? await googlePointScan(capped, radiusM, count, opts.mapBudget ? 3 : 6, opts.signal, opts.families, opts.purposes, opts.onCoverage, opts.routeCoords, opts.mapBudget)
        : await googleNearbyAtPoint({
            lat: capped[0].lat, lng: capped[0].lng, radiusM, count,
            ...(opts.mapBudget ? { budget: opts.mapBudget, queryLimit: 6 } : {}),
            includeFuel: opts.includeFuel, signal: opts.signal,
            ...(opts.purposes && opts.purposes.length > 0 ? { purposes: opts.purposes } : {}),
            ...(opts.families && opts.families.length > 0 ? { families: opts.families } : {}),
          })
      if (capped.length === 1) opts.onCoverage?.(circleCoverage(null, capped, radiusM))
      return rankAndCap(hits, capped, radiusM, count, opts)
    } catch (err) {
      if (opts.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) throw err
      if (err instanceof QuotaExhaustedError && err.dailyResetAt != null) throw err
      if (!googleMapsProxyEnabled()) {
        if (opts.rejectOnFailure || err instanceof QuotaExhaustedError) throw err
        return []
      }
      return freeFallback(err)
    }
  }
  return searchNearbyPoisMultiFree(capped, radiusM, count, opts, opts.purposes, opts.families)
}

/**
 * Whole-journey ride plan: fatigue-budget segments, each with the single best
 * real stop, anchored on key cities for long / cross-day drives. Runs the
 * provider-agnostic segment math (ridePlan) over Google Search-Along-Route
 * hits (real along-route positions) + the free-stack city overlay (OSM /
 * Wikipedia populated places) + the free POI search as the fallback, so the
 * algorithm works identically with or without a key. Returns ordered
 * SegmentHit[] with position metadata (cumKm / legKm / legMinutes /
 * nearestCity / purpose). Any provider failure degrades to whatever survived;
 * a planning failure returns an empty list (caller toasts).
 */
export async function planJourneyHalts(
  anchors: { lat: number; lng: number }[],
  totalKm: number,
  driveMinutes: number,
  opts: FamilyScanOpts & { plan: DrivingPlan; tripStartDate?: string },
  radiusM = 35000,
): Promise<SegmentHit[]> {
  // 1. Plan segments first so we know which purposes we need to search for
  // The wheel decides whether a fuel or charge halt exists at all (2026-10-19).
  // A passenger trip keeps its electric profile on the row, but that profile
  // describes a vehicle it is not driving: no range, no charge cadence.
  const wheel = plannerDrives({ transportMode: opts.transportMode as TransportMode, drivesPart: opts.drivesPart })
  const vehicleRange = !wheel
    ? undefined
    : opts.vehicleRangeKm
      ?? (opts.vehicleProfile ? resolveVehicleRange(opts.vehicleProfile).planCadenceKm : undefined)
  const segments = planRideSegments({
    totalKm,
    driveMinutes,
    // The caller decides, but a stale caller that asks for fuel or charge on a
    // passenger trip must not produce a halt. Fuel and charge belong to the
    // traveller's own wheel.
    includeFuel: opts.includeFuel && wheel,
    includeCharge: opts.includeCharge && wheel,
    haltPins: opts.haltPins ?? undefined,
    dayBoundaries: opts.plan.outbound,
    vehicleRangeKm: vehicleRange,
    dayStartTimes: opts.plan.outbound.map(d => addMinutesToClock(d.startMin, 0)),
    dayRainPct: opts.dayRainPct,
    transportMode: opts.transportMode,
    drivesPart: opts.drivesPart,
    roadGeometry: (opts.routeCoords ?? [])
      .filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1]))
      .map(c => ({ lat: c[1], lng: c[0] })),
    ...cadenceForCrew(opts.travellers, opts.travelStyle),
  })
  if (segments.length === 0) return []
  // See & do is fed by leftovers of the corridor scan (leftoverAsSight), so the
  // scan itself must ask for sights — the planner never makes 'sight' segments,
  // and without this the sightseeing column (and its map pins) is empty by
  // construction: every query would be food/fuel/hotel text searches.
  const purposes = [...new Set([...segments.map(s => s.purpose), 'sight' as const])]

  // Search by purpose and keep OSM town anchors for overnight stops.
  const googleMode = googleEnabled()
  // The city anchor layer must search at the NIGHT-HALT km positions, not at
  // the raw anchor list: anchors are the trip's stops, which cluster wherever
  // the traveller planned to be — cities searched near them cannot anchor a
  // halt at km 700 or 1,050 of a 1,400 km corridor (live-verified 2026-09-14:
  // every overnight then filled with a start-city suburb hundreds of km from
  // its halt). Each overnight's road point comes from the same geometry the
  // scan runs on. Keyless mode keeps the anchor-based Overpass/Wikipedia path.
  const roadPts = (opts.routeCoords ?? []).filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1]))
  const cityAnchors = googleMode && roadPts.length >= 2 && totalKm > 0
    ? [
        ...anchors.slice(0, 1),
        ...segments.filter(s => s.purpose === 'overnight').map(s => {
          const idx = Math.min(roadPts.length - 1, Math.max(0, Math.round((s.targetKm / totalKm) * (roadPts.length - 1))))
          return { lat: roadPts[idx][1], lng: roadPts[idx][0] }
        }),
      ]
    : anchors
  const needsGoogleCities = googleMode && (!opts.mapBudget || segments.some(s => s.purpose === 'overnight'))
  const citySearch: Promise<PlaceHit[]> = !needsGoogleCities
    ? searchCitiesAlong(anchors, radiusM, 8).catch(() => [] as PlaceHit[])
    : Promise.all([
        searchCitiesAlong(cityAnchors, radiusM, 8).catch(() => [] as PlaceHit[]),
        googleCitiesAlong(cityAnchors, radiusM, 8, opts.signal, opts.mapBudget).catch((err: unknown) => {
          if (opts.signal?.aborted || (err instanceof QuotaExhaustedError && (err.dailyResetAt != null || !googleMapsProxyEnabled()))) throw err
          return [] as PlaceHit[]
        }),
      ]).then(([towns, localities]) => [...towns, ...localities])
  const poiSearch = searchNearbyPoisMulti(anchors, radiusM, 16, { ...opts, purposes }).then(
    hits => ({ hits, fallbackError: undefined as MapSharedQuotaFallbackError | undefined }),
    (error: unknown) => {
      opts.signal?.throwIfAborted()
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      if (error instanceof QuotaExhaustedError && error.dailyResetAt != null) throw error
      if (error instanceof MapSharedQuotaFallbackError) return { hits: [] as PlaceHit[], fallbackError: error }
      // #704: the Map tab asks to hear a failed search. Other callers keep the empty list.
      if (opts.rejectOnFailure) throw error
      return { hits: [] as PlaceHit[], fallbackError: undefined }
    },
  )
  const [poiResult, cities] = await Promise.all([
    poiSearch,
    citySearch,
  ])
  opts.signal?.throwIfAborted()
  const sharedQuotaFallback = poiResult.fallbackError
  const hits = poiResult.hits
  // A city that sits nowhere near any halt must not fill one: rural circles
  // often return zero localities while the start-city circle returns many,
  // and without this guard those start-city suburbs won the far halts by
  // being the only candidates (live-verified 2026-09-14). An honest GAP
  // beats a "night halt" 700 km from its halt.
  const haltKms = segments.filter(s => s.purpose === 'overnight').map(s => s.targetKm)
  const citiesNearHalts = googleMode && haltKms.length > 0
    ? cities.filter(c => {
        const pos = kmFromStartForHit(c, anchors)
        return pos != null && haltKms.some(km => Math.abs(pos - km) <= 120)
      })
    : cities
  // A night halt needs a town with a bed: when OSM returned real towns, its
  // population-ranked entries are the anchor pool (Google's rural `locality`
  // results are hamlets — see preferTownGrade). Urban corridors, where OSM has
  // no town and Google's locality data is strongest, keep the full list.
  const anchorPool = googleMode ? preferTownGrade(citiesNearHalts) : citiesNearHalts
  const seen = new Set<string>()
  const candidates: PlaceHit[] = []
  for (const h of [...anchorPool, ...hits]) {
    if (!h.name) continue
    const key = h.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    candidates.push(h)
  }
  const unplanned = opts.plannedStops && opts.plannedStops.length > 0
    ? filterPlannedNearby(candidates, opts.plannedStops)
    : candidates
  const routePolyline = (opts.routeCoords ?? []).filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1])).map(c => ({ lat: c[1], lng: c[0] }))
  // Runtime hours (repair of #887): each segment scores against its own trip day
  // date. Without a start date the entries stay null, so the verdict stays unknown.
  const assignOpts = {
    homeCenter: opts.homeCenter ?? null,
    routePolyline: routePolyline.length >= 2 ? routePolyline : null,
    speedKmph: opts.speedKmph,
    dnaVector: opts.dnaVector,
    visitDates: visitDatesForPlan(segments, opts.tripStartDate),
  }
  const assigned = sharedQuotaFallback
    ? (() => {
        const rows = assignSegmentHits([], segments, anchors, assignOpts)
        const overnightRows = assignSegmentHits(
          unplanned.filter(hit => hit.isPopulatedPlace),
          segments.filter(row => row.purpose === 'overnight'),
          anchors,
          assignOpts,
        )
        let overnightIndex = 0
        return rows.map(row => row.segment.purpose === 'overnight' ? overnightRows[overnightIndex++] ?? row : row)
      })()
    : assignSegmentHits(unplanned, segments, anchors, assignOpts)
  if (sharedQuotaFallback && !assigned.some(row => row.segment.purpose === 'overnight' && row.hit?.isPopulatedPlace)) {
    throw sharedQuotaFallback.fallbackError
  }
  // Unassigned corridor hits surface as See & do — otherwise the sightseeing
  // column is empty by construction (the planner never makes 'sight' segments).
  const full = [...assigned, ...leftoverAsSight(unplanned, assigned, anchors, assignOpts)]
  return annotateSegmentHits(full, candidates)
}

// ============ Trip-scoped suggestion cache ============
// Persists suggestion results across tab switches in TripWorkspace.
// Hydration never refetches — only explicit user actions (↻ Refresh, the
// detour-scope slider, 📍 Suggest) re-run the expensive corridor searches.

import { appRoadMeasurementEnabled } from '../lib/appRoadPolicy'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SegmentHit, HaltPlanItem, DrivingPlanDay } from '../lib/ridePlan'
import type { PlaceHit } from '../lib/providers/hits'
import type { VehicleProfile } from '../data/types'
import { MAP_RESULT_TTL_MS, MapScanContinuation, type MapResult } from '../lib/providers/mapScanBudget'
import { NearbyIdeas } from '../lib/nearbyIdeas'

export interface SuggestionCache {
  map: MapResult | null
  /** fraction fallback pool cached under the same map TTL */
  fraction: { hits: PlaceHit[]; inputsHash: string; scopeKm: number; ts: number } | null
  /** per-day manual halt planner: the user's {km, minutes, purpose} list + best real spots */
  halts: Record<number, { segments: SegmentHit[]; plan: HaltPlanItem[]; inputsHash: string; ts: number }>
}

const CACHE_TTL_MS = MAP_RESULT_TTL_MS
/**
 * Cache schema/provider version. Bumped with the 2026-09-07 Google-only
 * directive (Wikipedia/Mappls results must not survive the provider switch) —
 * a bump invalidates every previously persisted cache in one shot. Bumped
 * again the same day: Google hits now carry real categories (was: purpose
 * strings), so cached 'meal'/'fuel'/'overnight' categories are junk.
 *
 * Bumped to 5 on 2026-09-25 (#331): the map plan hash now also covers day
 * start/weather inputs, accepted halt pins, DNA preferences and speed, and the
 * light fraction pool shares the same TTL. The shape bump evicts old entries.
 *
 * Bumped to 6 on 2026-09-27 (#346): the halt-plan cache carries `pin` per
 * item (the user's "use the real spot" tick used to be session-only), so old
 * payloads evict rather than hydrate into the new shape.
 *
 * Bumped to 7 on 2026-09-29 (#414): halt entries carry `inputsHash` — the
 * planInputsHash the entry was authored against. A halt plan tuned for a
 * 3-day bus trip used to be served verbatim against a 4-day private car,
 * because nothing recorded what the km points meant. Un-stamped v6 payloads
 * evict with the version bump rather than hydrating as "always fresh".
 *
 * Bumped to 8 on 2026-10-24 (#832): map entries carry the effective driving
 * plan that produced their boundaries. Readiness and attribution must use that
 * stored projection, never a fresh POI-derived guess.
 *
 * Bumped to 9 on 2026-11-08 (#842): the map hash now covers the ranking
 * inputs — purposes, categoryBias, plannedStops and the provider mode. A
 * category-only edit used to hit the same hash and serve the old ranked
 * pool (F18); v8 entries cannot say what ranking they were built for, so
 * they evict with the bump.
 *
 * Bumped to 10 on 2026-11-13: the Drive corridor keeps picks stretch by
 * stretch along the road, and a long drive keeps more of them. A v9 pool was
 * ranked for one town to fill every slot, so it evicts with the bump.
 *
 * Bumped to 11 on 2026-12-19: the first Map pass now searches the start, the
 * middle and the end of a day, and the town search skips the trip start.
 * A v10 result came only from the two ends, so it evicts with the bump.
 *
 * Bumped to 12 on 2026-12-19 (#791): the map no longer measures roads. A v11
 * automatic result can rest on road data, so only its manual halt drafts
 * carry forward (see hydrateSuggestionCache).
 */
const CACHE_VERSION = 12

/**
 * Build the cache key from every input the corridor search reads. Kept here
 * as a pure function so the same signature is computed the same way whether
 * the Map tab is checking freshness, persisting, or tests are pinning the
 * shape. Order matters — the join is the hash.
 */
export function planInputsHash(input: {
  anchorsHash: string
  routeHash: string
  travelStyle: string
  transportMode: string
  /** Mixed only (2026-10-19). Part of the hash because it changes the plan:
   *  a cached segment plan built for a driving Mixed is wrong for a
   *  passenger one, and the map would keep serving it after the answer. */
  drivesPart?: boolean | undefined
  scopeKm: number
  travellers: number
  driverCount?: number | undefined
  hasVulnerable?: boolean | undefined
  driveAfterDinnerMin?: number | undefined
  dayStartTimes?: string[]
  dayRainPct?: (number | null)[] | null | undefined
  dayWeatherCode?: (number | null)[] | null | undefined
  haltPins?: Record<number, number> | null | undefined
  dnaVector?: unknown
  speedKmph?: number
  budgetPerPersonInr: number
  fuelEconomyKmL?: number | undefined
  fuelPricePerL?: number | undefined
  roundTrip?: boolean | undefined
  vehicleProfile?: VehicleProfile | undefined
  planFingerprint?: string | undefined
  /** Map V2 ticket 09 AC5: the scanned family set. Sorted in the key so any
   *  order of the same set shares one cache entry. */
  families?: readonly string[] | undefined
  /** #842 F18: the ranking inputs the scan reads — a category-only edit
   *  changes these without touching any field above, and the cache must
   *  bust rather than serve the old ranked pool. */
  purposes?: string[] | undefined
  categoryBias?: Record<string, number> | undefined
  plannedStops?: { lat: number; lng: number; name?: string }[] | undefined
  providerMode?: string | undefined
  discoveryContext?: string | undefined
}): string {
  return [
    input.anchorsHash,
    input.routeHash,
    input.travelStyle,
    input.transportMode,
    input.scopeKm,
    input.travellers,
    input.driverCount ?? '-',
    input.hasVulnerable === true ? '1' : '-',
    input.driveAfterDinnerMin ?? '-',
    input.budgetPerPersonInr,
    (input.dayStartTimes ?? []).join(','),
    input.dayRainPct ? input.dayRainPct.map(v => v ?? '-').join(',') : '-',
    input.dayWeatherCode ? input.dayWeatherCode.map(v => v ?? '-').join(',') : '-',
    input.haltPins ? JSON.stringify(Object.entries(input.haltPins).sort(([a], [b]) => Number(a) - Number(b))) : '-',
    input.dnaVector ? JSON.stringify(input.dnaVector) : '-',
    input.speedKmph,
    input.fuelEconomyKmL ?? '-',
    input.fuelPricePerL ?? '-',
    input.roundTrip === true ? 'rt' : input.roundTrip === false ? 'ow' : '-',
    input.vehicleProfile ? JSON.stringify(input.vehicleProfile) : '-',
    // Three states, not two: unanswered must not collapse into No, or a cached
    // legacy Mixed plan starts answering a question nobody was asked.
    input.drivesPart === true ? 'mp-y' : input.drivesPart === false ? 'mp-n' : '-',
    input.planFingerprint ?? '-',
    input.families && input.families.length > 0 ? [...input.families].sort().join(',') : '-',
    // #842 F18: ranking inputs, serialized stably — these arrive as objects
    // and arrays whose identity changes on every render.
    (input.purposes ?? []).join(','),
    input.categoryBias
      ? JSON.stringify(Object.entries(input.categoryBias).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : '-',
    input.plannedStops
      ? input.plannedStops.map(s => `${s.name ?? ''}@${s.lat.toFixed(6)},${s.lng.toFixed(6)}`).join('|')
      : '-',
    input.providerMode ?? '-',
    input.discoveryContext ?? '-',
  ].join('|')
}

/**
 * A cached map plan is reusable only when scope, the input hash, and the
 * route/ scope inputs match — not when the user just changed the crew, fuel
 * price or vehicle profile (v3 used to silently serve the old plan).
 */
export function isMapCacheFresh(
  cached: { scopeKm: number; inputsHash: string } | null,
  scopeKm: number,
  inputsHash: string,
): boolean {
  return !!cached && cached.scopeKm === scopeKm && cached.inputsHash === inputsHash
}

function cacheKey(tripId: string, version = CACHE_VERSION) {
  return `yatraflow_suggestions_v${version}_${tripId}`
}

/**
 * A cached halt plan is reusable only when it was authored against the same
 * plan inputs the ride reads now (#414). The stamp is the SAME
 * `planInputsHash` the Map freshness gate uses — one hash, never two.
 */
export function isHaltCacheFresh(
  cached: { inputsHash: string } | null,
  inputsHash: string,
): boolean {
  return !!cached && cached.inputsHash === inputsHash
}

/**
 * Drop halt keys that name a day index the trip no longer has (#414). Keys
 * are POSITIONAL day indexes, so a shortened grid leaves tail keys pointing
 * at days that were never re-used — the old zombie behaviour served Day 4's
 * halts on Day 2. The hook owns the keys, so this runs on every shrink path
 * by construction (settings save, a direct reconcile caller, a reload).
 */
export function pruneHaltKeys(
  halts: SuggestionCache['halts'] | undefined,
  dayCount: number,
): SuggestionCache['halts'] {
  if (!halts) return {}
  const next: SuggestionCache['halts'] = {}
  for (const [k, v] of Object.entries(halts)) {
    if (Number(k) < dayCount) next[Number(k)] = v
  }
  return next
}

/** The previous version did not mark which automatic results used provider road data.
 * Preserve manual halt drafts. The Timeline still checks each draft's exact
 * route and settings hash before it shows the draft. */
export function hydrateSuggestionCache(raw: string | null, legacy: string | null, dayCount: number, now = Date.now()): SuggestionCache {
  try {
    const payload = raw ?? legacy
    if (!payload) return { map: null, fraction: null, halts: {} }
    const parsed = JSON.parse(payload) as Partial<SuggestionCache>
    // evict stale entries on load
    const halts: SuggestionCache['halts'] = {}
    for (const [k, v] of Object.entries(parsed.halts ?? {})) {
      if (now - v.ts < CACHE_TTL_MS) halts[Number(k)] = v
    }
    const map = raw && parsed.map && (now - parsed.map.ts < CACHE_TTL_MS) ? parsed.map : null
    const fraction = raw && parsed.fraction && (now - parsed.fraction.ts < CACHE_TTL_MS) ? parsed.fraction : null
    return { map, fraction, halts: pruneHaltKeys(halts, dayCount) }
  } catch {
    return { map: null, fraction: null, halts: {} }
  }
}

function load(tripId: string, dayCount: number): SuggestionCache {
  try {
    const raw = localStorage.getItem(cacheKey(tripId))
    return hydrateSuggestionCache(raw, raw ? null : localStorage.getItem(cacheKey(tripId, CACHE_VERSION - 1)), dayCount)
  } catch {
    return { map: null, fraction: null, halts: {} }
  }
}

function save(tripId: string, cache: SuggestionCache) {
  // Plans and ranked hits can contain live distances and durations.
  if (appRoadMeasurementEnabled()) return
  try {
    localStorage.setItem(cacheKey(tripId), JSON.stringify(cache))
  } catch { /* quota or private mode — silently drop */ }
}

export function useSuggestionCache(id: string, dayCount: number, access?: string) {
  // TripWorkspace can outlive a trip or account switch. Use a fresh cache
  // before the next render so the old owner's rows never appear in Overview.
  const tripId = access == null ? id : JSON.stringify([id, access])
  const [{ loadedFor, mapScanContinuation, nearbyIdeas }, setSession] = useState(() => newSession(tripId))
  const [cache, setCache] = useState<SuggestionCache>(() => load(tripId, dayCount))
  if (loadedFor !== tripId) {
    setSession(newSession(tripId))
    setCache(load(tripId, dayCount))
  }
  // The Map page unmounts when a traveller opens another workspace tab. Keep
  // its completed request promises for this trip's cache lifetime so More can
  // spend only the unused calls after the page mounts again.
  useEffect(() => () => { mapScanContinuation.clear() }, [mapScanContinuation])

  // #414: any shrink of the day grid (settings save, a direct reconcile
  // caller, a remote edit) prunes the tail keys here — one eviction point the
  // hook owns, rather than a prune sprinkled at every caller, so no new
  // caller can reintroduce zombie days.
  useEffect(() => {
    setCache(prev => {
      const halts = pruneHaltKeys(prev.halts, dayCount)
      if (Object.keys(halts).length === Object.keys(prev.halts).length) return prev
      const next: SuggestionCache = { ...prev, halts }
      save(tripId, next)
      return next
    })
  }, [tripId, dayCount])

  const setMapCache = useCallback((segments: SegmentHit[], inputsHash: string, scopeKm: number, plan?: readonly DrivingPlanDay[], evidence?: { storedAt?: number; fetchedAt: number | null; coverage: import('../lib/providers/hits').DiscoveryCoverage | null }) => {
    setCache(prev => {
      const next: SuggestionCache = {
        ...prev,
        map: { segments, plan: plan ? [...plan] : undefined, inputsHash, scopeKm, ts: evidence?.storedAt ?? Date.now(), fetchedAt: evidence?.fetchedAt, coverage: evidence?.coverage ?? undefined },
      }
      save(tripId, next)
      return next
    })
  }, [tripId])

  const setHaltCache = useCallback((dayIndex: number, segments: SegmentHit[], plan: HaltPlanItem[], inputsHash: string) => {
    setCache(prev => {
      const next: SuggestionCache = {
        ...prev,
        halts: { ...prev.halts, [dayIndex]: { segments, plan, inputsHash, ts: Date.now() } },
      }
      save(tripId, next)
      return next
    })
  }, [tripId])

  const setFractionCache = useCallback((hits: PlaceHit[], inputsHash: string, scopeKm: number) => {
    setCache(prev => {
      const next: SuggestionCache = { ...prev, fraction: { hits, inputsHash, scopeKm, ts: Date.now() } }
      save(tripId, next)
      return next
    })
  }, [tripId])

  const clearMap = useCallback(() => {
    mapScanContinuation.clear()
    setCache(prev => {
      const next: SuggestionCache = { ...prev, map: null, fraction: null }
      save(tripId, next)
      return next
    })
  }, [tripId, mapScanContinuation])

  // Memoized so consumers (TimelineTab → memoized DaySection, MapTab) can take
  // this object as a prop without re-rendering on every parent render — the
  // reference only changes when the cache contents (or tripId) actually do.
  return useMemo(() => ({ cache, setMapCache, setFractionCache, setHaltCache, clearMap, mapScanContinuation, nearbyIdeas }),
    [cache, setMapCache, setFractionCache, setHaltCache, clearMap, mapScanContinuation, nearbyIdeas])
}

function newSession(loadedFor: string) {
  return { loadedFor, mapScanContinuation: new MapScanContinuation(), nearbyIdeas: new NearbyIdeas() }
}

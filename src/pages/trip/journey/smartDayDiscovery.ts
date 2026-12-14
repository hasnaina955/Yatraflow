// A day search owns no Map cache. The caller passes this one-day snapshot
// to the shared journey projection only for the open planning preview.
import type { Trip } from '../../../data/types'
import { planInputsHash } from '../../../hooks/useSuggestionCache'
import {
  buildJourney, computeCategoryBias, dayRoadPolyline, groundAssumptions, legKey, type LegEstimate,
} from '../../../lib/engine'
import { haversineKm } from '../../../lib/geo'
import { searchNearbyPoisMulti, type FamilyScanOpts } from '../../../lib/geocode'
import { isWireLocked } from '../../../lib/lockedDay'
import { isAlreadyAdded, isSameEntity, normalizePlaceName, placeIdentity } from '../../../lib/placeIdentity'
import { googleSmartPlaces, googleEnabled, QuotaExhaustedError } from '../../../lib/providers/google'
import {
  anchorHash, asymmetricDetourKm, asymmetricDetourMinutes, corridorAnchors,
  corridorPickCount, hasCoords, polylineKm, routeHash, ROUTE_STRETCH_KM,
  type DiscoveryCoverage, type PlaceHit,
} from '../../../lib/providers/hits'
import { deriveDrivingPlan, isSightCategory, leftoverAsSight } from '../../../lib/ridePlan'
import type { DnaVector } from '../../../lib/tripDna'
import { smartDayFree } from '../../../lib/providers/smartDayFree'
import { reusableMapHits, type SmartDayMapSnapshot } from './smartDayReuse'
import type { CorridorSnapshot } from '../map/corridorSnapshot'
import { DEFAULT_SCOPE_MINUTES, scopeKmForMinutes, type ScopeMinutes } from '../map/minuteScope'
import { dayDiscoveryContext, dayStayBase } from '../map/useCorridorCache'

type Point = { lat: number; lng: number }

export interface SmartDayInput {
  trip: Trip
  dayIndex: number
  identityGeneration: number
  legCorrections?: Record<string, LegEstimate>
  dnaVector?: DnaVector | null
  scopeMinutes?: ScopeMinutes
}

export interface SmartDayResult {
  status: 'idle' | 'scanning' | 'ready' | 'empty' | 'needs-anchor' | 'failed' | 'quota'
  snapshot: CorridorSnapshot | null
  hits: readonly PlaceHit[]
}

function validPoint({ lat, lng }: Point): boolean {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && lat !== 0
    && Number.isFinite(lng) && Math.abs(lng) <= 180 && lng !== 0
}

// A point search without a measured road must use actual stops. In particular,
// never search a point on a straight line between airports or across a lake.
function pointSearchAnchors(points: Point[]): Point[] {
  const distinct = Array.from(new Map(points.map(p => [`${p.lat},${p.lng}`, p])).values())
  if (distinct.length <= 6) return distinct
  return Array.from({ length: 6 }, (_, i) => distinct[Math.round((distinct.length - 1) * i / 5)])
}

// corridorAnchors drops adjacent points within 500 m. A routing provider
// can return a vertex every few metres, which would leave just the origin.
// Compare each vertex to the last one kept, preserving the full road for
// route bias, projection and detour calculations.
function roadSearchAnchors(road: Point[], radiusM: number): Point[] {
  const spaced: Point[] = []
  for (const p of road) {
    const previous = spaced[spaced.length - 1]
    if (!previous || haversineKm(previous.lat, previous.lng, p.lat, p.lng) > 0.5) spaced.push(p)
  }
  return corridorAnchors(spaced, null, radiusM, 6)
}

/** Capture the same route, schedule inputs and preferences the preview will see.
 * A route with no real pin must never use firstFixedPoint's display fallback. */
export function prepareSmartDay(input: SmartDayInput) {
  const { trip, dayIndex, legCorrections, identityGeneration, dnaVector } = input
  const day = trip.days.find(d => d.index === dayIndex)
  if (!day || isWireLocked(day)) return null
  const stops = day.stops.filter(s => s.status !== 'rejected')
  const hotel = dayStayBase(trip, dayIndex)
  const stay = hotel && validPoint(hotel) ? hotel : null
  const pinnedStart = (trip.startLocationCoords && validPoint(trip.startLocationCoords))
    || trip.days.some(d => d.index < dayIndex && !isWireLocked(d)
      && d.stops.some(s => s.status !== 'rejected' && validPoint(s)))
  if (!stops.some(validPoint) && !pinnedStart) return null

  const journey = buildJourney(trip, day, legCorrections)
  const points = journey.points
  // A blank day can still be a drive to the next destination. Only collapse
  // to the stay when the journey actually has no onward leg.
  const anchors = points.length === 1 && stops.length === 0 && stay
    ? [stay]
    : points.filter(p => p.kind !== 'waypoint' && validPoint(p)).map(({ lat, lng }) => ({ lat, lng }))
  if (!anchors.length) return null
  const measured = anchors.length >= 2 && points.every((p, i) =>
    validPoint(p) && p.legIn?.kind !== 'air' && (i === 0 || !legCorrections?.[legKey(points[i - 1], p)]?.estimated))
  const road = measured ? dayRoadPolyline(points, legCorrections) : null
  const routeGeometry = road?.every(validPoint) ? road.map(({ lat, lng }): [number, number] => [lng, lat]) : null
  const routePolyline = routeGeometry ? road : null
  const speedKmph = groundAssumptions(trip).avgSpeedKmph
  const scopeMinutes = input.scopeMinutes ?? DEFAULT_SCOPE_MINUTES
  const scopeKm = scopeKmForMinutes(scopeMinutes)
  const categoryBias = computeCategoryBias(trip)
  const context = dayDiscoveryContext({
    day: { id: day.id, index: dayIndex, stops: stops.filter(validPoint).map(s => ({ ...s, name: s.title })) },
    stayBase: stay, routeGeometry, scopeMinutes, categoryBias, purposes: ['sight', 'meal'],
  })
  const opts: FamilyScanOpts = {
    families: ['nature', 'faith', 'culture'],
    purposes: context.purposes, categoryBias, plannedStops: context.plannedStops,
    homeCenter: null, routeCoords: routeGeometry, spreadKm: ROUTE_STRETCH_KM,
    transportMode: trip.transportMode, travelStyle: trip.travelStyle, travellers: trip.travellers,
    speedKmph, rejectOnFailure: true, ...(dnaVector ? { dnaVector } : {}),
  }
  const providerMode: 'google' | 'free' = googleEnabled() ? 'google' : 'free'
  const inputsHash = planInputsHash({
    ...trip, anchorsHash: anchorHash(anchors), routeHash: routeHash(routeGeometry),
    speedKmph, scopeKm, dnaVector, categoryBias, purposes: context.purposes, families: opts.families,
    dayStartTimes: [journey.startTime], providerMode,
    discoveryContext: JSON.stringify(['timeline', identityGeneration, trip.id, day.id, dayIndex, trip.startDate]),
  })
  // The Map route hash samples the line. Match the whole road here so an
  // intermediate change also invalidates a pending result, even at the same km.
  const key = JSON.stringify([inputsHash, context.key, journey.driveMinutes, journey.distanceKm,
    stops.map(s => [s.id, s.orderInDay, s.visitMinutes, s.status, s.openTime, s.closeTime]),
    trip.fixedCommitments, trip.flights, trip.updatedAt])
  return { key, trip, dayIndex, identityGeneration, providerMode, journey, anchors, routePolyline, inputsHash, opts, scopeKm, scopeMinutes, speedKmph }
}

export type SmartDayQuery = ReturnType<typeof prepareSmartDay>
export type SmartDayPurpose = 'meal' | 'sight'
export interface SmartDayOptions {
  mapSnapshot?: SmartDayMapSnapshot | null
  /** Return only the openings a feasible schedule has not covered yet. */
  assess?: (result: SmartDayResult) => readonly SmartDayPurpose[]
}

// A second provider can return the same venue with a different id. Suppress
// a second suggestion at the same pin without equating two provider records.
function sameVenue(a: PlaceHit, b: PlaceHit): boolean {
  if (isSameEntity(a, b)) return true
  return a.source !== b.source && normalizePlaceName(a.name) === normalizePlaceName(b.name)
    && haversineKm(a.latitude, a.longitude, b.latitude, b.longitude) < 0.1
}

// Keep a whole provider record, including its id and attribution. A duplicate
// with no hours cannot override a known closing time or a split shift.
function hoursEvidence(hit: PlaceHit): number {
  if (hit.hours?.observed?.dates?.length) return 3
  if (hit.hours?.pattern?.length || hit.hours?.observed?.intervals.length) return 2
  return hit.openTime || hit.closeTime ? 1 : 0
}

function gapsWithoutSchedule(result: SmartDayResult): SmartDayPurpose[] {
  const kinds = new Set(result.hits.map(hit => hit.category))
  const gaps: SmartDayPurpose[] = []
  if ([...kinds].filter(isSightCategory).length < 2) gaps.push('sight')
  if (!kinds.has('food') && !kinds.has('cafe')) gaps.push('meal')
  return gaps
}

export async function discoverSmartDay(
  query: SmartDayQuery,
  signal: AbortSignal,
  search?: typeof searchNearbyPoisMulti,
  options: SmartDayOptions = {},
): Promise<SmartDayResult> {
  signal.throwIfAborted()
  if (!query) return { status: 'needs-anchor', snapshot: null, hits: [] }
  const { routePolyline, anchors, opts, scopeKm, providerMode } = query
  const radiusM = scopeKm * 1000
  const locations = routePolyline ? roadSearchAnchors(routePolyline, radiusM) : pointSearchAnchors(anchors)
  const count = corridorPickCount(polylineKm(opts.routeCoords))
  const assess = options.assess ?? gapsWithoutSchedule
  const pool = reusableMapHits(query, options.mapSnapshot)
  let coverage: DiscoveryCoverage | null = null
  if (pool.length) {
    const fromMap = candidates(query, pool, options.mapSnapshot?.coverage ?? null)
    if (fromMap.hits.length && !assess(fromMap).length) return fromMap
  }

  // The regular facade can launch many Google queries for each anchor. On
  // Google-enabled trips use a bounded free lookup and explicitly budget
  // any follow-up. A failed free provider cannot erase usable Map results.
  const google = providerMode === 'google'
  const lookup = search ?? (google ? smartDayFree : searchNearbyPoisMulti)
  let failure: 'failed' | 'quota' | undefined
  try {
    const nearby = await lookup(locations, radiusM, count, {
      ...opts, signal, onCoverage: value => { coverage = value },
    })
    pool.push(...nearby.slice(0, count))
  } catch (error) {
    failure = error instanceof QuotaExhaustedError ? 'quota' : 'failed'
  }
  signal.throwIfAborted()
  let result = candidates(query, pool, coverage)
  // Unmeasured drives cannot stage a preview. Avoid a paid point search
  // for every stop. A single base can use one circle when the writer is ready.
  const point = !routePolyline && locations.length === 1 ? locations[0] : undefined
  if (google && (routePolyline || point)) {
    const gaps = assess(result)
    const requests = (['sight', 'meal'] as const).filter(kind => gaps.includes(kind))
    signal.throwIfAborted()
    const batches = await Promise.allSettled(requests.map(kind => googleSmartPlaces({
      query: kind, routeCoords: opts.routeCoords, point, radiusM, signal,
    })))
    signal.throwIfAborted()
    const extra: PlaceHit[] = []
    for (const batch of batches) {
      if (batch.status === 'fulfilled') extra.push(...batch.value)
      else if (batch.reason instanceof QuotaExhaustedError) failure = 'quota'
      else failure ??= 'failed'
    }
    if (extra.length) result = candidates(query, [...pool, ...extra], coverage)
  }
  if (failure && !result.hits.length) return { status: failure, snapshot: null, hits: [] }
  return result
}

/** Assign every source to today's schedule with the same detour and identity rules. */
function candidates(
  query: NonNullable<SmartDayQuery>, pool: readonly PlaceHit[], coverage: DiscoveryCoverage | null,
): SmartDayResult {
  const { trip, dayIndex, journey, anchors, routePolyline, inputsHash, scopeKm, scopeMinutes, speedKmph } = query
  const detourMinFor = (hit: PlaceHit) => asymmetricDetourMinutes(hit, anchors, routePolyline, speedKmph)
  const detourKmFor = (hit: PlaceHit) => asymmetricDetourKm(hit, anchors, routePolyline)
  const presence = placeIdentity(trip)
  const scheduled = placeIdentity({ days: trip.days.filter(d => d.index === dayIndex) })
  const planned: PlaceHit[] = []
  const hits: PlaceHit[] = []
  for (const hit of pool) {
    if (hit.kind !== 'poi' || hit.isPopulatedPlace || hit.category === 'travel' || !hit.name?.trim() || !hasCoords(hit)
      || Math.abs(hit.latitude) > 90 || Math.abs(hit.longitude) > 180) continue
    if (!isSightCategory(hit.category) && hit.category !== 'food' && hit.category !== 'cafe') continue
    if (isAlreadyAdded(hit, presence)) {
      // Only the current day's own stop may carry its cost into the
      // detour budget. Never offer it as a new candidate.
      if (isAlreadyAdded(hit, scheduled)
        && !planned.some(other => isSameEntity(other, hit))) planned.push(hit)
      continue
    }
    const cost = detourMinFor(hit)
    if (cost != null && cost > scopeMinutes) continue
    const index = hits.findIndex(other => sameVenue(other, hit))
    if (index < 0) hits.push(hit)
    else if (cost != null && (detourMinFor(hits[index]) == null ||
      hoursEvidence(hit) > hoursEvidence(hits[index]))) hits[index] = hit
  }
  // Food stays in the slot pool. It must pass the shared meal window and
  // opening-hours checks, never appear as a generic sightseeing suggestion.
  const pois = leftoverAsSight([...hits, ...planned], [], anchors, { routePolyline: routePolyline ?? undefined }, pool.length)
  const distance = journey.distanceKm
  const snapshot: CorridorSnapshot = {
    tripId: trip.id, inputsHash, scopeKm, discoveryDayIndex: dayIndex, source: 'scan', status: 'ready',
    anchors, routePolyline, altPool: hits, pois, detourMinFor, detourKmFor,
    drivingPlan: deriveDrivingPlan({
      totalKm: distance, driveMinutes: journey.driveMinutes, dayStart: journey.startTime,
      transportMode: trip.transportMode, drivesPart: trip.drivesPart, travelStyle: trip.travelStyle,
      driverCount: trip.driverCount, hasVulnerable: trip.hasVulnerable,
    }),
    dayAttribution: {
      dayForKm: () => dayIndex,
      dayOfSegment: () => dayIndex,
      daySpanKm: index => index === dayIndex ? { fromKm: 0, toKm: distance } : null,
    },
    dayAttributionKey: JSON.stringify([dayIndex, distance]),
    heldBackIds: new Set(), fetchedAt: Date.now(), coverage,
  }
  return { status: hits.length ? 'ready' : 'empty', snapshot, hits }
}

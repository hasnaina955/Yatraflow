import type { Trip } from '../../../data/types'
import { haversineKm } from '../../../lib/geo'
import { isAlreadyAdded, isSameEntity, placeIdentity } from '../../../lib/placeIdentity'
import { asymmetricDetourMinutes, distToNearest, hasCoords, spurKm, type PlaceHit } from '../../../lib/providers/hits'
import { isSightCategory } from '../../../lib/ridePlan'
import type { CorridorSnapshot } from '../map/corridorSnapshot'
import type { SmartDayQuery } from './smartDayDiscovery'

/** Capture these facts when Map publishes its result, before switching tabs. */
export type SmartDayMapSnapshot = CorridorSnapshot & {
  readonly identityGeneration: number
  readonly providerMode: 'google' | 'free'
  readonly tripRevision?: Trip['updatedAt']
}

export const MAP_FRESH_MS = 15 * 60_000
type Point = { lat: number; lng: number }

function samePoint(a: Point, b: Point) {
  return a.lat === b.lat && a.lng === b.lng
}

/** Map concatenates all legs. dayRoadPolyline drops a duplicate junction
 * within 20 m. Check the route direction and each bend. */
function containsDay(road: readonly Point[], day: readonly Point[]): boolean {
  for (let start = 0; start <= road.length - day.length; start++) {
    if (!samePoint(road[start], day[0])) continue
    let j = 1
    for (let i = start + 1; i < road.length && j < day.length; i++) {
      const p = road[i]
      if (samePoint(p, day[j])) { j++; continue }
      const last = day[j - 1]
      if (haversineKm(last.lat, last.lng, p.lat, p.lng) >= 0.02) break
    }
    if (j === day.length) return true
  }
  return false
}

/** Keep place facts. Map's clocks, positions and detours refer to the
 * entire journey and can put a place beside a different day's road. */
function onThisDay(hit: PlaceHit, query: NonNullable<SmartDayQuery>): PlaceHit | null {
  const { routePolyline, anchors, scopeKm, scopeMinutes, speedKmph } = query
  const distance = routePolyline ? spurKm(hit, routePolyline) : distToNearest(hit, anchors) / 1000
  if (distance == null || !Number.isFinite(distance) || distance > scopeKm) return null
  const place = { ...hit }
  delete place.measuredRoadFact
  delete place.plannedStartMin
  delete place.haltPurpose
  delete place.legKm
  delete place.legMinutes
  delete place.alongRouteKm
  delete place.cumKm
  place.offRouteKm = distance
  const minutes = asymmetricDetourMinutes(place, anchors, routePolyline, speedKmph)
  return minutes != null && minutes <= scopeMinutes ? place : null
}

/** Use the active Map result only. Never promote persisted or retained
 * rows to a new scan. The planner still checks actual arrivals and costs. */
export function reusableMapHits(
  query: SmartDayQuery,
  snapshot: SmartDayMapSnapshot | null | undefined,
  now = Date.now(),
): PlaceHit[] {
  if (!query || !snapshot || snapshot.source !== 'scan' || snapshot.status !== 'ready') return []
  const { trip, dayIndex, routePolyline } = query
  const { fetchedAt, discoveryDayIndex } = snapshot
  if (snapshot.tripId !== trip.id || snapshot.tripRevision == null || snapshot.tripRevision !== trip.updatedAt ||
    snapshot.identityGeneration !== query.identityGeneration || snapshot.providerMode !== query.providerMode ||
    !snapshot.inputsHash || snapshot.scopeKm !== query.scopeKm ||
    fetchedAt == null || !Number.isFinite(fetchedAt) || now < fetchedAt || now - fetchedAt >= MAP_FRESH_MS ||
    (discoveryDayIndex != null && discoveryDayIndex !== dayIndex)) return []
  if (routePolyline && (!snapshot.routePolyline || !containsDay(snapshot.routePolyline, routePolyline))) return []
  if (!routePolyline && discoveryDayIndex == null) return []

  // altPool contains the same hit references as pois, except for places
  // the traveller dismissed, staged or already added.
  const live = new Set(snapshot.altPool)
  const presence = placeIdentity(trip)
  const dayPresence = placeIdentity({ days: trip.days.filter(d => d.index === dayIndex) })
  const hits: PlaceHit[] = []
  for (const row of snapshot.pois) {
    const hit = row.hit
    if (!hit || hit.kind !== 'poi' || hit.isPopulatedPlace || !hit.name?.trim() || !hasCoords(hit) ||
      Math.abs(hit.latitude) > 90 || Math.abs(hit.longitude) > 180 ||
      (hit.source === 'google' && query.providerMode !== 'google') ||
      hit.category === 'travel' || !(isSightCategory(hit.category) || hit.category === 'food' || hit.category === 'cafe')) continue
    if (discoveryDayIndex == null && snapshot.dayAttribution.dayOfSegment(row) !== dayIndex) continue
    // A planned sight stays available solely for discovery's detour budget.
    if (isAlreadyAdded(hit, presence)) {
      if (!isAlreadyAdded(hit, dayPresence)) continue
    } else if (!live.has(hit) || snapshot.heldBackIds.has(String(hit.id))) continue
    const place = onThisDay(hit, query)
    if (place && !hits.some(other => isSameEntity(other, place))) hits.push(place)
  }
  return hits
}

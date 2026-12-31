import type { ItineraryStop, Trip } from '../../../data/types'
import { buildJourney, type Journey } from '../../../lib/engine'
import { haversineKm } from '../../../lib/geo'
import { projectOntoPolyline, type PlaceHit } from '../../../lib/providers/hits'
import { stopsInOrder } from '../../../lib/stopOrder'

type BreakStop = { km: number; stop: Omit<ItineraryStop, 'id' | 'orderInDay'> }

// Use the planner's leg distances, including recorded drives, on the trip pins.
// Each visit has its own position even when two stops share coordinates.
function breakPositions(journey: Journey) {
  let km = 0
  return journey.points.map(point => {
    km += point.legIn?.distanceKm ?? 0
    return { point, km }
  })
}

export function breakPointAtKm(journey: Journey, km: number) {
  const positions = breakPositions(journey)
  for (let i = 1; i < positions.length; i++) {
    const a = positions[i - 1]
    const b = positions[i]
    if (km > b.km || b.km === a.km) continue
    const fraction = (km - a.km) / (b.km - a.km)
    return {
      lat: a.point.lat + fraction * (b.point.lat - a.point.lat),
      lng: a.point.lng + fraction * (b.point.lng - a.point.lng),
    }
  }
  // The last whole kilometre can round up past the exact end.
  const { lat, lng } = positions[positions.length - 1].point
  return { lat, lng }
}

/** Place a slack pick at the same fraction of the nearest leg as its pin. */
export function slackBreakKm(journey: Journey, hit: Pick<PlaceHit, 'latitude' | 'longitude'>) {
  const positions = breakPositions(journey)
  let nearest = Infinity
  let km = 0
  for (let i = 1; i < positions.length; i++) {
    const a = positions[i - 1]
    const b = positions[i]
    const snap = projectOntoPolyline(hit, [a.point, b.point])
    if (!snap) continue
    const distance = haversineKm(hit.latitude, hit.longitude, snap.lngLat[1], snap.lngLat[0])
    if (distance >= nearest) continue
    nearest = distance
    const length = haversineKm(a.point.lat, a.point.lng, b.point.lat, b.point.lng)
    km = a.km + (length ? snap.km / length : 0) * (b.km - a.km)
  }
  return km
}

/** The planner and impact preview must visit the same stops in the same
 * order. A real detour or even splitting one estimated leg can change travel
 * time. Only the write path allocates pending stop IDs. */
export function stopsWithBreaks(
  trip: Trip, day: Trip['days'][number], halts: BreakStop[],
  makeId: (index: number) => string = index => `break-preview-${index}`,
): ItineraryStop[] {
  const journey = buildJourney(trip, day)
  const arrivals = new Map<string, number>()
  for (const { point, km } of breakPositions(journey)) {
    if (!point.synthesized && point.legIn) arrivals.set(point.stop.id, km)
  }
  const additions = halts.map(({ km, stop }, index) => ({
    km: Math.min(km, journey.distanceKm), stop: { ...stop, id: makeId(index), orderInDay: 0 },
  })).sort((a, b) => a.km - b.km)
  const merged: ItineraryStop[] = []
  let next = 0
  for (const stop of stopsInOrder(day)) {
    const arrival = arrivals.get(stop.id)
    while (arrival != null && next < additions.length && additions[next].km <= arrival) {
      merged.push(additions[next++].stop)
    }
    merged.push(stop)
  }
  // A synthesized destination (such as the ride home) has no stored row.
  for (; next < additions.length; next++) merged.push(additions[next].stop)
  return merged.map((stop, index) => ({ ...stop, orderInDay: index + 1 }))
}

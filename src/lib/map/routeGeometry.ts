import { airLegGeometry, dayRoadPolyline, legKey, type JourneyPoint, type LegEstimate } from '../engine'
import { sliceRoadBetween } from '../mapStyles/routeTreatment'
import type { MapRoadSegments } from '../tripRoad'

type LngLat = [number, number]
type DayRoutes = Record<string, JourneyPoint[] | null>

/** Keep ground transfers separate so the map can show them as estimates. */
export function flightRoutePaint(routes: DayRoutes, day: number | 'all') {
  const arcs: LngLat[][] = []
  const ground: LngLat[][] = []
  for (const points of day === 'all' ? Object.values(routes) : [routes[day]]) {
    if (!points) continue
    let run: LngLat[] = []
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]
      const b = points[i]
      if (b.legIn?.kind === 'air') {
        run = []
        arcs.push(airLegGeometry(a, b).map(p => [p.lng, p.lat]))
      } else {
        if (!run.length) {
          run.push([a.lng, a.lat])
          ground.push(run)
        }
        run.push([b.lng, b.lat])
      }
    }
  }
  return arcs.length ? { arcs, ground } : null
}

/** Use the exact legs when available. A partial chain can include straight estimates. */
export function sharedDayRoad(
  ride: JourneyPoint[],
  corrections: Record<string, LegEstimate> | undefined,
  road: LngLat[] | null,
  segments: MapRoadSegments | null,
): LngLat[] | null {
  if (ride.length < 2) return null
  if (!corrections) {
    if (segments?.estimated.length) return null
    return sliceRoadBetween(road, ride[0], ride[ride.length - 1])
  }
  for (let i = 1; i < ride.length; i++) {
    if (corrections[legKey(ride[i - 1], ride[i])]?.estimated) return null
  }
  return dayRoadPolyline(ride, corrections)?.map(p => [p.lng, p.lat] as LngLat) ?? null
}

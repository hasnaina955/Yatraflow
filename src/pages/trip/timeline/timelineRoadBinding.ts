// ============ Timeline measured-road binding builder (#08 S2) ============
// One pure production-called gate over the canonical placementRoadFacts. No
// second road grader and no provider/routing call. An unmeasured, pending,
// failed, stale-chain or air road returns null. An estimate-only road returns
// null too, unless road measurement is off (#791). Each captured leg keeps its
// own source, so an estimated binding never equals a measured one.
import type { Trip } from '../../../data/types'
import type { TripRoadView } from '../../../lib/tripRoad'
import { placementRoadFacts } from '../map/mapTabPipeline'
import { captureWriterRoadBinding, type WriterRoadBinding } from '../map/writerRoadBinding'

export interface TimelineRoadBindingInput {
  trip: Trip
  road: Pick<TripRoadView, 'status' | 'chain' | 'legs'>
  hasLine: boolean
}

export function buildTimelineRoadBinding(input: TimelineRoadBindingInput): WriterRoadBinding | null {
  const { trip, road, hasLine } = input
  if (!road.chain || !road.legs || road.legs.length === 0) return null
  const grade = placementRoadFacts({ trip, road, hasLine })
  if (grade.routeKey === null) return null
  // A measured claim needs at least one leg from a road provider.
  if (grade.measured && !road.legs.some(leg => leg.source !== 'estimate')) return null
  return captureWriterRoadBinding({
    tripId: trip.id,
    routeKey: grade.routeKey,
    chainPoints: road.chain.points,
    legs: road.legs.map(leg => ({
      distanceKm: leg.distanceKm,
      durationMinutes: leg.durationMinutes,
      source: leg.source,
      geometry: leg.geometry.map(([lng, lat]) => ({ lat, lng })),
    })),
  })
}

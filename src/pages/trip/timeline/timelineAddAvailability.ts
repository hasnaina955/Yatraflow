// ============ Covered Add availability from the measured road grade (#08) ============
// The Workspace grades the road once with the canonical placementRoadFacts.
// This module maps that grade to one typed reason. It starts no routing call.
// It grades no road and changes no gate, writer or policy. A disabled Add
// stays disabled. The type comes from the canonical grade, not a second one.
import type { PlacementRoadGrade, RoadUnmeasuredReason } from '../map/mapTabPipeline'

/** Typed reason the covered Add is unavailable. */
export type TimelineAddAvailability =
  | { kind: 'available' }
  | { kind: 'road-unmeasured'; reason: RoadUnmeasuredReason }

// Each card receives the verdict. A new measurement with the same verdict
// can keep the object. The writer still receives its own road binding.
const available = { kind: 'available' } as const
const unavailable = (reason: RoadUnmeasuredReason) => ({ kind: 'road-unmeasured', reason } as const)
const reasons = {
  'air-journey': unavailable('air-journey'),
  pending: unavailable('pending'),
  failed: unavailable('failed'),
  'no-measurement': unavailable('no-measurement'),
  'estimate-only': unavailable('estimate-only'),
  'stale-chain': unavailable('stale-chain'),
  'no-line': unavailable('no-line'),
  'no-pins': unavailable('no-pins'),
} satisfies Record<RoadUnmeasuredReason, TimelineAddAvailability>

/** Map one already-computed grade to a typed availability. This is a
 *  presentation mapping, not a second grader. The route key comes only
 *  from placementRoadFacts. A missing grade reads as no measurement. */
export function timelineAddAvailability(grade: PlacementRoadGrade | null): TimelineAddAvailability {
  if (!grade) return reasons['no-measurement']
  return grade.routeKey === null ? reasons[grade.reason] : available
}

/** Truthful copy per canonical reason. Each line names the road state and the
 *  recovery. No line claims the shared writer is disconnected. */
export const TIMELINE_ADD_UNAVAILABLE_COPY: Record<RoadUnmeasuredReason, string> = {
  'air-journey': 'This trip is by air. You cannot add a place along a drive.',
  'pending': 'The route is still being measured. Add this place after the measurement finishes.',
  'failed': 'The route measurement failed. Measure the route on the Map before adding a place.',
  'no-measurement': 'The road is not measured yet. Measure the route on the Map before adding a place.',
  'estimate-only': 'This drive is only a straight-line estimate. Measure the route on the Map before adding a place.',
  'stale-chain': 'The measured route is out of date. Measure the route again before adding a place.',
  'no-line': 'The measured route has no drawn line. Add this place once the route shows on the Map.',
  'no-pins': 'Pin at least two different places on this trip before adding a place along the route.',
}

/** The visible typed reason for an unmeasured road, or null when the road is
 *  measured. The panel shows this line when the covered Add is disabled. */
export function timelineAddUnavailableCopy(
  availability: TimelineAddAvailability | null | undefined,
): string | null {
  if (!availability || availability.kind === 'available') return null
  return TIMELINE_ADD_UNAVAILABLE_COPY[availability.reason]
}

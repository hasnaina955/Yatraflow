// Smart day uses the same placement for ranking and for the impact preview.
// The ranking pass has no resolver, reservations, stop ID allocation or writes.
import type { Trip } from '../../../data/types'
import type { JourneyRow } from '../../../lib/journeyProjection'
import type { SmartDayPreview as DayPreview } from '../../../lib/smartDayPlan'
import type { PlaceHit } from '../../../lib/providers/hits'
import {
  planWriterDay, sameStopContent, stageWriterPicks, writerContextFor, type WriterPlannedItem,
} from '../map/mapWriterActions'
import { poiVisitMinutes } from '../map/pageHelpers'
import {
  projectedPickFor, projectedWriterDeps, type TimelineProjectedPick, type TimelineProjectedWriterConfig,
} from './timelineProjectedWriter'
import type { TimelineWriterController } from './timelineWriterController'

type ProjectionConfig = Pick<TimelineProjectedWriterConfig, 'trip' | 'road' | 'poiVisitMinutes'>

export interface SmartDayPreview extends DayPreview {
  /** Keep these facts with the selection. A hand-built preview cannot be staged. */
  review?: {
    base: string
    routeKey: string
    generation?: string
    evidence: readonly string[]
  }
}

function picksFor(trip: Trip, rows: readonly JourneyRow[], dayIndex: number) {
  const context = writerContextFor(trip, dayIndex)
  if (!context?.dayId || !rows.length) return null
  const slots = new Set<string>()
  const picks: TimelineProjectedPick[] = []
  for (const row of rows) {
    if (!row.actions.add || !row.actions.preview || row.stopId != null || row.vote ||
        row.freshness === 'stale' || (row.slotRef?.key ?? null) !== row.slotKey || row.tripId !== trip.id ||
        row.dayIndex !== dayIndex || row.dayId !== context.dayId) return null
    const pick = projectedPickFor(row, dayIndex, trip.id)
    if (!pick || pick.dayId !== context.dayId) return null
    if (pick.slotKey) {
      if (slots.has(pick.slotKey)) return null
      slots.add(pick.slotKey)
    }
    // Leave the traveller’s notes empty for a new suggestion.
    picks.push({ ...pick, notes: '' })
  }
  return { context, picks }
}

// Snapshot the schedule at review time. A later mutation of the provider
// result must invalidate the preview even if both stops share the same data.
function timingEvidence(row: JourneyRow, hit: PlaceHit): string {
  return JSON.stringify([
    row.slotKey, row.windowMin, row.detourMin,
    hit.id, hit.hours, hit.measuredRoadFact, hit.offRouteKm, hit.plannedStartMin,
  ])
}

/** Cache snap distances only for this exact trip and measured road. A search
 *  can test several combinations of the same small set of candidates. */
export function createSmartDayProjection(config: ProjectionConfig) {
  const { trip, road } = config
  const km = new Map<string, number | null>()
  const routeKmOf = (lat: number, lng: number) => {
    const key = `${lat},${lng}`
    if (!km.has(key)) km.set(key, road.routeKmOf(lat, lng))
    return km.get(key) ?? null
  }
  let base: string | undefined
  return (rows: readonly JourneyRow[], dayIndex: number): SmartDayPreview | null => {
    if (!road.road?.routeKey) return null
    const request = picksFor(trip, rows, dayIndex)
    if (!request?.context.dayId) return null
    const { context, picks } = request
    const entries = picks.map((pick, index) => ({
      ...pick, itemId: String(index), stopId: `smart-day-preview-${index}`,
    }))
    const { result, planned } = planWriterDay({
      trip, context, dayId: request.context.dayId, dayIndex, operationId: 'smart-day-preview',
      entries, routeKmOf, road: road.road, poiVisitMinutes: config.poiVisitMinutes ?? poiVisitMinutes,
    })
    if (!result || planned.length !== picks.length) return null
    base ??= JSON.stringify(trip)
    return {
      proposedTrip: result.proposedTrip,
      stopIds: entries.map(entry => entry.stopId),
      review: {
        base, routeKey: road.road.routeKey, generation: road.binding?.generation,
        evidence: rows.map(row => timingEvidence(row, row.hit)),
      },
    }
  }
}

function matchesReview(
  planned: readonly WriterPlannedItem[], preview: SmartDayPreview, dayId: string, rows: readonly JourneyRow[],
): boolean {
  const { stopIds, review } = preview
  if (!review || planned.length !== stopIds.length || review.evidence.length !== planned.length) return false
  const day = preview.proposedTrip.days.find(d => d.id === dayId)
  if (!day) return false
  return planned.every(({ plan, hit }, index) => {
    const expected = day.stops[plan.insertAt]
    if (!expected || expected.id !== stopIds[index] || expected.orderInDay !== plan.stop.orderInDay) return false
    if (review.evidence[index] !== timingEvidence(rows[index], hit)) return false
    // A provider may supply a longer description. The resolved visit, pin,
    // provider identity, hours and order must still match the reviewed stop.
    return sameStopContent({
      ...plan.stop, id: expected.id, description: expected.description, locationName: expected.locationName,
    }, expected)
  })
}

const REVIEW_AGAIN = 'The trip or a suggested stop changed. Review the day again.'
const BUSY = 'Finish the current change before planning this day.'

/** Stage one impact preview. The usual Keep, discard, partial receipt, retry
 *  and guarded undo paths remain the only owners of the save. */
export async function runTimelineSmartDay(input: {
  controller: TimelineWriterController
  config: TimelineProjectedWriterConfig
  rows: readonly JourneyRow[]
  dayIndex: number
  preview: SmartDayPreview
  signal?: AbortSignal
}): Promise<boolean> {
  const { controller, config, rows, dayIndex, preview } = input
  if (input.signal?.aborted || controller.getSnapshot().busy) return false
  if (controller.currentTicket() || controller.hasUnresolved()) {
    controller.refuse('Resolve the unconfirmed save before planning another day.')
    return false
  }
  const current = controller.currentIdentity()
  const capture = controller.capture(config, {
    tripId: current.tripId || config.trip.id, identityGeneration: current.identityGeneration,
  })
  const owns = () => {
    const live = controller.currentIdentity()
    return live.tripId === current.tripId && live.identityGeneration === current.identityGeneration
  }
  const review = preview.review
  const matchesBase = () => review && config.road.road?.routeKey === review.routeKey &&
    config.road.binding?.generation === review.generation && JSON.stringify(config.currentTrip()) === review.base
  const request = picksFor(config.trip, rows, dayIndex)
  const dayId = request?.context.dayId
  if (!request || !dayId || capture.tripId !== config.trip.id || !matchesBase() ||
      preview.stopIds.length !== rows.length || config.canStageSmartDay?.() === false ||
      rows.some((row, index) => review?.evidence[index] !== timingEvidence(row, row.hit))) {
    controller.refuse(REVIEW_AGAIN)
    return false
  }

  controller.begin()
  try {
    const deps = projectedWriterDeps(config, completion =>
      controller.settle(capture, completion, controller.currentIdentity()))
    deps.onOperationStart = operationId => controller.bind(capture, operationId)
    deps.acceptPlan = planned => !input.signal?.aborted && owns() && config.canStageSmartDay?.() !== false &&
      !!matchesBase() && matchesReview(planned, preview, dayId, rows)
    const result = await stageWriterPicks(deps, { ...request, intent: 'batch', allowRepeatVisit: false })
    if (result.status === 'staged') return true
    if (!input.signal?.aborted && owns()) controller.refuse(result.reason === 'gate-busy' ? BUSY : REVIEW_AGAIN)
  } catch {
    if (!input.signal?.aborted && owns()) controller.refuse('The preview could not start. Try planning the day again.')
  } finally {
    if (owns()) controller.finish()
  }
  return false
}

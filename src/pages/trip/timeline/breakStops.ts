import type { ItineraryStop, Trip } from '../../../data/types'
import { buildJourney, dayRoadPolyline, type LegEstimate } from '../../../lib/engine'
import { kmFromStartForHit } from '../../../lib/providers/hits'

type BreakStop = { km: number; stop: Omit<ItineraryStop, 'id' | 'orderInDay'> }

/** The planner and impact preview must visit the same stops in the same
 * order. A real detour or even splitting one estimated leg can change travel
 * time. Only the write path should allocate pending stop IDs. */
export function stopsWithBreaks(
  trip: Trip, day: Trip['days'][number], halts: BreakStop[],
  corrections?: Record<string, LegEstimate>,
  makeId: (index: number) => string = index => `break-preview-${index}`,
): ItineraryStop[] {
  const journey = buildJourney(trip, day, corrections)
  const road = dayRoadPolyline(journey.points, corrections) ?? journey.points
  const merged = [
    ...day.stops.map(stop => ({
      km: kmFromStartForHit({ latitude: stop.lat, longitude: stop.lng }, road) ?? 0,
      stop,
    })),
    ...halts.map(({ km, stop }, index) => ({ km, stop: { ...stop, id: makeId(index) } })),
  ]
  return merged.sort((a, b) => a.km - b.km)
    .map(({ stop }, index) => ({ ...stop, orderInDay: index + 1 }))
}

// ============ Train windows: where they go and how they look ============
// A window stands for a train departure the trip already stores. The app knows
// when a train leaves and not when it arrives, so nothing here names an arrival.
import type { FixedCommitment } from '../data/types'
import { hmToMinutes } from './engine'
import { validHM } from './timefmt'

export type RailSky = 'day' | 'dusk' | 'night'

export interface RailRide {
  id: string
  title: string
  /** The departure as "HH:MM". */
  time: string
  sky: RailSky
  /** The stop the departure is linked to. */
  from: string | null
  /** The stop after it on the same day. */
  next: string | null
}

export function railSky(time: string): RailSky {
  const hour = Math.floor(hmToMinutes(time) / 60)
  if (hour >= 7 && hour < 17) return 'day'
  return hour === 5 || hour === 6 || hour === 17 || hour === 18 ? 'dusk' : 'night'
}

/**
 * Each ride, by the stop it follows. A ride with no stop on the day, or with a
 * link that no longer exists, goes under the null key, at the end of the day. A
 * departure with no valid clock gets no window.
 */
export function railRides(
  stops: ReadonlyArray<{ id: string; title: string; status: string; auto?: boolean }>,
  commitments: readonly FixedCommitment[],
): Map<string | null, RailRide[]> {
  const rides = new Map<string | null, RailRide[]>()
  const live = stops.filter(stop => stop.status !== 'rejected')
  const trains = commitments
    .map(commitment => ({ commitment, time: validHM(commitment.time) }))
    .filter((train): train is { commitment: FixedCommitment; time: string } => train.commitment.type === 'train-departure' && train.time != null)
    .sort((a, b) => hmToMinutes(a.time) - hmToMinutes(b.time))
  for (const { commitment, time } of trains) {
    const at = commitment.stopId == null ? -1 : live.findIndex(stop => String(stop.id) === String(commitment.stopId))
    const from = at >= 0 && live[at].auto !== true ? live[at] : null
    const key = from ? String(from.id) : null
    const ride: RailRide = {
      id: String(commitment.id), title: commitment.title, time, sky: railSky(time),
      from: from?.title ?? null, next: from ? live[at + 1]?.title ?? null : null,
    }
    rides.set(key, [...rides.get(key) ?? [], ride])
  }
  return rides
}

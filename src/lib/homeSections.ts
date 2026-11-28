// ============ Native Home: the Upcoming and Earlier split (row 27c) ============
// One pure rule for which Home section a trip belongs to. It reads `statusOf`
// from the My trips page, so Home and My trips cannot disagree about whether a
// trip has ended. Node-testable: no React, no store.
//
//   The Upcoming section: a trip that is live now, or starts today or later.
//             Nearest start first, so a live trip leads.
//   Earlier   a trip that ended before today, newest end first. A trip with no
//             usable dates has no end to sort by. It follows the ended trips,
//             most recently edited first, which is where the Home list put it
//             before it had sections.
//
// The date window is the shared one: a trip with no end date ends on its start
// date (the same fallback `tripPhase` uses), so a one-day trip is live all day.

import type { Trip } from '../data/types'
import { statusOf } from './tripsPage'

export type HomeSectionTrip = Pick<Trip, 'startDate' | 'endDate' | 'updatedAt'>

export interface HomeSections<T> {
  upcoming: T[]
  earlier: T[]
}

/** The end day the section rule reads: the end date, else the start date. */
function endDay(trip: HomeSectionTrip): string {
  return trip.endDate || trip.startDate
}

/** Newest edit first. The tie-break for every list, so the order is stable. */
function byRecency(a: HomeSectionTrip, b: HomeSectionTrip): number {
  return b.updatedAt - a.updatedAt
}

/** Split trips into the two Home sections. Pure: the input is not changed. */
export function splitHomeTrips<T extends HomeSectionTrip>(trips: readonly T[], now: Date = new Date()): HomeSections<T> {
  const upcoming: T[] = []
  const ended: T[] = []
  const undated: T[] = []
  for (const trip of trips) {
    const status = statusOf({ startDate: trip.startDate, endDate: endDay(trip) }, now)
    if (status === 'live' || status === 'upcoming') upcoming.push(trip)
    else if (status === 'past') ended.push(trip)
    else undated.push(trip)
  }
  // yyyy-mm-dd strings sort in date order. `statusOf` has already checked that
  // every date in the first two lists is a real calendar date.
  upcoming.sort((a, b) => a.startDate.localeCompare(b.startDate) || byRecency(a, b))
  ended.sort((a, b) => endDay(b).localeCompare(endDay(a)) || byRecency(a, b))
  undated.sort(byRecency)
  return { upcoming, earlier: [...ended, ...undated] }
}

/** Keep the first `limit` rows across both sections, Upcoming first. `hidden`
 *  counts the rows cut, so the page can say there are more. */
export function capHomeSections<T>(sections: HomeSections<T>, limit: number): HomeSections<T> & { hidden: number } {
  const room = Math.max(0, Math.floor(limit))
  const upcoming = sections.upcoming.slice(0, room)
  const earlier = sections.earlier.slice(0, Math.max(0, room - upcoming.length))
  const hidden = sections.upcoming.length + sections.earlier.length - upcoming.length - earlier.length
  return { upcoming, earlier, hidden }
}

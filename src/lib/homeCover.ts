// ============ App Home — which cover a trip shows ============
// The Home hero and the row thumb draw the same painted region art as every
// other screen. This is the pure choice, kept out of the component so a test
// can pin the order:
//   1. the planner's own cover image,
//   2. the painted region art (`coverFor`: place layer, region, road or city),
//   3. the emoji the planner chose, only when no painted art resolves,
//   4. the SVG motif.
import type { Trip } from '../data/types'
import { coverFor, isChosenCoverEmoji } from './regionArt'
import { regionFor } from './tripsPage'

export type HomeCover =
  | { kind: 'user'; url: string }
  | { kind: 'art'; id: string }
  | { kind: 'emoji'; emoji: string }
  | { kind: 'motif' }

export function homeCoverFor(
  trip: Pick<Trip, 'id' | 'destinations' | 'startLocation' | 'coverImageUrl' | 'coverEmoji'>,
): HomeCover {
  const choice = coverFor({
    userCover: trip.coverImageUrl,
    region: regionFor(trip),
    seed: trip.id,
    placeCount: trip.destinations?.length ?? 0,
    destinations: trip.destinations,
    startLocation: trip.startLocation,
  })
  if (choice?.kind === 'user') return { kind: 'user', url: choice.url }
  if (choice?.kind === 'generated') return { kind: 'art', id: choice.id }
  if (isChosenCoverEmoji(trip.coverEmoji)) return { kind: 'emoji', emoji: trip.coverEmoji.trim() }
  return { kind: 'motif' }
}

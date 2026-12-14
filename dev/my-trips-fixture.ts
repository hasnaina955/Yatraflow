import type { Trip } from '../src/data/types'
import { seedData } from '../src/data/seed'

// Use real day plans from the sample library. Give the editor enough entries
// for a result below the fold, a variety of paces and a separate set of memories.
const plans: [number, string, Trip['travelStyle'], number][] = [
  [0, 'Kerala hills and backwaters', 'relaxed', 7],
  [1, 'Goa with friends', 'balanced', 18],
  [2, 'Rajasthan by road', 'adventure', 29],
  [1, 'South Goa, from the old lanes of Fontainhas to the quiet coves of Palolem', 'relaxed', 41],
  [0, 'Munnar tea trails', 'family', 52],
  [2, 'Jaipur for the weekend', 'food-focused', 64],
  [1, 'Goa beach break', 'budget', 73],
  [0, 'Monsoon in Kerala', 'packed', 88],
  [2, 'Rajasthan with the family', 'family', 102],
  [1, 'Goa by scooter', 'adventure', 125],
  [0, 'Fort Kochi and the coast', 'balanced', 149],
  [2, 'Desert skies', 'luxury', 178],
  [1, 'A slow week in Goa', 'relaxed', 198],
  [0, 'Alleppey houseboat', 'creator', 208],
  [2, 'The pink city', 'spiritual', 248],
  [1, 'Goa, one last sunset', 'relaxed', 280],
  [0, 'Our first trip to Kerala', 'balanced', -75],
  [1, 'Goa reunion', 'family', -190],
]

function dateIn(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function sampleTripList(trip: Trip, kind: string): Trip[] {
  if (kind === 'empty') return []
  const list = plans.map(([source, name, travelStyle, offset], index) => {
    const plan = structuredClone(seedData.trips[source])
    return {
      ...plan, id: 'sample-' + index, name, travelStyle, members: trip.members,
      startDate: dateIn(offset), endDate: dateIn(offset + plan.days.length - 1),
      updatedAt: Date.now() - index * 3600000, writeVersion: 1,
    }
  })
  if (kind === 'memory') return list.slice(-1)
  if (kind === 'one') return list.slice(0, 1)
  return list
}

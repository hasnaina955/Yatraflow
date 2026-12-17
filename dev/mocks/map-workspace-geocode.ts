// Only the isolated development config can select these provider transports.
export * from '../../src/lib/geocode'
import type { FamilyScanOpts, PlaceHit, SegmentHit } from '../../src/lib/geocode'
import { QuotaExhaustedError } from '../../src/lib/providers/google'

export const fixturePlaces: PlaceHit[] = [
  { id: 'fixture-farm', name: 'Anakkara spice farm walk', latitude: 9.692, longitude: 77.155, kind: 'poi', category: 'nature', description: 'Synthetic sample. A cardamom and pepper estate near the route.', source: 'osm', cumKm: 78, offRouteKm: 2.5 },
  { id: 'fixture-chai', name: 'Chaya Kada', latitude: 9.773, longitude: 77.104, kind: 'poi', category: 'food', description: 'Synthetic sample. Tea and a short break along the drive.', source: 'osm', cumKm: 57, offRouteKm: .5 },
  { id: 'fixture-view', name: 'Valley viewpoint', latitude: 9.83, longitude: 77.06, kind: 'poi', category: 'sightseeing', description: 'Synthetic sample. A short scenic stop.', source: 'osm', cumKm: 44, offRouteKm: 1.5 },
  { id: 'fixture-stay', name: 'Spice Village', latitude: 9.604, longitude: 77.164, kind: 'poi', category: 'hotel', source: 'osm', cumKm: 93, offRouteKm: .8 },
]
function state() { return new URLSearchParams(location.search).get('state') }
export function googleEnabled() { return state() === 'quota' || state() === 'daily-quota' }
function refuseQuota() {
  if (state() === 'daily-quota') {
    const now = new Date()
    throw new QuotaExhaustedError('textSearchPro', Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  }
  if (state() === 'quota') throw new QuotaExhaustedError('textSearchPro')
}
export async function planJourneyHalts(): Promise<SegmentHit[]> {
  if (state() === 'failed') throw new Error('Synthetic provider read failed')
  refuseQuota()
  if (state() === 'empty') return []
  return fixturePlaces.map((hit, index) => ({
    hit, score: index,
    segment: { index, purpose: hit.category === 'hotel' ? 'overnight' : hit.category === 'food' ? 'meal' : 'sight', label: hit.category === 'food' ? 'Tea break' : hit.name, targetKm: hit.cumKm ?? 0, minKm: 0, maxKm: 110, kmFromPrev: 20, minutesFromPrev: 30, etaMinutes: 720 + index * 30, hint: 'Synthetic provider result' },
  }))
}
export async function searchNearbyPoisMulti(anchors: { lat: number; lng: number }[] = [], _radius?: number, _count?: number, opts?: FamilyScanOpts) {
  if (state() === 'failed') throw new Error('Synthetic provider read failed')
  refuseQuota()
  const budget = opts?.mapBudget
  if (state() === 'adaptive' && budget && anchors.length > 0) {
    const rows = await Promise.all(Array.from({ length: 8 }, (_, id) => budget.request(`fixture-${id}`, async () => {
      const previous = Number(document.body.dataset.fixturePlacesCalls ?? 0)
      document.body.dataset.fixturePlacesCalls = String(previous + 1)
      return { id }
    })))
    return rows.flatMap((row, id) => row.id == null ? [] : [{
      id: `adaptive-${id}`, name: `Synthetic sight ${id + 1}`, kind: 'poi' as const, category: 'museum',
      latitude: anchors[0].lat + 0.001 * (id + 1), longitude: anchors[0].lng + 0.001,
    }])
  }
  return state() === 'empty' ? [] : fixturePlaces
}
export async function searchPlacesText() {
  if (state() === 'failed') throw new Error('Synthetic search failed')
  refuseQuota()
  return fixturePlaces
}

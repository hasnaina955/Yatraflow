// Route paint for the Map tab. The selected day is drawn at 5px over a casing.
// Other days sit behind it at 2px and 40% opacity. All values come from the
// Language board.
export const ROUTE_PAINT = {
  selectedWidth: 5,
  selectedCasingWidth: 9,
  contextWidth: 2,
  contextOpacity: 0.4,
} as const

type LngLat = [number, number]
type Point = { lat: number; lng: number }

/** Largest distance from a day end to the measured road before we refuse to draw the day. */
const MAX_END_GAP_KM = 3

function approxKm(a: LngLat, b: Point): number {
  const dLat = (a[1] - b.lat) * 111.32
  const dLng = (a[0] - b.lng) * 111.32 * Math.cos(((a[1] + b.lat) / 2) * Math.PI / 180)
  return Math.hypot(dLat, dLng)
}

function nearestIndex(road: LngLat[], point: Point, from: number): { index: number; km: number } {
  let best = from
  let bestKm = Infinity
  for (let i = from; i < road.length; i++) {
    const km = approxKm(road[i], point)
    if (km < bestKm) { best = i; bestKm = km }
  }
  return { index: best, km: bestKm }
}

/**
 * Longest straight segment a cut may hold. Measured road vertices sit a few km
 * apart, so a segment this long is a join gap between two lines, not a road
 * (#1006: a ~1,200 km jump from the last stop to home, painted as Day 12).
 * A flight's great-circle arc is the one honest long segment: its caller passes
 * `Infinity`.
 */
export const MAX_SEGMENT_KM = 300

/**
 * Cut one day out of the measured whole-trip road. It only reuses real road
 * vertices. It returns null when a day end is far from the road, the cut has
 * fewer than two points, or the cut holds one straight segment longer than
 * `maxSegmentKm`, so no line is ever invented.
 */
export function sliceRoadBetween(road: readonly LngLat[] | null | undefined, from: Point, to: Point, maxSegmentKm: number = MAX_SEGMENT_KM): LngLat[] | null {
  if (!road || road.length < 2) return null
  const start = nearestIndex(road as LngLat[], from, 0)
  const end = nearestIndex(road as LngLat[], to, start.index)
  if (start.km > MAX_END_GAP_KM || end.km > MAX_END_GAP_KM) return null
  if (end.index - start.index < 1) return null
  const cut = road.slice(start.index, end.index + 1) as LngLat[]
  for (let i = 1; i < cut.length; i++) {
    if (approxKm(cut[i - 1], { lng: cut[i][0], lat: cut[i][1] }) > maxSegmentKm) return null
  }
  return cut
}

export type DayRoadSlice = { dayIndex: number; coordinates: LngLat[]; selected: boolean }


type DayRides = Record<string, readonly Point[] | null | undefined>
type DayCut = { startLat: number; startLng: number; endLat: number; endLng: number; coordinates: LngLat[] | null }

/**
 * Keep one cut per day for this map's current, immutable measured road.
 * A new road or travel mode discards the cache. Compare the exact endpoints
 * of each ride so edits to one day leave the other source data intact.
 */
export function createDayRoadSlicer(road: readonly LngLat[] | null | undefined, maxSegmentKm = MAX_SEGMENT_KM) {
  const cuts = new Map<string, DayCut>()
  return (rides: DayRides, selectedDay: number | null | undefined): DayRoadSlice[] => {
    const out: DayRoadSlice[] = []
    for (const [key, ride] of Object.entries(rides)) {
      if (!ride || ride.length < 2) continue
      const start = ride[0], end = ride[ride.length - 1]
      let cut = cuts.get(key)
      if (!cut || cut.startLat !== start.lat || cut.startLng !== start.lng ||
          cut.endLat !== end.lat || cut.endLng !== end.lng) {
        cut = {
          startLat: start.lat, startLng: start.lng, endLat: end.lat, endLng: end.lng,
          coordinates: sliceRoadBetween(road, start, end, maxSegmentKm),
        }
        cuts.set(key, cut)
      }
      if (cut.coordinates) out.push({ dayIndex: Number(key), coordinates: cut.coordinates, selected: Number(key) === selectedDay })
    }
    // Selection only changes paint and order.
    return out.sort((a, b) => Number(a.selected) - Number(b.selected) || a.dayIndex - b.dayIndex)
  }
}

/** One-off cut for callers that do not retain a map. */
export function dayRoadSlices(road: readonly LngLat[] | null | undefined, rides: DayRides, selectedDay: number | null | undefined, maxSegmentKm = MAX_SEGMENT_KM): DayRoadSlice[] {
  return createDayRoadSlicer(road, maxSegmentKm)(rides, selectedDay)
}

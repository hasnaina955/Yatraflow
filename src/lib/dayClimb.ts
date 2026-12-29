// ============ One day's climb: the hill on an open Timeline day ============
// The heights are the trip's own Overview reading, matched to the places this
// day visits. Nothing is filled in: a day with an unread place has no hill.
import { haversineKm, type RouteHeightPoint } from './elevation'
import { clamp01, grainRamp, hexToRgb, parseGrainStops, type GrainLayer, type Rgb } from './art/grain'
import { ridge, settle } from './art/ridge'

export interface ClimbPlace {
  title: string
  lat: number
  lng: number
  /** Straight-line distance from the day's first place, in kilometres. */
  distanceKm: number
  elevationM: number
}

export interface DayClimb {
  places: ClimbPlace[]
  riseM: number
  fallM: number
  minM: number
  /** The day's highest place. */
  top: ClimbPlace
}

/** Below this range the day has no hill worth a picture. */
export const CLIMB_MIN_RANGE_M = 150
/** Two points this near are one place, as in the engine. */
const SAME_PLACE_KM = 1

export function dayClimbOf(
  day: ReadonlyArray<{ title: string; lat: number; lng: number }>,
  heights: readonly RouteHeightPoint[],
): DayClimb | null {
  const places: ClimbPlace[] = []
  let distanceKm = 0
  for (const point of day) {
    let best: RouteHeightPoint | null = null
    let near = SAME_PLACE_KM
    for (const candidate of heights) {
      const gap = haversineKm(candidate, point)
      if (gap < near) { near = gap; best = candidate }
    }
    if (best?.elevationM == null) return null
    const last = places[places.length - 1]
    const step = last ? haversineKm(last, point) : 0
    if (last && step < SAME_PLACE_KM) continue
    distanceKm += step
    places.push({ title: point.title, lat: point.lat, lng: point.lng, distanceKm, elevationM: best.elevationM })
  }
  if (places.length < 2) return null
  let riseM = 0
  let fallM = 0
  let top = places[0]
  let minM = places[0].elevationM
  for (let index = 1; index < places.length; index++) {
    const change = places[index].elevationM - places[index - 1].elevationM
    if (change > 0) riseM += change
    else fallM -= change
    if (places[index].elevationM > top.elevationM) top = places[index]
    minM = Math.min(minM, places[index].elevationM)
  }
  return top.elevationM - minM < CLIMB_MIN_RANGE_M ? null : { places, riseM, fallM, minM, top }
}

/** Every day shares this scale, so the hill of a hard day is taller. */
const SCALE_M = 2650
/** Land under the day's lowest place, in metres. */
const FLOOR_M = 240

export interface ClimbPlot {
  width: number
  height: number
  marks: Array<{ place: ClimbPlace; x: number; y: number }>
  /** The road's height at an x position. It never passes the two places it joins. */
  at: (x: number) => number
}

export function climbPlot(climb: DayClimb, width: number, height: number): ClimbPlot {
  const total = climb.places[climb.places.length - 1].distanceKm
  const scale = Math.max(SCALE_M, (climb.top.elevationM - climb.minM + FLOOR_M) * 1.08)
  const padTop = height * 0.2
  const marks = climb.places.map(place => ({
    place,
    x: place.distanceKm / total * width,
    y: height - (place.elevationM - climb.minM + FLOOR_M) / scale * (height - padTop),
  }))
  return {
    width, height, marks,
    at: x => {
      const next = Math.max(1, marks.findIndex((mark, index) => index > 0 && mark.x >= x))
      const from = marks[next - 1]
      const to = marks[next]
      const part = clamp01((x - from.x) / Math.max(1, to.x - from.x))
      return from.y + (to.y - from.y) * part * part * (3 - 2 * part)
    },
  }
}

/** The line that follows the land, as an SVG path. */
export function climbLine(plot: ClimbPlot): string {
  const steps = Math.max(2, Math.round(plot.width / 3))
  return Array.from({ length: steps + 1 }, (_, index) => {
    const x = index / steps * plot.width
    return `${index ? 'L' : 'M'}${x.toFixed(1)} ${plot.at(x).toFixed(1)}`
  }).join(' ')
}

const LIGHT: Rgb = [254, 253, 251]

/** Sky, two far ranges and the day's own land. The ranges are scenery. */
export function climbLayers(plot: ClimbPlot, read: (name: string) => string): GrainLayer[] {
  const { width, height } = plot
  const ramp = (name: string) => grainRamp(parseGrainStops(read(name)))
  const range = (floor: number, follow: number, size: number, seed: number, shift: number) => (x: number) => {
    const road = (height - plot.at(Math.min(width, Math.max(0, x + shift * width)))) / height
    return height * (1 - 0.86 * settle(floor + follow * road + size * ridge(x / width * Math.max(0.55, width / 900), seed, true)))
  }
  return [
    {
      ramp: ramp('--climb-sky'), reach: height, amount: 0.26, top: () => -1,
      sun: { x: width * 0.86, y: height * 0.26, radius: 11, halo: height * 0.3, colour: hexToRgb(read('--climb-sun')) ?? LIGHT },
    },
    { ramp: ramp('--climb-far'), reach: height * 0.55, amount: 0.5, top: range(0.22, 0.42, 0.42, 1.37, 0.04) },
    { ramp: ramp('--climb-near'), reach: height * 0.6, amount: 0.5, top: range(0.1, 0.5, 0.3, 4.71, -0.04) },
    { ramp: ramp('--climb-land'), reach: height * 0.85, amount: 0.55, top: plot.at },
  ]
}

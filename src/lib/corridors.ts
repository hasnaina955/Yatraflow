/**
 * Curated fast corridors: plains expressways and highways where the engine's
 * blended average speed understates the real drive.
 *
 * This module is pure geometry. It imports the geo helpers only, never the
 * engine. `corridorMultiplier` answers one question: how much faster may this
 * leg be? A leg that touches no corridor returns exactly 1, so every other
 * road keeps today's speed. Ghat roads are never listed, so they never speed up.
 */
import { haversineKm } from './geo'

export interface CorridorReference {
  /** [lat, lng] of the leg start the cited time covers. */
  from: [number, number]
  /** [lat, lng] of the leg end the cited time covers. */
  to: [number, number]
  /** Cited conservative weekday drive time, in minutes. */
  minutes: number
  /** Where the time comes from. */
  source: string
  /** ISO date the source was checked. */
  checkedOn: string
}

export interface FastCorridor {
  id: string
  name: string
  /** Road waypoints as [lat, lng], in travel order. */
  path: [number, number][]
  /** Max distance from the path for an end to count as on it. */
  bufferKm: number
  /** Max distance from a path end for an end to count as on it. */
  endRadiusKm: number
  /** Speed factor. 1.9 is the hard cap. */
  speedMultiplier: number
  /** True only where a cited source allows motorcycles. */
  twoWheelers: boolean
  reference: CorridorReference
}

/** Data caps. A new entry must stay inside these values. */
export const CORRIDOR_CAPS = {
  bufferKm: 15,
  endRadiusKm: 25,
  speedMultiplier: 1.9,
} as const

/** A leg shorter than this keeps the plain city speed. */
export const CORRIDOR_MIN_LEG_KM = 40

/** At least this share of a leg must run along the path. */
export const CORRIDOR_MIN_ALONG_SHARE = 0.8

/**
 * Multipliers are solved from each reference time against the engine's own
 * estimate: haversine x 1.25 km, the car speed and the +10 min pad. They are
 * rounded DOWN, so the engine time lands at or slightly above the cited time.
 * Never below it.
 */
export const FAST_CORRIDORS: FastCorridor[] = [
  {
    id: 'delhi-agra-yamuna-expressway',
    name: 'Delhi–Agra (Yamuna Expressway)',
    path: [
      // Central Delhi to the start of the expressway, on real roads.
      [28.6139, 77.209],
      [28.57, 77.32],
      [28.4744, 77.504],
      [28.3, 77.53],
      [28.1225, 77.5546],
      [27.86, 77.6],
      [27.4924, 77.6737],
      [27.28, 77.85],
      [27.1767, 78.0081],
    ],
    bufferKm: 15,
    endRadiusKm: 25,
    speedMultiplier: 1.47,
    // The Yamuna Expressway bans two-wheelers.
    twoWheelers: false,
    reference: {
      from: [28.6139, 77.209],
      to: [27.1767, 78.0081],
      // Delhi (centre) to Agra: 3 h 45 m, a conservative weekday estimate.
      minutes: 225,
      source: 'Distance and speed limit: https://upeida.up.gov.in/. Drive time: planning estimate, not an official figure.',
      checkedOn: '2026-12-07',
    },
  },
  {
    id: 'agra-jaipur-nh21',
    name: 'Agra–Jaipur (NH21)',
    path: [
      [27.1767, 78.0081],
      [27.0937, 77.662],
      [27.2169, 77.49],
      [26.98, 77.0],
      [26.885, 76.34],
      [26.9124, 75.7873],
    ],
    bufferKm: 15,
    endRadiusKm: 25,
    speedMultiplier: 1.52,
    twoWheelers: false,
    reference: {
      from: [27.1767, 78.0081],
      to: [26.9124, 75.7873],
      minutes: 270,
      source: 'Distance and speed limit: https://nhai.gov.in/. Drive time: planning estimate, not an official figure.',
      checkedOn: '2026-12-07',
    },
  },
  {
    id: 'jaipur-delhi-ne4',
    name: 'Jaipur–Delhi (NE-4 via Dausa)',
    path: [
      // Jaipur east on NH21 to the Dausa link, then NE-4 north to Sohna.
      [26.9124, 75.7873],
      [26.83, 75.98],
      [26.86, 76.32],
      [27.24, 76.62],
      [27.6, 76.78],
      [27.79, 76.95],
      [28.0, 77.0],
      [28.25, 77.07],
      [28.42, 77.05],
      [28.6139, 77.209],
    ],
    bufferKm: 15,
    endRadiusKm: 25,
    speedMultiplier: 1.61,
    // The Delhi–Mumbai Expressway bans two-wheelers.
    twoWheelers: false,
    reference: {
      from: [26.9124, 75.7873],
      to: [28.6139, 77.209],
      // Jaipur (centre) to Delhi (centre) on NE-4: 4 h 30 m, a conservative weekday estimate.
      minutes: 270,
      source: 'Distance and speed limit: https://nhai.gov.in/ (Delhi–Mumbai Expressway, NE-4). Drive time: planning estimate, not an official figure.',
      checkedOn: '2026-12-08',
    },
  },
]

/** Modes that ride a corridor with no extra condition. */
const FOUR_WHEELER_MODES = new Set(['car', 'rental', 'taxi', 'bus', 'mixed'])

/** Modes that ride a corridor only when the entry allows two-wheelers. */
const TWO_WHEELER_MODES = new Set(['motorcycle', 'rented-motorcycle'])

function modeAllowed(mode: string | undefined, corridor: FastCorridor): boolean {
  if (!mode) return false
  if (FOUR_WHEELER_MODES.has(mode)) return true
  if (TWO_WHEELER_MODES.has(mode)) return corridor.twoWheelers
  // Train, flight and unknown modes keep their own speed.
  return false
}

interface PathHit {
  distanceKm: number
  alongKm: number
}

/**
 * Nearest point on a path, measured in a local flat plane. Returns the
 * distance to the path and the distance along it at the projection.
 */
function nearestOnPath(point: { lat: number; lng: number }, path: [number, number][]): PathHit {
  if (path.length === 0) return { distanceKm: Infinity, alongKm: 0 }
  if (path.length === 1) {
    return { distanceKm: haversineKm(point.lat, point.lng, path[0][0], path[0][1]), alongKm: 0 }
  }
  const kmPerDegLng = Math.cos((point.lat * Math.PI) / 180) * 111.32
  const kmPerDegLat = 110.57
  let best: PathHit = { distanceKm: Infinity, alongKm: 0 }
  let cumKm = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const ax = (a[1] - point.lng) * kmPerDegLng
    const ay = (a[0] - point.lat) * kmPerDegLat
    const bx = (b[1] - point.lng) * kmPerDegLng
    const by = (b[0] - point.lat) * kmPerDegLat
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0
    t = Math.max(0, Math.min(1, t))
    const distanceKm = Math.hypot(ax + t * dx, ay + t * dy)
    const segmentKm = haversineKm(a[0], a[1], b[0], b[1])
    if (distanceKm < best.distanceKm) best = { distanceKm, alongKm: cumKm + t * segmentKm }
    cumKm += segmentKm
  }
  return best
}

function endDistance(point: { lat: number; lng: number }, path: [number, number][]): number {
  if (path.length === 0) return Infinity
  const first = path[0]
  const last = path[path.length - 1]
  return Math.min(
    haversineKm(point.lat, point.lng, first[0], first[1]),
    haversineKm(point.lat, point.lng, last[0], last[1]),
  )
}

function onCorridor(
  corridor: FastCorridor,
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  straightKm: number,
): boolean {
  if (straightKm < CORRIDOR_MIN_LEG_KM) return false
  const hitA = nearestOnPath(a, corridor.path)
  const hitB = nearestOnPath(b, corridor.path)
  const nearA = hitA.distanceKm <= corridor.bufferKm || endDistance(a, corridor.path) <= corridor.endRadiusKm
  const nearB = hitB.distanceKm <= corridor.bufferKm || endDistance(b, corridor.path) <= corridor.endRadiusKm
  if (!nearA || !nearB) return false
  const alongKm = Math.abs(hitB.alongKm - hitA.alongKm)
  return alongKm >= CORRIDOR_MIN_ALONG_SHARE * straightKm
}

/**
 * Speed factor for a leg, by mode. Returns 1 when no corridor matches, which
 * keeps every other road exactly as it was. When several corridors match, the
 * smallest factor wins.
 */
export function corridorMultiplier(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  mode: string | undefined,
): number {
  if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng) || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) {
    return 1
  }
  const straightKm = haversineKm(a.lat, a.lng, b.lat, b.lng)
  if (straightKm < CORRIDOR_MIN_LEG_KM) return 1
  let best = Infinity
  for (const corridor of FAST_CORRIDORS) {
    if (!modeAllowed(mode, corridor)) continue
    if (!onCorridor(corridor, a, b, straightKm)) continue
    if (corridor.speedMultiplier < best) best = corridor.speedMultiplier
  }
  return best === Infinity ? 1 : best
}

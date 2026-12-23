import { haversineKm } from './geo'

export type LngLat = [number, number]

export interface Camera {
  center: LngLat
  zoom: number
  pitch: number
  bearing: number
}

export interface StoryStop {
  id: string
  name: string
  lng: number
  lat: number
}

export interface StoryDay {
  dayNumber: number
  color: string
  path: LngLat[]
  pathKind: 'road' | 'dashed'
  km: number | null
  driveMinutes: number | null
  stops: StoryStop[]
}

export interface StoryInput {
  title: string
  days: StoryDay[]
}

export interface StoryOptions {
  cameraStyle: 'flat' | 'follow'
  fit: (points: LngLat[]) => { center: LngLat; zoom: number }
  intro?: boolean
  outro?: boolean
}

export interface StoryFrame {
  phase: 'intro' | 'day' | 'outro'
  dayIndex: number | null
  camera: Camera
  /** `coords` of a finished day is one shared frozen array, so copy it before any change. */
  routes: { dayIndex: number; color: string; dashed: boolean; coords: LngLat[]; tip: LngLat | null }[]
  pins: { id: string; dayIndex: number; name: string; lng: number; lat: number; scale: number }[]
  caption: {
    title: string
    dayCount: number
    dayNumber: number | null
    places: string[]
    km: number | null
    driveMinutes: number | null
  }
}

export interface Story {
  durationMs: number
  segments: {
    phase: StoryFrame['phase']
    dayIndex: number | null
    startMs: number
    endMs: number
    glideMs?: number
    drawMs?: number
  }[]
  frameAt(ms: number): StoryFrame
}

/** Shared timing and camera constants for animated trip route stories. */
export const STORY_TIMING = {
  introMs: 1500,
  outroMs: 3000,
  maxTotalMs: 45000,
  maxGlideMs: 560,
  glideRatio: 0.25,
  drawRatio: 0.65,
  shortDrawMs: 2600,
  longDrawMs: 2000,
  shortPathKm: 30,
  longPathKm: 150,
  outroGlideMs: 1000,
  pinPopMs: 360,
  pinStaggerMs: 60,
  maxPinScale: 1.15,
  followPitch: 45,
  followZoomOffset: 1,
  followMaxZoom: 14,
} as const

/** Draw duration for a day path: 2600 ms at ≤30 km, 2000 ms at ≥150 km, linear between. */
export function dayDrawDurationMs(pathKm: number): number {
  const km = Number.isFinite(pathKm) ? Math.max(0, pathKm) : 0
  if (km <= STORY_TIMING.shortPathKm) return STORY_TIMING.shortDrawMs
  if (km >= STORY_TIMING.longPathKm) return STORY_TIMING.longDrawMs
  const t = (km - STORY_TIMING.shortPathKm) / (STORY_TIMING.longPathKm - STORY_TIMING.shortPathKm)
  return Math.round(STORY_TIMING.shortDrawMs + (STORY_TIMING.longDrawMs - STORY_TIMING.shortDrawMs) * t)
}

const BEARING_SAMPLES = 65
const BEARING_SMOOTH_RADIUS = 14
const BEARING_LOOK_AHEAD_RATIO = 0.2
const PIN_OVERSHOOT_C1 = 1.70158 // peaks at ~1.10 (below maxPinScale 1.15)
/** A stop this close to the best approach counts as the same pass (degrees, about 220 m). */
const SAME_PASS_DEG = 0.002
/** A stop this much closer behind the previous stop is listed out of route order (about 1.1 km). */
const OUT_OF_ORDER_DEG = 0.01
const DEG_TO_RAD = Math.PI / 180
const RAD_TO_DEG = 180 / Math.PI

interface PreparedPath {
  coords: LngLat[]
  cumKm: number[]
  totalKm: number
}

interface PreparedPin {
  id: string
  name: string
  lng: number
  lat: number
  appearMs: number
  popMs: number
}

interface PreparedDay {
  dayIndex: number
  dayNumber: number
  color: string
  dashed: boolean
  km: number | null
  driveMinutes: number | null
  places: string[]
  path: PreparedPath
  pins: PreparedPin[]
  startMs: number
  endMs: number
  glideMs: number
  drawMs: number
  prevCam: Camera
  drawStartCam: Camera
  endCam: Camera
  followZoom: number
  bearingTable: number[]
}

function isFiniteCoord(lng: number, lat: number): boolean {
  return Number.isFinite(lng) && Number.isFinite(lat)
}

function clamp01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t
}

function clampMs(ms: number, durationMs: number): number {
  if (Number.isNaN(ms)) return 0
  return ms <= 0 ? 0 : ms >= durationMs ? durationMs : ms
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2
}

function invertEaseInOutCubic(target: number): number {
  const y = clamp01(target)
  if (y === 0) return 0
  if (y === 1) return 1
  let lo = 0
  let hi = 1
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) * 0.5
    if (easeInOutCubic(mid) < y) lo = mid
    else hi = mid
  }
  return (lo + hi) * 0.5
}

function easePinPop(t: number): number {
  const x = clamp01(t)
  if (x === 0) return 0
  if (x === 1) return 1
  const u = x - 1
  const s = 1 + (PIN_OVERSHOOT_C1 + 1) * u * u * u + PIN_OVERSHOOT_C1 * u * u
  return s < 0 ? 0 : s > STORY_TIMING.maxPinScale ? STORY_TIMING.maxPinScale : s
}

function normalizeBearing(deg: number): number {
  let b = ((deg % 360) + 360) % 360
  if (b > 180) b -= 360
  return b === 0 ? 0 : b
}

function shortestAngleDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180
}

function bearingBetween(a: LngLat, b: LngLat): number {
  const lat1 = a[1] * DEG_TO_RAD
  const lat2 = b[1] * DEG_TO_RAD
  const dLng = (b[0] - a[0]) * DEG_TO_RAD
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return normalizeBearing(Math.atan2(y, x) * RAD_TO_DEG)
}

function copyLngLat(p: LngLat): LngLat {
  return [p[0], p[1]]
}

function copyCamera(cam: Camera): Camera {
  return {
    center: [cam.center[0], cam.center[1]],
    zoom: cam.zoom,
    pitch: cam.pitch,
    bearing: cam.bearing,
  }
}

function interpolateCamera(from: Camera, to: Camera, t: number): Camera {
  const x = clamp01(t)
  return {
    center: [
      from.center[0] + (to.center[0] - from.center[0]) * x,
      from.center[1] + (to.center[1] - from.center[1]) * x,
    ],
    zoom: from.zoom + (to.zoom - from.zoom) * x,
    pitch: from.pitch + (to.pitch - from.pitch) * x,
    bearing: normalizeBearing(from.bearing + shortestAngleDelta(from.bearing, to.bearing) * x),
  }
}

function preparePath(rawPath: readonly LngLat[]): PreparedPath {
  const coords: LngLat[] = []
  for (const p of rawPath) {
    if (!isFiniteCoord(p[0], p[1])) continue
    const point: LngLat = [p[0], p[1]]
    Object.freeze(point)
    coords.push(point)
  }
  // Frames share this geometry instead of copying it, so nothing may write to it.
  Object.freeze(coords)
  const cumKm: number[] = coords.length > 0 ? [0] : []
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1]
    const cur = coords[i]
    cumKm.push(cumKm[i - 1] + haversineKm(prev[1], prev[0], cur[1], cur[0]))
  }
  const totalKm = cumKm.length > 0 ? cumKm[cumKm.length - 1] : 0
  return { coords, cumKm, totalKm }
}

function findSegmentIndex(cumKm: readonly number[], distKm: number): number {
  let lo = 1
  let hi = cumKm.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cumKm[mid] < distKm) lo = mid + 1
    else hi = mid
  }
  return lo
}

function interpolateAlong(path: PreparedPath, distKm: number): LngLat | null {
  const n = path.coords.length
  if (n === 0) return null
  if (n === 1 || path.totalKm <= 0) return copyLngLat(path.coords[0])
  const d = Math.max(0, Math.min(distKm, path.totalKm))
  const seg = findSegmentIndex(path.cumKm, d)
  const d0 = path.cumKm[seg - 1]
  const d1 = path.cumKm[seg]
  const segLen = d1 - d0
  const f = segLen > 0 ? (d - d0) / segLen : 0
  const a = path.coords[seg - 1]
  const b = path.coords[seg]
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
}

function hasDrawablePath(path: PreparedPath): boolean {
  return path.coords.length >= 2 && path.totalKm > 0
}

function slicePathAtKm(path: PreparedPath, distKm: number): { coords: LngLat[]; tip: LngLat | null } {
  if (!hasDrawablePath(path)) return { coords: [], tip: null }
  const d = Math.max(0, Math.min(distKm, path.totalKm))
  if (d >= path.totalKm) return { coords: path.coords, tip: null }
  const coords = path.coords.slice(0, findSegmentIndex(path.cumKm, d))
  const tip = interpolateAlong(path, d)
  if (tip) {
    const last = coords[coords.length - 1]
    if (!last || coords.length < 2 || last[0] !== tip[0] || last[1] !== tip[1]) {
      coords.push(copyLngLat(tip))
    }
  }
  return { coords, tip }
}

/** Planar gap between two nearby points, in degrees of latitude. */
function gapDeg(a: LngLat, b: LngLat): number {
  return Math.hypot((a[0] - b[0]) * Math.cos(b[1] * DEG_TO_RAD), a[1] - b[1])
}

/**
 * Distance along the path at which the line reaches a stop: the first pass near it at or
 * after `fromKm` (the previous stop), so a loop or an out-and-back keeps the stop order.
 */
function stopDistanceKm(path: PreparedPath, lng: number, lat: number, fromKm: number): number {
  const cosLat = Math.cos(lat * DEG_TO_RAD)
  const count = path.coords.length - 1
  const gaps = new Float64Array(count)
  const kms = new Float64Array(count)
  const scan = (minKm: number): number => {
    let best = Infinity
    for (let i = 0; i < count; i++) {
      const startKm = path.cumKm[i]
      const lenKm = path.cumKm[i + 1] - startKm
      if (startKm + lenKm < minKm) {
        gaps[i] = Infinity
        continue
      }
      const a = path.coords[i]
      const b = path.coords[i + 1]
      const ax = (a[0] - lng) * cosLat
      const ay = a[1] - lat
      const dx = (b[0] - a[0]) * cosLat
      const dy = b[1] - a[1]
      const lenSq = dx * dx + dy * dy
      const tMin = lenKm > 0 ? clamp01((minKm - startKm) / lenKm) : 0
      const t = Math.max(tMin, lenSq > 0 ? clamp01(-(ax * dx + ay * dy) / lenSq) : 0)
      const px = ax + dx * t
      const py = ay + dy * t
      gaps[i] = Math.sqrt(px * px + py * py) // Math.hypot is several times slower here
      kms[i] = startKm + lenKm * t
      if (gaps[i] < best) best = gaps[i]
    }
    return best
  }

  const anywhere = scan(0)
  let best = anywhere
  if (fromKm > 0) {
    best = scan(fromKm)
    if (best > anywhere + OUT_OF_ORDER_DEG) best = scan(0)
  }

  let chosen = -1
  for (let i = 0; i < count; i++) {
    if (gaps[i] <= best + SAME_PASS_DEG) {
      if (chosen < 0 || gaps[i] < gaps[chosen]) chosen = i
    } else if (chosen >= 0) {
      break
    }
  }
  return chosen >= 0 ? kms[chosen] : fromKm
}

function buildBearingTable(path: PreparedPath): number[] {
  if (!hasDrawablePath(path)) return []
  const n = BEARING_SAMPLES
  const lookAheadKm = Math.max(1e-5, path.totalKm * BEARING_LOOK_AHEAD_RATIO)
  const raw: number[] = []
  let lastValid = 0
  for (let i = 0; i < n; i++) {
    const d = (i / (n - 1)) * path.totalKm
    let from = interpolateAlong(path, d)
    let to = interpolateAlong(path, Math.min(path.totalKm, d + lookAheadKm))
    if (!from || !to || haversineKm(from[1], from[0], to[1], to[0]) < 1e-6) {
      from = interpolateAlong(path, Math.max(0, d - lookAheadKm))
      to = interpolateAlong(path, d)
    }
    if (from && to && haversineKm(from[1], from[0], to[1], to[0]) >= 1e-6) {
      lastValid = bearingBetween(from, to)
    }
    raw.push(lastValid)
  }

  const unwrapped: number[] = [raw[0]]
  for (let i = 1; i < n; i++) {
    unwrapped.push(unwrapped[i - 1] + shortestAngleDelta(unwrapped[i - 1], raw[i]))
  }

  const r = BEARING_SMOOTH_RADIUS
  const smoothed: number[] = []
  for (let i = 0; i < n; i++) {
    let sum = 0
    let weightSum = 0
    for (let k = -r; k <= r; k++) {
      const idx = Math.max(0, Math.min(n - 1, i + k))
      const w = r + 1 - Math.abs(k)
      sum += unwrapped[idx] * w
      weightSum += w
    }
    smoothed.push(sum / weightSum)
  }
  return smoothed
}

function sampleBearing(table: readonly number[], progress: number): number {
  if (table.length === 0) return 0
  if (table.length === 1) return normalizeBearing(table[0])
  const x = clamp01(progress) * (table.length - 1)
  const lo = Math.floor(x)
  const hi = Math.min(table.length - 1, lo + 1)
  const f = x - lo
  return normalizeBearing(table[lo] + (table[hi] - table[lo]) * f)
}

function copyFitPoints(path: PreparedPath, stops: readonly StoryStop[]): LngLat[] {
  const pts: LngLat[] = []
  for (const p of path.coords) pts.push([p[0], p[1]])
  for (const s of stops) pts.push([s.lng, s.lat])
  return pts
}

/** A trip total. One unknown day makes it unknown: a partial sum would read as the whole trip. */
function sumNullable(values: readonly (number | null)[]): number | null {
  let sum = 0
  for (const v of values) {
    if (v === null || !Number.isFinite(v)) return null
    sum += v
  }
  return sum
}

/** Build a pure, deterministic timeline for animating a multi-day trip route. */
export function buildStory(input: StoryInput, options: StoryOptions): Story | null {
  // Read once: a later change to the options object must not change what frameAt returns.
  const follow = options.cameraStyle === 'follow'
  const kept: { day: StoryDay; path: PreparedPath; stops: StoryStop[] }[] = []
  for (const day of input.days) {
    const path = preparePath(day.path)
    const stops: StoryStop[] = []
    for (const s of day.stops) {
      if (isFiniteCoord(s.lng, s.lat)) {
        stops.push({ id: s.id, name: s.name, lng: s.lng, lat: s.lat })
      }
    }
    if (path.coords.length > 0 || stops.length > 0) {
      kept.push({ day, path, stops })
    }
  }

  if (kept.length === 0) return null

  const useIntro = options.intro ?? true
  const useOutro = options.outro ?? true
  const introMs = useIntro ? STORY_TIMING.introMs : 0
  const outroMs = useOutro ? STORY_TIMING.outroMs : 0
  const dayCount = kept.length
  const budgetMs = Math.max(0, STORY_TIMING.maxTotalMs - introMs - outroMs)
  const rawGlideMs = STORY_TIMING.maxGlideMs
  const rawDrawMsList = kept.map(e => dayDrawDurationMs(e.path.totalKm))
  const rawFixedPerDay = rawGlideMs + STORY_TIMING.pinPopMs
  const totalRawFixed = dayCount * rawFixedPerDay
  const totalRawDraw = rawDrawMsList.reduce((sum, v) => sum + v, 0)
  const totalRawDayMs = totalRawFixed + totalRawDraw

  const dayTimings: { dayMs: number; glideMs: number; drawMs: number }[] = []
  const perDay = Math.max(0, Math.floor(budgetMs / dayCount))
  // When the cap binds, the glide gives way before the line does, so that many days
  // still leave each line about one pin pop to draw.
  const cappedGlideMs = Math.floor(Math.min(
    rawGlideMs,
    Math.max(perDay * STORY_TIMING.glideRatio, perDay - 2 * STORY_TIMING.pinPopMs),
  ))
  const cappedDrawBudget = budgetMs - dayCount * (cappedGlideMs + STORY_TIMING.pinPopMs)
  if (totalRawDayMs <= budgetMs) {
    for (let i = 0; i < dayCount; i++) {
      const drawMs = rawDrawMsList[i]
      dayTimings.push({
        glideMs: rawGlideMs,
        drawMs,
        dayMs: rawGlideMs + drawMs + STORY_TIMING.pinPopMs,
      })
    }
  } else if (cappedDrawBudget >= dayCount * (STORY_TIMING.pinPopMs / 2) && totalRawDraw > 0) {
    // Keep each day's final pin pop and scale the draws in proportion.
    const scale = cappedDrawBudget / totalRawDraw
    const scaledDraws = rawDrawMsList.map(raw => Math.floor(raw * scale))
    let remainder = cappedDrawBudget - scaledDraws.reduce((sum, v) => sum + v, 0)
    for (let i = 0; i < dayCount; i++) {
      const extra = remainder > 0 ? 1 : 0
      if (remainder > 0) remainder--
      const drawMs = scaledDraws[i] + extra
      dayTimings.push({
        glideMs: cappedGlideMs,
        drawMs,
        dayMs: cappedGlideMs + STORY_TIMING.pinPopMs + drawMs,
      })
    }
  } else {
    // Extreme day counts, where a full pin pop no longer fits: scale whole day segments.
    const glideMs = Math.min(rawGlideMs, perDay * STORY_TIMING.glideRatio)
    for (let i = 0; i < dayCount; i++) {
      const drawMs = Math.min(rawDrawMsList[i], perDay * STORY_TIMING.drawRatio)
      dayTimings.push({ glideMs, drawMs, dayMs: perDay })
    }
  }

  const allFitPoints: LngLat[] = []
  for (const entry of kept) {
    // One at a time: spreading a very long path into push() overflows the call stack.
    for (const point of copyFitPoints(entry.path, entry.stops)) allFitPoints.push(point)
  }
  const allFitRaw = options.fit(allFitPoints)
  const allCam: Camera = {
    center: copyLngLat(allFitRaw.center),
    zoom: allFitRaw.zoom,
    pitch: 0,
    bearing: 0,
  }

  const totalKm = sumNullable(kept.map(e => e.day.km))
  const totalDriveMinutes = sumNullable(kept.map(e => e.day.driveMinutes))
  const allPlaces = kept.flatMap(e => e.stops.map(s => s.name))

  const segments: Story['segments'] = []
  const preparedDays: PreparedDay[] = []

  let cursorMs = 0
  if (useIntro) {
    segments.push({ phase: 'intro', dayIndex: null, startMs: cursorMs, endMs: cursorMs + introMs })
    cursorMs += introMs
  }

  let prevCam: Camera | null = useIntro ? copyCamera(allCam) : null

  for (let i = 0; i < kept.length; i++) {
    const { day, path, stops } = kept[i]
    const fitRaw = options.fit(copyFitPoints(path, stops))
    const flatCam: Camera = {
      center: copyLngLat(fitRaw.center),
      zoom: fitRaw.zoom,
      pitch: 0,
      bearing: 0,
    }

    const { dayMs, glideMs, drawMs } = dayTimings[i]
    const startMs = cursorMs
    const endMs = cursorMs + dayMs
    segments.push({ phase: 'day', dayIndex: i, startMs, endMs, glideMs, drawMs })
    cursorMs = endMs

    const drawable = hasDrawablePath(path)
    const bearingTable = follow && drawable ? buildBearingTable(path) : []
    const followZoom = Math.min(fitRaw.zoom + STORY_TIMING.followZoomOffset, STORY_TIMING.followMaxZoom)

    const initialCam = prevCam ? copyCamera(prevCam) : copyCamera(flatCam)
    let drawStartCam: Camera
    let endCam: Camera

    if (follow) {
      if (drawable) {
        const startTip = path.coords[0]
        const endTip = path.coords[path.coords.length - 1]
        drawStartCam = {
          center: copyLngLat(startTip),
          zoom: followZoom,
          pitch: STORY_TIMING.followPitch,
          bearing: sampleBearing(bearingTable, 0),
        }
        endCam = {
          center: copyLngLat(endTip),
          zoom: followZoom,
          pitch: STORY_TIMING.followPitch,
          bearing: sampleBearing(bearingTable, 1),
        }
      } else {
        drawStartCam = {
          center: copyLngLat(fitRaw.center),
          zoom: fitRaw.zoom,
          pitch: STORY_TIMING.followPitch,
          bearing: initialCam.bearing,
        }
        endCam = copyCamera(drawStartCam)
      }
    } else {
      drawStartCam = copyCamera(flatCam)
      endCam = copyCamera(flatCam)
    }

    const pins: PreparedPin[] = []
    if (drawable) {
      let reachedKm = 0
      for (const [j, s] of stops.entries()) {
        // A round trip passes its last stop twice. A final stop on the line end is reached at the end.
        const endsLine = j > 0 && j === stops.length - 1 &&
          gapDeg(path.coords[path.coords.length - 1], [s.lng, s.lat]) <= SAME_PASS_DEG
        const nearestKm = endsLine ? path.totalKm : stopDistanceKm(path, s.lng, s.lat, reachedKm)
        reachedKm = Math.max(reachedKm, nearestKm)
        const fraction = path.totalKm > 0 ? clamp01(nearestKm / path.totalKm) : 0
        const appearMs = glideMs + invertEaseInOutCubic(fraction) * drawMs
        const popMs = Math.max(0, Math.min(STORY_TIMING.pinPopMs, dayMs - appearMs))
        pins.push({ id: s.id, name: s.name, lng: s.lng, lat: s.lat, appearMs, popMs })
      }
    } else {
      const available = Math.max(0, dayMs - glideMs)
      const stagger =
        stops.length > 1 ? Math.min(STORY_TIMING.pinStaggerMs, (available * 0.8) / (stops.length - 1)) : 0
      for (let j = 0; j < stops.length; j++) {
        const s = stops[j]
        const appearMs = glideMs + j * stagger
        const popMs = Math.max(0, Math.min(STORY_TIMING.pinPopMs, dayMs - appearMs))
        pins.push({ id: s.id, name: s.name, lng: s.lng, lat: s.lat, appearMs, popMs })
      }
    }

    preparedDays.push({
      dayIndex: i,
      dayNumber: day.dayNumber,
      color: day.color,
      dashed: day.pathKind === 'dashed',
      km: day.km,
      driveMinutes: day.driveMinutes,
      places: stops.map(s => s.name),
      path,
      pins,
      startMs,
      endMs,
      glideMs,
      drawMs,
      prevCam: initialCam,
      drawStartCam,
      endCam,
      followZoom,
      bearingTable,
    })

    prevCam = endCam
  }

  const outroStartMs = cursorMs
  const lastDayEndCam = prevCam ? copyCamera(prevCam) : copyCamera(allCam)
  if (useOutro) {
    segments.push({ phase: 'outro', dayIndex: null, startMs: outroStartMs, endMs: outroStartMs + outroMs })
    cursorMs += outroMs
  }
  const durationMs = cursorMs
  const outroGlideMs = Math.min(STORY_TIMING.outroGlideMs, outroMs)
  const title = input.title

  function pushCompletedDay(
    day: PreparedDay,
    routes: StoryFrame['routes'],
    pins: StoryFrame['pins'],
  ): void {
    if (hasDrawablePath(day.path)) {
      routes.push({
        dayIndex: day.dayIndex,
        color: day.color,
        dashed: day.dashed,
        coords: day.path.coords,
        tip: null,
      })
    }
    for (const p of day.pins) {
      pins.push({
        id: p.id,
        dayIndex: day.dayIndex,
        name: p.name,
        lng: p.lng,
        lat: p.lat,
        scale: 1,
      })
    }
  }

  function frameAt(ms: number): StoryFrame {
    const t = clampMs(ms, durationMs)

    if (useIntro && t < introMs) {
      return {
        phase: 'intro',
        dayIndex: null,
        camera: copyCamera(allCam),
        routes: [],
        pins: [],
        caption: {
          title,
          dayCount,
          dayNumber: null,
          places: [],
          km: totalKm,
          driveMinutes: totalDriveMinutes,
        },
      }
    }

    if (useOutro && t >= outroStartMs) {
      const localMs = t - outroStartMs
      const camera =
        outroGlideMs > 0 && localMs < outroGlideMs
          ? interpolateCamera(lastDayEndCam, allCam, easeInOutCubic(localMs / outroGlideMs))
          : copyCamera(allCam)
      const routes: StoryFrame['routes'] = []
      const pins: StoryFrame['pins'] = []
      for (const day of preparedDays) pushCompletedDay(day, routes, pins)
      return {
        phase: 'outro',
        dayIndex: null,
        camera,
        routes,
        pins,
        caption: {
          title,
          dayCount,
          dayNumber: null,
          places: allPlaces.slice(),
          km: totalKm,
          driveMinutes: totalDriveMinutes,
        },
      }
    }

    let activeIndex = preparedDays.length - 1
    for (let i = 0; i < preparedDays.length; i++) {
      if (t < preparedDays[i].endMs) {
        activeIndex = i
        break
      }
    }

    const active = preparedDays[activeIndex]
    const localMs = Math.max(0, Math.min(active.endMs - active.startMs, t - active.startMs))
    const routes: StoryFrame['routes'] = []
    const pins: StoryFrame['pins'] = []

    for (let i = 0; i < activeIndex; i++) {
      pushCompletedDay(preparedDays[i], routes, pins)
    }

    const drawable = hasDrawablePath(active.path)
    const isComplete = t >= active.endMs || localMs >= active.glideMs + active.drawMs
    let camera: Camera

    if (localMs < active.glideMs && active.glideMs > 0) {
      camera = interpolateCamera(active.prevCam, active.drawStartCam, easeInOutCubic(localMs / active.glideMs))
    } else if (!isComplete && active.drawMs > 0) {
      const drawProgress = easeInOutCubic((localMs - active.glideMs) / active.drawMs)
      if (drawable) {
        const distKm = active.path.totalKm * drawProgress
        const sliced = slicePathAtKm(active.path, distKm)
        if (drawProgress > 0 && sliced.coords.length >= 2) {
          routes.push({
            dayIndex: active.dayIndex,
            color: active.color,
            dashed: active.dashed,
            coords: sliced.coords,
            tip: sliced.tip,
          })
        }
        if (follow) {
          const center = interpolateAlong(active.path, distKm) ?? active.drawStartCam.center
          camera = {
            center: copyLngLat(center),
            zoom: active.followZoom,
            pitch: STORY_TIMING.followPitch,
            bearing: sampleBearing(active.bearingTable, drawProgress),
          }
        } else {
          camera = copyCamera(active.drawStartCam)
        }
      } else {
        camera = copyCamera(active.drawStartCam)
      }
    } else {
      if (drawable) {
        routes.push({
          dayIndex: active.dayIndex,
          color: active.color,
          dashed: active.dashed,
          coords: active.path.coords,
          tip: null,
        })
      }
      camera = copyCamera(active.endCam)
    }

    for (const p of active.pins) {
      if (t >= active.endMs || localMs >= active.endMs - active.startMs) {
        pins.push({
          id: p.id,
          dayIndex: active.dayIndex,
          name: p.name,
          lng: p.lng,
          lat: p.lat,
          scale: 1,
        })
      } else if (localMs >= p.appearMs) {
        const scale = p.popMs > 0 ? easePinPop((localMs - p.appearMs) / p.popMs) : 1
        pins.push({
          id: p.id,
          dayIndex: active.dayIndex,
          name: p.name,
          lng: p.lng,
          lat: p.lat,
          scale,
        })
      }
    }

    return {
      phase: 'day',
      dayIndex: active.dayIndex,
      camera,
      routes,
      pins,
      caption: {
        title,
        dayCount,
        dayNumber: active.dayNumber,
        places: active.places.slice(),
        km: active.km,
        driveMinutes: active.driveMinutes,
      },
    }
  }

  return { durationMs, segments, frameAt }
}

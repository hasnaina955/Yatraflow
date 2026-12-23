// ============ Route drawing motion (Map tab) ============
// Pure helpers for drawing a selected day's route line and popping its stop
// pins in sync after the real camera glide ends. Wraps the existing
// `routeStory.ts` timeline engine so distance-based progress, easing, pin pop
// curves and dashed-leg handling stay single-sourced.
import { buildStory, type LngLat, type Story, type StoryStop } from './routeStory'

export const ROUTE_STORY_DOT_SOURCE = 'yf-route-story-dot-src'
export const ROUTE_STORY_DOT_GLOW_LAYER = 'yf-route-story-dot-glow'
export const ROUTE_STORY_DOT_CORE_LAYER = 'yf-route-story-dot-core'
export const ROUTE_STORY_FADE_SOURCE = 'yf-route-story-fade-src'
export const ROUTE_STORY_FADE_CASING_LAYER = 'yf-route-story-fade-casing'
export const ROUTE_STORY_FADE_LINE_LAYER = 'yf-route-story-fade-line'
export const ROUTE_STORY_FADE_DOT_SOURCE = 'yf-route-story-fade-dot-src'
export const ROUTE_STORY_FADE_DOT_GLOW_LAYER = 'yf-route-story-fade-dot-glow'
export const ROUTE_STORY_FADE_DOT_CORE_LAYER = 'yf-route-story-fade-dot-core'
/** Motion token for fading out an interrupted partial route draw. */
export const ROUTE_DRAW_FADE_TOKEN = '--motion-med'
/** Longest wait after the camera glide ends for a pending day road fetch. */
export const ROUTE_DRAW_ROAD_HOLD_MS = 1500

/** Unique per-visit key for tracking which days have already animated. */
export function dayVisitKey(tripId: string, dayIndex: number): string {
  return `${tripId}:${dayIndex}`
}

/**
 * Days already drawn on this page load, keyed by `dayVisitKey`. Module scope on purpose:
 * the Map tab unmounts on a tab switch, and a day must not replay when the user comes back.
 */
export const routeDrawSeenDays = new Set<string>()

interface CorridorMapLike {
  getLayer(id: string): unknown
  setLayoutProperty(layerId: string, prop: string, value: unknown): void
}

/**
 * Hide or show one day's Drive corridor (the wash and its two dashed edges). It uses
 * layout `visibility`: the layer components re-apply their paint on a re-render, so a
 * paint override would not hold for the length of the draw.
 */
export function setDayCorridorHidden(map: CorridorMapLike, dayIndex: number, hidden: boolean): void {
  for (const id of [
    `route-layer-yf-day-corridor-${dayIndex}`,
    `geojson-line-yf-day-edge-${dayIndex}--1`,
    `geojson-line-yf-day-edge-${dayIndex}-1`,
  ]) {
    try {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', hidden ? 'none' : 'visible')
    } catch {
      // style swapped mid-flight
    }
  }
}

export interface DayDrawGateInput {
  enabled: boolean
  dayFilter: number | 'all'
  seen: boolean
  reducedMotion: boolean
  paused: boolean
  cameraOwnedElsewhere: boolean
  coords: readonly LngLat[]
}

/** Decide whether selecting a day may start a route-drawing animation. */
export function shouldAnimateDayDraw(input: DayDrawGateInput): boolean {
  if (!input.enabled) return false
  if (input.dayFilter === 'all') return false
  if (input.seen) return false
  if (input.reducedMotion) return false
  if (input.paused) return false
  if (input.cameraOwnedElsewhere) return false
  if (input.coords.length < 2) return false
  return true
}

export interface DayRoadPendingInput {
  canDrawRoute: boolean
  isAirMode: boolean
  dayFilter: number | 'all'
  pointCount: number
  hasMeasuredGeom: boolean
  hasCachedGeom: boolean
  fetchFailed: boolean
}

/** True when a single selected day still has a road fetch in flight to wait for. */
export function isDayRoadPending(input: DayRoadPendingInput): boolean {
  if (!input.canDrawRoute) return false
  if (input.isAirMode) return false
  if (input.dayFilter === 'all') return false
  if (input.pointCount < 2) return false
  if (input.hasMeasuredGeom) return false
  if (input.hasCachedGeom) return false
  if (input.fetchFailed) return false
  return true
}

export interface DayDrawStartInput {
  roadPending: boolean
  holdTimedOut: boolean
  maxHoldMs?: number
}

export type DayDrawStartDecision =
  | { action: 'hold'; holdMs: number; markSeen: false }
  | { action: 'draw'; markSeen: boolean }

/**
 * Decide whether to hold the draw start for a pending road fetch or start now.
 * A stand-in drawn after the hold times out stays unseen so a later selection
 * plays the real road once it arrives.
 */
export function resolveDayDrawStart(input: DayDrawStartInput): DayDrawStartDecision {
  const maxHoldMs = input.maxHoldMs ?? ROUTE_DRAW_ROAD_HOLD_MS
  if (input.roadPending && !input.holdTimedOut && maxHoldMs > 0) {
    return { action: 'hold', holdMs: maxHoldMs, markSeen: false }
  }
  if (input.roadPending) {
    return { action: 'draw', markSeen: false }
  }
  return { action: 'draw', markSeen: true }
}

/** Copy a coordinate array so frozen or shared engine slices are never mutated. */
export function copyLngLatList(coords: readonly LngLat[]): LngLat[] {
  const out: LngLat[] = new Array(coords.length)
  for (let i = 0; i < coords.length; i++) {
    out[i] = [coords[i][0], coords[i][1]]
  }
  return out
}

export interface DayDrawPlan {
  story: Story
  /** The engine's built-in glide segment; elapsed draw time starts after it. */
  glideMs: number
  /** Duration of the route line drawing phase (~2 s). */
  drawMs: number
  /** Time from draw start until the line and the final pin pop both settle. */
  totalMs: number
  fullCoords: LngLat[]
  dashed: boolean
  color: string
  dayIndex: number
  stopIds: string[]
}

export interface DayDrawInput {
  dayIndex: number
  color: string
  coords: readonly LngLat[]
  dashed: boolean
  stops: readonly StoryStop[]
}

/**
 * Build a single-day flat story with intro/outro disabled. The caller runs
 * its own fitBounds glide and starts the clock at `elapsedMs = 0` when that
 * glide finishes, skipping the engine's camera-glide window.
 */
export function buildDayDrawPlan(input: DayDrawInput): DayDrawPlan | null {
  if (input.coords.length < 2) return null
  const fullCoords = copyLngLatList(input.coords)
  const story = buildStory(
    {
      title: `Day ${input.dayIndex + 1}`,
      days: [
        {
          dayNumber: input.dayIndex + 1,
          color: input.color,
          path: fullCoords,
          pathKind: input.dashed ? 'dashed' : 'road',
          km: null,
          driveMinutes: null,
          stops: input.stops.map(s => ({ id: s.id, name: s.name, lng: s.lng, lat: s.lat })),
        },
      ],
    },
    {
      cameraStyle: 'flat',
      fit: () => ({ center: [fullCoords[0][0], fullCoords[0][1]], zoom: 10 }),
      intro: false,
      outro: false,
    },
  )
  if (!story) return null
  const daySeg = story.segments[0]
  const glideMs = daySeg?.glideMs ?? 0
  const drawMs = daySeg?.drawMs ?? 0
  return {
    story,
    glideMs,
    drawMs,
    totalMs: Math.max(0, story.durationMs - glideMs),
    fullCoords,
    dashed: input.dashed,
    color: input.color,
    dayIndex: input.dayIndex,
    stopIds: input.stops.map(s => s.id),
  }
}

export interface DayDrawSample {
  coords: LngLat[]
  tip: LngLat | null
  pins: { id: string; scale: number }[]
  done: boolean
}

/**
 * Sample the route drawing state for `elapsedMs` since the real camera glide
 * ended. Returns fresh mutable coordinate arrays safe for MapLibre `setData`.
 */
export function sampleDayDraw(plan: DayDrawPlan, elapsedMs: number): DayDrawSample {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0
  if (elapsed >= plan.totalMs) {
    return {
      coords: copyLngLatList(plan.fullCoords),
      tip: null,
      pins: plan.stopIds.map(id => ({ id, scale: 1 })),
      done: true,
    }
  }
  const frame = plan.story.frameAt(plan.glideMs + elapsed)
  const route = frame.routes[0]
  return {
    coords: route ? copyLngLatList(route.coords) : [],
    tip: route?.tip ? [route.tip[0], route.tip[1]] : null,
    pins: frame.pins.map(p => ({ id: p.id, scale: p.scale })),
    done: false,
  }
}

/** Signature of the rendered geometry + theme inputs; a change cancels mid-draw. */
export function dayDrawSignature(input: {
  tripId: string
  dayIndex: number | 'all'
  coords: readonly LngLat[]
  dashed: boolean
  theme: 'light' | 'dark'
}): string {
  const first = input.coords[0]
  const last = input.coords[input.coords.length - 1]
  const firstKey = first ? `${first[0].toFixed(4)},${first[1].toFixed(4)}` : ''
  const lastKey = last ? `${last[0].toFixed(4)},${last[1].toFixed(4)}` : ''
  return `${input.tripId}|${input.dayIndex}|${input.theme}|${input.dashed ? 'd' : 'r'}|${input.coords.length}|${firstKey}|${lastKey}`
}

/** Matches CSS `--ease-exit: cubic-bezier(.4, 0, 1, 1)`. */
export function easeExit(t: number): number {
  if (!Number.isFinite(t) || t <= 0) return 0
  if (t >= 1) return 1
  // Solve B_x(u) = 1.2u + 0.6u^2 - 0.8u^3 = t with Newton-Raphson.
  let u = t
  for (let i = 0; i < 6; i++) {
    const x = 1.2 * u + 0.6 * u * u - 0.8 * u * u * u - t
    const dx = 1.2 + 1.2 * u - 2.4 * u * u
    if (Math.abs(x) < 1e-5 || Math.abs(dx) < 1e-6) break
    u = Math.max(0, Math.min(1, u - x / dx))
  }
  return 3 * u * u - 2 * u * u * u
}

export interface DayDrawFadeSample {
  opacity: number
  done: boolean
}

/** Opacity multiplier (1 -> 0) for fading out an interrupted partial route draw. */
export function sampleDayDrawFade(elapsedMs: number, durationMs: number): DayDrawFadeSample {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return { opacity: 0, done: true }
  }
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0
  if (elapsed >= durationMs) {
    return { opacity: 0, done: true }
  }
  return {
    opacity: Math.max(0, Math.min(1, 1 - easeExit(elapsed / durationMs))),
    done: false,
  }
}

export type DayDrawExitReason =
  | 'day-switch'
  | 'theme-swap'
  | 'unmount'
  | 'paused'
  | 'disabled'
  | 'camera-owned'
  | 'gesture'
  | 'data-change'

export interface DayDrawFadeGateInput {
  phase: 'idle' | 'waiting' | 'holding' | 'drawing'
  reason: DayDrawExitReason
  reducedMotion: boolean
  fadeDurationMs: number
  hasVisiblePartial: boolean
}

/** Fade out only when a visible active draw is interrupted by switching day or to All. */
export function shouldFadeDayDrawExit(input: DayDrawFadeGateInput): boolean {
  if (input.phase !== 'drawing') return false
  if (input.reason !== 'day-switch') return false
  if (input.reducedMotion) return false
  if (!Number.isFinite(input.fadeDurationMs) || input.fadeDurationMs <= 0) return false
  if (!input.hasVisiblePartial) return false
  return true
}

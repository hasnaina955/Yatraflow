import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { haversineKm } from '../src/lib/geo'
import { dayDrawDurationMs, STORY_TIMING, type LngLat } from '../src/lib/routeStory'
import {
  ROUTE_DRAW_FADE_TOKEN,
  ROUTE_DRAW_ROAD_HOLD_MS,
  ROUTE_STORY_DOT_CORE_LAYER,
  ROUTE_STORY_DOT_GLOW_LAYER,
  ROUTE_STORY_DOT_SOURCE,
  ROUTE_STORY_FADE_CASING_LAYER,
  ROUTE_STORY_FADE_DOT_CORE_LAYER,
  ROUTE_STORY_FADE_DOT_GLOW_LAYER,
  ROUTE_STORY_FADE_DOT_SOURCE,
  ROUTE_STORY_FADE_LINE_LAYER,
  ROUTE_STORY_FADE_SOURCE,
  buildDayDrawPlan,
  copyLngLatList,
  dayDrawSignature,
  dayVisitKey,
  easeExit,
  isDayRoadPending,
  resolveDayDrawStart,
  sampleDayDraw,
  sampleDayDrawFade,
  setDayCorridorHidden,
  shouldAnimateDayDraw,
  shouldFadeDayDrawExit,
} from '../src/lib/routeDrawMotion'

const SAMPLE_PATH: LngLat[] = [
  [76.2673, 9.9312],
  [76.6413, 10.1076],
  [77.0595, 10.0889],
]

const SAMPLE_STOPS = [
  { id: 's1', name: 'Kochi', lng: SAMPLE_PATH[0][0], lat: SAMPLE_PATH[0][1] },
  { id: 's2', name: 'Adimali', lng: SAMPLE_PATH[1][0], lat: SAMPLE_PATH[1][1] },
  { id: 's3', name: 'Munnar', lng: SAMPLE_PATH[2][0], lat: SAMPLE_PATH[2][1] },
]

function lengthKm(coords: readonly LngLat[]): number {
  let sum = 0
  for (let i = 1; i < coords.length; i++) {
    sum += haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
  }
  return sum
}

describe('routeDrawMotion', () => {
  it('keys per-visit memory by trip and day index', () => {
    expect(dayVisitKey('trip-a', 0)).toBe('trip-a:0')
    expect(dayVisitKey('trip-a', 1)).not.toBe(dayVisitKey('trip-a', 0))
    expect(dayVisitKey('trip-b', 0)).not.toBe(dayVisitKey('trip-a', 0))
  })

  it('hides and restores only the corridor layers that exist, through layout visibility', () => {
    const present = new Set(['route-layer-yf-day-corridor-2', 'geojson-line-yf-day-edge-2--1'])
    const calls: unknown[][] = []
    const map = {
      getLayer: (id: string) => (present.has(id) ? {} : undefined),
      setLayoutProperty: (...args: unknown[]) => { calls.push(args) },
    }
    setDayCorridorHidden(map, 2, true)
    setDayCorridorHidden(map, 2, false)
    expect(calls).toEqual([
      ['route-layer-yf-day-corridor-2', 'visibility', 'none'],
      ['geojson-line-yf-day-edge-2--1', 'visibility', 'none'],
      ['route-layer-yf-day-corridor-2', 'visibility', 'visible'],
      ['geojson-line-yf-day-edge-2--1', 'visibility', 'visible'],
    ])
  })

  it('gates animation on opt-in, single day, unseen, motion pref, idle edit, and camera ownership', () => {
    const base = {
      enabled: true,
      dayFilter: 1 as number | 'all',
      seen: false,
      reducedMotion: false,
      paused: false,
      cameraOwnedElsewhere: false,
      coords: SAMPLE_PATH,
    }
    expect(shouldAnimateDayDraw(base)).toBe(true)
    expect(shouldAnimateDayDraw({ ...base, enabled: false })).toBe(false)
    expect(shouldAnimateDayDraw({ ...base, dayFilter: 'all' })).toBe(false)
    expect(shouldAnimateDayDraw({ ...base, seen: true })).toBe(false)
    expect(shouldAnimateDayDraw({ ...base, reducedMotion: true })).toBe(false)
    expect(shouldAnimateDayDraw({ ...base, paused: true })).toBe(false)
    expect(shouldAnimateDayDraw({ ...base, cameraOwnedElsewhere: true })).toBe(false)
    expect(shouldAnimateDayDraw({ ...base, coords: [SAMPLE_PATH[0]] })).toBe(false)
    expect(shouldAnimateDayDraw({ ...base, coords: [] })).toBe(false)
  })

  it('builds a single-day flat story that takes glide and distance-scaled draw times from the story', () => {
    const plan = buildDayDrawPlan({
      dayIndex: 1,
      color: '#C27109',
      coords: SAMPLE_PATH,
      dashed: false,
      stops: SAMPLE_STOPS,
    })!
    expect(plan).not.toBeNull()
    const seg = plan.story.segments[0]
    const expectedDrawMs = dayDrawDurationMs(lengthKm(SAMPLE_PATH))
    expect(plan.glideMs).toBe(seg.glideMs)
    expect(plan.drawMs).toBe(seg.drawMs)
    expect(plan.glideMs).toBe(STORY_TIMING.maxGlideMs)
    expect(plan.drawMs).toBe(expectedDrawMs)
    expect(plan.totalMs).toBe(expectedDrawMs + STORY_TIMING.pinPopMs)

    const shortCoords: LngLat[] = [[76.2673, 9.9312], [76.3573, 9.9312]] // ~10 km
    const longCoords: LngLat[] = [[76.0, 10.0], [78.0, 10.0]] // ~219 km
    const shortPlan = buildDayDrawPlan({ dayIndex: 0, color: '#0D8D82', coords: shortCoords, dashed: false, stops: [] })!
    const longPlan = buildDayDrawPlan({ dayIndex: 0, color: '#0D8D82', coords: longCoords, dashed: false, stops: [] })!
    expect(shortPlan.drawMs).toBe(STORY_TIMING.shortDrawMs)
    expect(longPlan.drawMs).toBe(STORY_TIMING.longDrawMs)
    expect(shortPlan.totalMs).toBe(STORY_TIMING.shortDrawMs + STORY_TIMING.pinPopMs)
    expect(longPlan.totalMs).toBe(STORY_TIMING.longDrawMs + STORY_TIMING.pinPopMs)

    const atStart = sampleDayDraw(plan, 0)
    expect(atStart.done).toBe(false)
    expect(atStart.coords).toEqual([])
    expect(atStart.tip).toBeNull()
    expect(atStart.pins.map(p => p.id)).toEqual(['s1'])

    const early = sampleDayDraw(plan, 100)
    expect(early.done).toBe(false)
    expect(early.coords.length).toBeGreaterThanOrEqual(2)
    expect(early.tip).not.toBeNull()

    const mid = sampleDayDraw(plan, plan.drawMs / 2)
    expect(mid.done).toBe(false)
    expect(mid.tip).not.toBeNull()
    expect(lengthKm(mid.coords) / lengthKm(SAMPLE_PATH)).toBeCloseTo(0.5, 2)
    expect(mid.pins.some(p => p.id === 's1')).toBe(true)

    const end = sampleDayDraw(plan, plan.totalMs)
    expect(end.done).toBe(true)
    expect(end.tip).toBeNull()
    expect(end.coords).toEqual(SAMPLE_PATH)
    expect(end.pins).toEqual([
      { id: 's1', scale: 1 },
      { id: 's2', scale: 1 },
      { id: 's3', scale: 1 },
    ])
  })

  it('returns mutable copies even when the underlying story frame shares frozen arrays', () => {
    const plan = buildDayDrawPlan({
      dayIndex: 0,
      color: '#0D8D82',
      coords: SAMPLE_PATH,
      dashed: false,
      stops: SAMPLE_STOPS,
    })!
    const done = sampleDayDraw(plan, plan.totalMs)
    expect(Object.isFrozen(done.coords)).toBe(false)
    expect(() => {
      done.coords[0][0] = 0
    }).not.toThrow()
    // A change to the sample must not alter the plan's fullCoords or later samples.
    expect(sampleDayDraw(plan, plan.totalMs).coords[0][0]).toBe(SAMPLE_PATH[0][0])

    const copied = copyLngLatList(SAMPLE_PATH)
    copied[0][1] = 12
    expect(SAMPLE_PATH[0][1]).toBe(9.9312)
  })

  it('preserves dashed flag and keeps line length monotonic', () => {
    const plan = buildDayDrawPlan({
      dayIndex: 2,
      color: '#7D5EFC',
      coords: SAMPLE_PATH,
      dashed: true,
      stops: SAMPLE_STOPS,
    })!
    expect(plan.dashed).toBe(true)
    let prevKm = 0
    for (let ms = 0; ms <= plan.totalMs; ms += 32) {
      const sample = sampleDayDraw(plan, ms)
      const km = lengthKm(sample.coords)
      expect(km).toBeGreaterThanOrEqual(prevKm - 1e-9)
      prevKm = km
    }
    expect(prevKm).toBeCloseTo(lengthKm(SAMPLE_PATH), 6)
  })

  it('returns null when there are fewer than two points and changes signature on key edits', () => {
    expect(
      buildDayDrawPlan({ dayIndex: 0, color: '#0D8D82', coords: [SAMPLE_PATH[0]], dashed: false, stops: [] }),
    ).toBeNull()

    const a = dayDrawSignature({ tripId: 't1', dayIndex: 0, coords: SAMPLE_PATH, dashed: false, theme: 'light' })
    const b = dayDrawSignature({ tripId: 't1', dayIndex: 0, coords: SAMPLE_PATH, dashed: false, theme: 'dark' })
    const c = dayDrawSignature({ tripId: 't1', dayIndex: 1, coords: SAMPLE_PATH, dashed: false, theme: 'light' })
    const d = dayDrawSignature({ tripId: 't1', dayIndex: 0, coords: SAMPLE_PATH, dashed: true, theme: 'light' })
    const e = dayDrawSignature({ tripId: 't2', dayIndex: 0, coords: SAMPLE_PATH, dashed: false, theme: 'light' })
    expect(new Set([a, b, c, d, e]).size).toBe(5)
  })

  it('detects when a selected day still has a road fetch in flight', () => {
    const base = {
      canDrawRoute: true,
      isAirMode: false,
      dayFilter: 1 as number | 'all',
      pointCount: 2,
      hasMeasuredGeom: false,
      hasCachedGeom: false,
      fetchFailed: false,
    }
    expect(isDayRoadPending(base)).toBe(true)
    expect(isDayRoadPending({ ...base, canDrawRoute: false })).toBe(false)
    expect(isDayRoadPending({ ...base, isAirMode: true })).toBe(false)
    expect(isDayRoadPending({ ...base, dayFilter: 'all' })).toBe(false)
    expect(isDayRoadPending({ ...base, pointCount: 1 })).toBe(false)
    expect(isDayRoadPending({ ...base, hasMeasuredGeom: true })).toBe(false)
    expect(isDayRoadPending({ ...base, hasCachedGeom: true })).toBe(false)
    expect(isDayRoadPending({ ...base, fetchFailed: true })).toBe(false)
  })

  it('holds draw start up to 1500 ms for a pending road and leaves timed-out stand-ins unseen', () => {
    expect(ROUTE_DRAW_ROAD_HOLD_MS).toBe(1500)
    expect(resolveDayDrawStart({ roadPending: true, holdTimedOut: false })).toEqual({
      action: 'hold',
      holdMs: 1500,
      markSeen: false,
    })
    expect(resolveDayDrawStart({ roadPending: true, holdTimedOut: true })).toEqual({
      action: 'draw',
      markSeen: false,
    })
    expect(resolveDayDrawStart({ roadPending: false, holdTimedOut: false })).toEqual({
      action: 'draw',
      markSeen: true,
    })
    expect(resolveDayDrawStart({ roadPending: false, holdTimedOut: true })).toEqual({
      action: 'draw',
      markSeen: true,
    })
    expect(resolveDayDrawStart({ roadPending: true, holdTimedOut: false, maxHoldMs: 0 })).toEqual({
      action: 'draw',
      markSeen: false,
    })
  })

  it('uses distinct fade source and layer ids and a documented motion token', () => {
    expect(ROUTE_DRAW_FADE_TOKEN).toBe('--motion-med')
    const ids = [
      ROUTE_STORY_DOT_SOURCE,
      ROUTE_STORY_DOT_GLOW_LAYER,
      ROUTE_STORY_DOT_CORE_LAYER,
      ROUTE_STORY_FADE_SOURCE,
      ROUTE_STORY_FADE_CASING_LAYER,
      ROUTE_STORY_FADE_LINE_LAYER,
      ROUTE_STORY_FADE_DOT_SOURCE,
      ROUTE_STORY_FADE_DOT_GLOW_LAYER,
      ROUTE_STORY_FADE_DOT_CORE_LAYER,
    ]
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('fades interrupted partial draws out on --ease-exit and finishes cleanly', () => {
    expect(easeExit(-0.5)).toBe(0)
    expect(easeExit(0)).toBe(0)
    expect(easeExit(1)).toBe(1)
    expect(easeExit(1.5)).toBe(1)
    // cubic-bezier(.4, 0, 1, 1) starts slower than linear and accelerates away.
    expect(easeExit(0.25)).toBeLessThan(0.25)
    expect(easeExit(0.5)).toBeLessThan(0.5)
    expect(easeExit(0.75)).toBeLessThan(0.75)

    expect(sampleDayDrawFade(0, 240)).toEqual({ opacity: 1, done: false })
    expect(sampleDayDrawFade(-10, 240)).toEqual({ opacity: 1, done: false })
    const mid = sampleDayDrawFade(120, 240)
    expect(mid.done).toBe(false)
    expect(mid.opacity).toBeGreaterThan(0.5)
    expect(mid.opacity).toBeLessThan(1)
    expect(sampleDayDrawFade(240, 240)).toEqual({ opacity: 0, done: true })
    expect(sampleDayDrawFade(500, 240)).toEqual({ opacity: 0, done: true })
    expect(sampleDayDrawFade(10, 0)).toEqual({ opacity: 0, done: true })
    expect(sampleDayDrawFade(10, Number.NaN)).toEqual({ opacity: 0, done: true })

    let prev = 1
    for (let ms = 0; ms <= 240; ms += 16) {
      const s = sampleDayDrawFade(ms, 240)
      expect(s.opacity).toBeLessThanOrEqual(prev + 1e-9)
      prev = s.opacity
    }
    expect(prev).toBe(0)
  })

  it('fades only when an active visible draw is interrupted by switching days or to All', () => {
    const base = {
      phase: 'drawing' as const,
      reason: 'day-switch' as const,
      reducedMotion: false,
      fadeDurationMs: 240,
      hasVisiblePartial: true,
    }
    expect(shouldFadeDayDrawExit(base)).toBe(true)
    expect(shouldFadeDayDrawExit({ ...base, phase: 'idle' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, phase: 'waiting' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, phase: 'holding' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reason: 'theme-swap' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reason: 'unmount' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reason: 'paused' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reason: 'disabled' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reason: 'camera-owned' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reason: 'gesture' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reason: 'data-change' })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, reducedMotion: true })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, fadeDurationMs: 0 })).toBe(false)
    expect(shouldFadeDayDrawExit({ ...base, hasVisiblePartial: false })).toBe(false)
  })
})

describe('route draw map wiring', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

  it('compares the inline canvas size before it skips a resize', () => {
    // The stylesheet forces the canvas to 100%, so canvas.clientWidth can never be stale.
    const tripMap = source('../src/components/TripMap.tsx')
    expect(tripMap).toContain('parseFloat(canvas.style.width)')
    expect(tripMap).not.toContain('canvas.clientWidth')
  })

  it('fades a rough line in the rough ink, not the day colour', () => {
    expect(source('../src/components/TripMap.tsx')).toContain('roughColor={warnInk}')
    const overlay = source('../src/components/map/DayRouteDrawOverlay.tsx')
    expect(overlay).toContain("'line-color': snap.lineColor")
  })
})

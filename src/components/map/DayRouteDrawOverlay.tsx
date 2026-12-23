// ============ Single-day route drawing overlay ============
// Runs inside <MapLibreMap> so it reads mapcn's `isLoaded` (loaded + style
// loaded) and cleans up safely across theme swaps. Updates the selected day's
// existing MapLibre GeoJSON sources, a glowing day-coloured tip dot, and stop
// pin elements imperatively each animation frame — zero React state per frame.
import { useEffect, useRef, type MutableRefObject } from 'react'
import { useMap } from '../mapcn/map'
import { motionExitTiming, prefersReducedMotion } from '../../lib/motion'
import { ROUTE_PAINT } from '../../lib/mapStyles/routeTreatment'
import type { StoryStop } from '../../lib/routeStory'
import {
  ROUTE_DRAW_FADE_TOKEN,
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
  resolveDayDrawStart,
  sampleDayDraw,
  sampleDayDrawFade,
  setDayCorridorHidden,
  shouldAnimateDayDraw,
  shouldFadeDayDrawExit,
  type DayDrawPlan,
} from '../../lib/routeDrawMotion'

const FADE_ROUGH_DASH: [number, number] = [2, 2]

interface FadeSnapshot {
  coords: [number, number][]
  tip: [number, number] | null
  color: string
  lineColor: string
  dashed: boolean
  dark: boolean
}

export interface RouteDrawController {
  /** Hide the incoming day's line and pins immediately before its camera glide. */
  prime(dayIndex: number): void
  /** Start drawing the primed day at elapsed 0 ms when the real glide finishes. */
  start(dayIndex: number): void
  /** Cancel any pending or active draw and restore the exact final map state. */
  finish(): void
}

interface GeoJSONSourceLike {
  setData(data: unknown): void
}

interface OverlayMapLike {
  getContainer(): HTMLElement
  getCanvas(): HTMLCanvasElement
  getSource(id: string): unknown
  addSource(id: string, spec: unknown): void
  removeSource(id: string): void
  getLayer(id: string): unknown
  addLayer(spec: unknown): void
  removeLayer(id: string): void
  setPaintProperty(layerId: string, prop: string, value: unknown): void
  setLayoutProperty(layerId: string, prop: string, value: unknown): void
}

const EMPTY_POINTS = { type: 'FeatureCollection' as const, features: [] }

function lineFeature(coordinates: [number, number][]) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'LineString' as const,
      coordinates: coordinates.length >= 2 ? coordinates : [],
    },
  }
}

function pointCollection(tip: [number, number] | null) {
  if (!tip) return EMPTY_POINTS
  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: {},
        geometry: { type: 'Point' as const, coordinates: tip },
      },
    ],
  }
}

function setSourceData(map: OverlayMapLike, sourceId: string, data: unknown): void {
  try {
    const source = map.getSource(sourceId) as GeoJSONSourceLike | undefined
    source?.setData(data)
  } catch {
    // style swapped mid-flight
  }
}

function ensureDotLayers(map: OverlayMapLike, color: string, dark: boolean): void {
  if (!map.getSource(ROUTE_STORY_DOT_SOURCE)) {
    map.addSource(ROUTE_STORY_DOT_SOURCE, { type: 'geojson', data: EMPTY_POINTS })
  }
  if (!map.getLayer(ROUTE_STORY_DOT_GLOW_LAYER)) {
    map.addLayer({
      id: ROUTE_STORY_DOT_GLOW_LAYER,
      type: 'circle',
      source: ROUTE_STORY_DOT_SOURCE,
      paint: {
        'circle-radius': 15,
        'circle-blur': 0.72,
        'circle-opacity': 0.55,
        'circle-color': color,
        'circle-pitch-alignment': 'map',
      },
    })
  } else {
    map.setPaintProperty(ROUTE_STORY_DOT_GLOW_LAYER, 'circle-color', color)
  }
  if (!map.getLayer(ROUTE_STORY_DOT_CORE_LAYER)) {
    map.addLayer({
      id: ROUTE_STORY_DOT_CORE_LAYER,
      type: 'circle',
      source: ROUTE_STORY_DOT_SOURCE,
      paint: {
        'circle-radius': 6,
        'circle-color': color,
        'circle-opacity': 1,
        'circle-stroke-width': 2,
        'circle-stroke-color': dark ? '#0B2545' : '#FFFFFF',
        'circle-pitch-alignment': 'map',
      },
    })
  } else {
    map.setPaintProperty(ROUTE_STORY_DOT_CORE_LAYER, 'circle-color', color)
    map.setPaintProperty(ROUTE_STORY_DOT_CORE_LAYER, 'circle-stroke-color', dark ? '#0B2545' : '#FFFFFF')
  }
}

function removeDotLayers(map: OverlayMapLike): void {
  try {
    if (map.getLayer(ROUTE_STORY_DOT_CORE_LAYER)) map.removeLayer(ROUTE_STORY_DOT_CORE_LAYER)
    if (map.getLayer(ROUTE_STORY_DOT_GLOW_LAYER)) map.removeLayer(ROUTE_STORY_DOT_GLOW_LAYER)
    if (map.getSource(ROUTE_STORY_DOT_SOURCE)) map.removeSource(ROUTE_STORY_DOT_SOURCE)
  } catch {
    // style swapped or map removed
  }
}

function removeFadeLayers(map: OverlayMapLike): void {
  try {
    if (map.getLayer(ROUTE_STORY_FADE_DOT_CORE_LAYER)) map.removeLayer(ROUTE_STORY_FADE_DOT_CORE_LAYER)
    if (map.getLayer(ROUTE_STORY_FADE_DOT_GLOW_LAYER)) map.removeLayer(ROUTE_STORY_FADE_DOT_GLOW_LAYER)
    if (map.getSource(ROUTE_STORY_FADE_DOT_SOURCE)) map.removeSource(ROUTE_STORY_FADE_DOT_SOURCE)
    if (map.getLayer(ROUTE_STORY_FADE_LINE_LAYER)) map.removeLayer(ROUTE_STORY_FADE_LINE_LAYER)
    if (map.getLayer(ROUTE_STORY_FADE_CASING_LAYER)) map.removeLayer(ROUTE_STORY_FADE_CASING_LAYER)
    if (map.getSource(ROUTE_STORY_FADE_SOURCE)) map.removeSource(ROUTE_STORY_FADE_SOURCE)
  } catch {
    // style swapped or map removed
  }
}

function ensureFadeLayers(map: OverlayMapLike, snap: FadeSnapshot): void {
  removeFadeLayers(map)
  if (snap.coords.length >= 2) {
    map.addSource(ROUTE_STORY_FADE_SOURCE, { type: 'geojson', data: lineFeature(snap.coords) })
    map.addLayer({
      id: ROUTE_STORY_FADE_CASING_LAYER,
      type: 'line',
      source: ROUTE_STORY_FADE_SOURCE,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': snap.dark ? '#0B2545' : '#FFFFFF',
        'line-width': ROUTE_PAINT.selectedCasingWidth,
        'line-opacity': snap.dark ? 0.6 : 0.75,
      },
    })
    map.addLayer({
      id: ROUTE_STORY_FADE_LINE_LAYER,
      type: 'line',
      source: ROUTE_STORY_FADE_SOURCE,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': snap.lineColor,
        'line-width': snap.dashed ? 3.5 : ROUTE_PAINT.selectedWidth,
        'line-opacity': snap.dashed ? 0.9 : 0.95,
        ...(snap.dashed ? { 'line-dasharray': FADE_ROUGH_DASH } : {}),
      },
    })
  }
  if (snap.tip) {
    map.addSource(ROUTE_STORY_FADE_DOT_SOURCE, { type: 'geojson', data: pointCollection(snap.tip) })
    map.addLayer({
      id: ROUTE_STORY_FADE_DOT_GLOW_LAYER,
      type: 'circle',
      source: ROUTE_STORY_FADE_DOT_SOURCE,
      paint: {
        'circle-radius': 15,
        'circle-blur': 0.72,
        'circle-opacity': 0.55,
        'circle-color': snap.color,
        'circle-pitch-alignment': 'map',
      },
    })
    map.addLayer({
      id: ROUTE_STORY_FADE_DOT_CORE_LAYER,
      type: 'circle',
      source: ROUTE_STORY_FADE_DOT_SOURCE,
      paint: {
        'circle-radius': 6,
        'circle-color': snap.color,
        'circle-opacity': 1,
        'circle-stroke-width': 2,
        'circle-stroke-color': snap.dark ? '#0B2545' : '#FFFFFF',
        'circle-stroke-opacity': 1,
        'circle-pitch-alignment': 'map',
      },
    })
  }
}

function applyFadeOpacity(map: OverlayMapLike, opacity: number, snap: FadeSnapshot): void {
  const casingBase = snap.dark ? 0.6 : 0.75
  const lineBase = snap.dashed ? 0.9 : 0.95
  try {
    if (map.getLayer(ROUTE_STORY_FADE_CASING_LAYER)) {
      map.setPaintProperty(ROUTE_STORY_FADE_CASING_LAYER, 'line-opacity', casingBase * opacity)
    }
    if (map.getLayer(ROUTE_STORY_FADE_LINE_LAYER)) {
      map.setPaintProperty(ROUTE_STORY_FADE_LINE_LAYER, 'line-opacity', lineBase * opacity)
    }
    if (map.getLayer(ROUTE_STORY_FADE_DOT_GLOW_LAYER)) {
      map.setPaintProperty(ROUTE_STORY_FADE_DOT_GLOW_LAYER, 'circle-opacity', 0.55 * opacity)
    }
    if (map.getLayer(ROUTE_STORY_FADE_DOT_CORE_LAYER)) {
      map.setPaintProperty(ROUTE_STORY_FADE_DOT_CORE_LAYER, 'circle-opacity', opacity)
      map.setPaintProperty(ROUTE_STORY_FADE_DOT_CORE_LAYER, 'circle-stroke-opacity', opacity)
    }
  } catch {
    // style swapped mid-flight
  }
}

function pinNodesFor(container: HTMLElement, stopId: string): {
  pin: HTMLElement | null
  pills: HTMLElement[]
} {
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(stopId)
    : stopId.replace(/"/g, '\\"')
  const pin = container.querySelector<HTMLElement>(`.yf-pin-cluster[data-story-pin-id="${escaped}"]`)
  if (!pin) return { pin: null, pills: [] }
  const anchor = pin.closest('.mv2-pin-anchor')
  const pills = anchor
    ? Array.from(anchor.querySelectorAll<HTMLElement>('.mv2-stop-tag, .mv2-pin-clock'))
    : []
  return { pin, pills }
}

function setPinStyle(container: HTMLElement, stopId: string, scale: number | null): void {
  const { pin, pills } = pinNodesFor(container, stopId)
  if (!pin) return
  if (scale === null) {
    pin.style.scale = ''
    pin.style.opacity = ''
    pin.style.pointerEvents = ''
    for (const pill of pills) pill.style.visibility = ''
    return
  }
  if (scale <= 0.001) {
    pin.style.scale = '0'
    pin.style.opacity = '0'
    pin.style.pointerEvents = 'none'
    for (const pill of pills) pill.style.visibility = 'hidden'
    return
  }
  pin.style.scale = String(scale)
  pin.style.opacity = String(Math.min(1, scale * 1.4))
  pin.style.pointerEvents = ''
  for (const pill of pills) pill.style.visibility = ''
}

function clearAllPinStyles(container: HTMLElement, stopIds: readonly string[]): void {
  for (const id of stopIds) setPinStyle(container, id, null)
}

export interface DayRouteDrawOverlayProps {
  tripId: string
  dayFilter: number | 'all'
  coords: [number, number][]
  color: string
  /** The ink of a route with no measured road. The drawn line wears it, so the fade must too. */
  roughColor: string
  dashed: boolean
  roadPending?: boolean
  theme: 'light' | 'dark'
  stops: StoryStop[]
  enabled: boolean
  paused: boolean
  cameraOwnedElsewhere: boolean
  seenKeysRef: MutableRefObject<Set<string>>
  controllerRef: MutableRefObject<RouteDrawController | null>
}

export function DayRouteDrawOverlay(props: DayRouteDrawOverlayProps) {
  const { map, isLoaded } = useMap()
  const propsRef = useRef(props)
  useEffect(() => { propsRef.current = props })
  const resumeHoldRef = useRef<((dayIndex: number, holdTimedOut: boolean) => void) | null>(null)
  const fadeOutRef = useRef<(() => boolean) | null>(null)
  const cancelFadeRef = useRef<(() => void) | null>(null)

  const fadeRef = useRef<{
    rafId: number | null
    startAt: number
    durationMs: number
    snap: FadeSnapshot | null
  }>({
    rafId: null,
    startAt: 0,
    durationMs: 0,
    snap: null,
  })

  const stateRef = useRef<{
    phase: 'idle' | 'waiting' | 'holding' | 'drawing'
    dayIndex: number | null
    sig: string | null
    rafId: number | null
    holdTimerId: number | null
    plan: DayDrawPlan | null
    startAt: number
    stopIds: string[]
    fullCoords: [number, number][]
    theme: 'light' | 'dark'
    lastCoords: [number, number][]
    lastTip: [number, number] | null
  }>({
    phase: 'idle',
    dayIndex: null,
    sig: null,
    rafId: null,
    holdTimerId: null,
    plan: null,
    startAt: 0,
    stopIds: [],
    fullCoords: [],
    theme: props.theme,
    lastCoords: [],
    lastTip: null,
  })

  const sig = dayDrawSignature({
    tripId: props.tripId,
    dayIndex: props.dayFilter,
    coords: props.coords,
    dashed: props.dashed,
    theme: props.theme,
  })

  useEffect(() => {
    const mapInstance = map as unknown as OverlayMapLike | null
    if (!mapInstance) {
      propsRef.current.controllerRef.current = null
      return
    }
    const container = mapInstance.getContainer()

    const restoreDay = (dayIndex: number, fullCoords: [number, number][], stopIds: string[]) => {
      const feature = lineFeature(fullCoords)
      setSourceData(mapInstance, `route-source-yf-day-casing-${dayIndex}`, feature)
      setSourceData(mapInstance, `route-source-yf-day-line-${dayIndex}`, feature)
      setDayCorridorHidden(mapInstance, dayIndex, false)
      setSourceData(mapInstance, ROUTE_STORY_DOT_SOURCE, EMPTY_POINTS)
      clearAllPinStyles(container, stopIds)
      delete container.dataset.routeDrawing
    }

    const clearHoldTimer = () => {
      const st = stateRef.current
      if (st.holdTimerId != null) {
        window.clearTimeout(st.holdTimerId)
        st.holdTimerId = null
      }
    }

    const hideDay = (dayIndex: number, stopIds: string[]) => {
      const emptyLine = lineFeature([])
      setSourceData(mapInstance, `route-source-yf-day-casing-${dayIndex}`, emptyLine)
      setSourceData(mapInstance, `route-source-yf-day-line-${dayIndex}`, emptyLine)
      setDayCorridorHidden(mapInstance, dayIndex, true)
      for (const id of stopIds) setPinStyle(container, id, 0)
    }

    const cancelFade = () => {
      const f = fadeRef.current
      if (f.rafId != null) {
        cancelAnimationFrame(f.rafId)
        f.rafId = null
      }
      f.snap = null
      f.durationMs = 0
      removeFadeLayers(mapInstance)
      if (stateRef.current.phase === 'idle') {
        delete container.dataset.routeDrawing
      }
    }

    const startFade = (snap: FadeSnapshot, durationMs: number) => {
      cancelFade()
      try {
        ensureFadeLayers(mapInstance, snap)
      } catch {
        removeFadeLayers(mapInstance)
        return
      }
      const f = fadeRef.current
      f.snap = snap
      f.durationMs = durationMs
      f.startAt = performance.now()
      if (stateRef.current.phase === 'idle') {
        container.dataset.routeDrawing = 'fading'
      }
      const tickFade = () => {
        const activeFade = fadeRef.current
        if (!activeFade.snap) return
        const sample = sampleDayDrawFade(performance.now() - activeFade.startAt, activeFade.durationMs)
        if (sample.done) {
          cancelFade()
          return
        }
        applyFadeOpacity(mapInstance, sample.opacity, activeFade.snap)
        activeFade.rafId = requestAnimationFrame(tickFade)
      }
      tickFade()
    }

    const fadeOut = (): boolean => {
      const st = stateRef.current
      const durationMs = prefersReducedMotion() ? 0 : motionExitTiming(ROUTE_DRAW_FADE_TOKEN).duration
      const hasVisiblePartial = st.lastCoords.length >= 2 || st.lastTip != null
      if (!shouldFadeDayDrawExit({
        phase: st.phase,
        reason: 'day-switch',
        reducedMotion: prefersReducedMotion(),
        fadeDurationMs: durationMs,
        hasVisiblePartial,
      }) || !st.plan || st.dayIndex == null) {
        return false
      }
      const snap: FadeSnapshot = {
        coords: copyLngLatList(st.lastCoords),
        tip: st.lastTip ? [st.lastTip[0], st.lastTip[1]] : null,
        color: st.plan.color,
        lineColor: st.plan.dashed ? propsRef.current.roughColor : st.plan.color,
        dashed: st.plan.dashed,
        dark: st.theme === 'dark',
      }
      clearHoldTimer()
      if (st.rafId != null) {
        cancelAnimationFrame(st.rafId)
        st.rafId = null
      }
      const prevDay = st.dayIndex
      const prevStops = st.stopIds
      st.phase = 'idle'
      st.dayIndex = null
      st.sig = null
      st.plan = null
      st.stopIds = []
      st.fullCoords = []
      st.lastCoords = []
      st.lastTip = null
      setDayCorridorHidden(mapInstance, prevDay, false)
      setSourceData(mapInstance, ROUTE_STORY_DOT_SOURCE, EMPTY_POINTS)
      clearAllPinStyles(container, prevStops)
      startFade(snap, durationMs)
      return true
    }

    const finish = () => {
      const st = stateRef.current
      clearHoldTimer()
      if (st.rafId != null) {
        cancelAnimationFrame(st.rafId)
        st.rafId = null
      }
      const prevDay = st.dayIndex
      const prevCoords = st.fullCoords
      const prevStops = st.stopIds
      const prevPhase = st.phase
      st.phase = 'idle'
      st.dayIndex = null
      st.sig = null
      st.plan = null
      st.stopIds = []
      st.fullCoords = []
      st.lastCoords = []
      st.lastTip = null
      if (prevPhase !== 'idle' && prevDay != null) {
        const cur = propsRef.current
        const coordsToRestore = cur.dayFilter === prevDay && cur.coords.length >= 2 ? copyLngLatList(cur.coords) : prevCoords
        const stopsToRestore = cur.dayFilter === prevDay
          ? Array.from(new Set([...prevStops, ...cur.stops.map(s => s.id)]))
          : prevStops
        restoreDay(prevDay, coordsToRestore, stopsToRestore)
      } else {
        setSourceData(mapInstance, ROUTE_STORY_DOT_SOURCE, EMPTY_POINTS)
        if (!fadeRef.current.snap) delete container.dataset.routeDrawing
      }
    }

    const prime = (dayIndex: number) => {
      const cur = propsRef.current
      if (stateRef.current.phase !== 'idle') finish()
      if (!isLoaded || cur.dayFilter !== dayIndex) return
      const seen = cur.seenKeysRef.current.has(dayVisitKey(cur.tripId, dayIndex))
      const allowed = shouldAnimateDayDraw({
        enabled: cur.enabled,
        dayFilter: cur.dayFilter,
        seen,
        reducedMotion: prefersReducedMotion(),
        paused: cur.paused,
        cameraOwnedElsewhere: cur.cameraOwnedElsewhere,
        coords: cur.coords,
      })
      if (!allowed) return
      const stopIds = cur.stops.map(s => s.id)
      const fullCoords = copyLngLatList(cur.coords)
      stateRef.current = {
        phase: 'waiting',
        dayIndex,
        sig: dayDrawSignature({
          tripId: cur.tripId,
          dayIndex: cur.dayFilter,
          coords: cur.coords,
          dashed: cur.dashed,
          theme: cur.theme,
        }),
        rafId: null,
        holdTimerId: null,
        plan: null,
        startAt: 0,
        stopIds,
        fullCoords,
        theme: cur.theme,
        lastCoords: [],
        lastTip: null,
      }
      // Hide the incoming line, corridor and pins before the glide completes so nothing flashes.
      hideDay(dayIndex, stopIds)
      container.dataset.routeDrawing = 'waiting'
    }

    const beginDraw = (dayIndex: number, holdTimedOut: boolean) => {
      const st = stateRef.current
      const cur = propsRef.current
      if ((st.phase !== 'waiting' && st.phase !== 'holding') || st.dayIndex !== dayIndex) return
      clearHoldTimer()
      if (!isLoaded || cur.dayFilter !== dayIndex) {
        finish()
        return
      }
      const seen = cur.seenKeysRef.current.has(dayVisitKey(cur.tripId, dayIndex))
      const allowed = shouldAnimateDayDraw({
        enabled: cur.enabled,
        dayFilter: cur.dayFilter,
        seen,
        reducedMotion: prefersReducedMotion(),
        paused: cur.paused,
        cameraOwnedElsewhere: cur.cameraOwnedElsewhere,
        coords: cur.coords,
      })
      if (!allowed) {
        finish()
        return
      }
      const decision = resolveDayDrawStart({
        roadPending: Boolean(cur.roadPending),
        holdTimedOut,
      })
      if (decision.action === 'hold') {
        const stopIds = cur.stops.map(s => s.id)
        st.phase = 'holding'
        st.stopIds = stopIds
        st.fullCoords = copyLngLatList(cur.coords)
        st.sig = dayDrawSignature({
          tripId: cur.tripId,
          dayIndex: cur.dayFilter,
          coords: cur.coords,
          dashed: cur.dashed,
          theme: cur.theme,
        })
        hideDay(dayIndex, stopIds)
        container.dataset.routeDrawing = 'holding'
        st.holdTimerId = window.setTimeout(() => {
          stateRef.current.holdTimerId = null
          beginDraw(dayIndex, true)
        }, decision.holdMs)
        return
      }
      const plan = buildDayDrawPlan({
        dayIndex,
        color: cur.color,
        coords: cur.coords,
        dashed: cur.dashed,
        stops: cur.stops,
      })
      if (!plan) {
        finish()
        return
      }
      if (decision.markSeen) {
        cur.seenKeysRef.current.add(dayVisitKey(cur.tripId, dayIndex))
      }
      // Clear any previous fade layers before starting a fresh draw.
      cancelFade()
      try {
        ensureDotLayers(mapInstance, plan.color, cur.theme === 'dark')
      } catch {
        finish()
        return
      }
      st.phase = 'drawing'
      st.plan = plan
      st.stopIds = plan.stopIds
      st.fullCoords = copyLngLatList(plan.fullCoords)
      st.theme = cur.theme
      st.lastCoords = []
      st.lastTip = null
      st.startAt = performance.now()
      st.sig = dayDrawSignature({
        tripId: cur.tripId,
        dayIndex: cur.dayFilter,
        coords: cur.coords,
        dashed: cur.dashed,
        theme: cur.theme,
      })
      container.dataset.routeDrawing = 'active'

      const tick = () => {
        const active = stateRef.current
        if (active.phase !== 'drawing' || !active.plan || active.dayIndex == null) return
        const sample = sampleDayDraw(active.plan, performance.now() - active.startAt)
        active.lastCoords = sample.coords
        active.lastTip = sample.tip
        const feature = lineFeature(sample.coords)
        setSourceData(mapInstance, `route-source-yf-day-casing-${active.dayIndex}`, feature)
        setSourceData(mapInstance, `route-source-yf-day-line-${active.dayIndex}`, feature)
        setSourceData(mapInstance, ROUTE_STORY_DOT_SOURCE, pointCollection(sample.tip))
        // Every frame: a lens change can mount the corridor in the middle of the draw.
        setDayCorridorHidden(mapInstance, active.dayIndex, true)

        const shown = new Map<string, number>()
        for (const p of sample.pins) shown.set(p.id, p.scale)
        for (const id of active.stopIds) {
          setPinStyle(container, id, shown.get(id) ?? 0)
        }

        if (sample.done) {
          finish()
          return
        }
        active.rafId = requestAnimationFrame(tick)
      }
      // Run the first frame immediately at elapsed 0 ms.
      tick()
    }

    const start = (dayIndex: number) => {
      if (stateRef.current.phase !== 'waiting' || stateRef.current.dayIndex !== dayIndex) return
      beginDraw(dayIndex, false)
    }

    resumeHoldRef.current = (dayIndex: number, holdTimedOut: boolean) => {
      if (stateRef.current.phase !== 'holding' || stateRef.current.dayIndex !== dayIndex) return
      beginDraw(dayIndex, holdTimedOut)
    }
    fadeOutRef.current = fadeOut
    cancelFadeRef.current = cancelFade
    propsRef.current.controllerRef.current = { prime, start, finish }

    const onUserGesture = () => {
      if (stateRef.current.phase !== 'idle') finish()
    }
    container.addEventListener('pointerdown', onUserGesture, { capture: true, passive: true })
    container.addEventListener('touchstart', onUserGesture, { capture: true, passive: true })
    container.addEventListener('wheel', onUserGesture, { capture: true, passive: true })

    return () => {
      container.removeEventListener('pointerdown', onUserGesture, { capture: true })
      container.removeEventListener('touchstart', onUserGesture, { capture: true })
      container.removeEventListener('wheel', onUserGesture, { capture: true })
      cancelFade()
      if (stateRef.current.phase !== 'idle') finish()
      removeDotLayers(mapInstance)
      removeFadeLayers(mapInstance)
      delete container.dataset.routeDrawing
      resumeHoldRef.current = null
      fadeOutRef.current = null
      cancelFadeRef.current = null
      propsRef.current.controllerRef.current = null
    }
  }, [map, isLoaded])

  // Stop cleanly if day, trip data, dashed grade, theme, edit pause or camera ownership changes mid-draw.
  // While waiting for the camera glide or holding for a pending road, let the measured road replace
  // the stand-in cleanly: keep hidden during the glide, or start drawing at once once the hold resolves.
  // When switching to another day or to All during an active draw, fade the partial line and dot out.
  useEffect(() => {
    const st = stateRef.current
    if (props.paused || props.cameraOwnedElsewhere || !props.enabled) {
      cancelFadeRef.current?.()
      if (st.phase !== 'idle') propsRef.current.controllerRef.current?.finish()
      return
    }
    if (fadeRef.current.snap && (props.theme === 'dark') !== fadeRef.current.snap.dark) {
      cancelFadeRef.current?.()
    }
    if (st.phase === 'idle') return
    if (props.theme !== st.theme) {
      cancelFadeRef.current?.()
      propsRef.current.controllerRef.current?.finish()
      return
    }
    if (props.dayFilter !== st.dayIndex) {
      const faded = fadeOutRef.current?.() ?? false
      if (!faded) propsRef.current.controllerRef.current?.finish()
      return
    }
    if (st.phase === 'holding' && !props.roadPending && st.dayIndex != null) {
      resumeHoldRef.current?.(st.dayIndex, false)
      return
    }
    if (st.sig !== null && st.sig !== sig) {
      const sameDaySameTheme = (st.phase === 'waiting' || st.phase === 'holding')
        && st.sig.startsWith(`${props.tripId}|${props.dayFilter}|${props.theme}|`)
      const mapInstance = map as unknown as OverlayMapLike | null
      if (sameDaySameTheme && mapInstance && props.coords.length >= 2) {
        st.sig = sig
        st.fullCoords = copyLngLatList(props.coords)
        st.stopIds = props.stops.map(s => s.id)
        const emptyLine = lineFeature([])
        setSourceData(mapInstance, `route-source-yf-day-casing-${st.dayIndex}`, emptyLine)
        setSourceData(mapInstance, `route-source-yf-day-line-${st.dayIndex}`, emptyLine)
        if (st.dayIndex != null) setDayCorridorHidden(mapInstance, st.dayIndex, true)
        const container = mapInstance.getContainer()
        for (const id of st.stopIds) setPinStyle(container, id, 0)
        return
      }
      propsRef.current.controllerRef.current?.finish()
    }
  }, [map, sig, props.paused, props.cameraOwnedElsewhere, props.enabled, props.dayFilter, props.tripId, props.theme, props.coords, props.stops, props.roadPending])

  return null
}

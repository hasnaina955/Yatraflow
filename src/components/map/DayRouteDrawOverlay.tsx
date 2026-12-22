// ============ Single-day route drawing overlay ============
// Runs inside <MapLibreMap> so it reads mapcn's `isLoaded` (loaded + style
// loaded) and cleans up safely across theme swaps. Updates the selected day's
// existing MapLibre GeoJSON sources, a glowing day-coloured tip dot, and stop
// pin elements imperatively each animation frame — zero React state per frame.
import { useEffect, useRef, type MutableRefObject } from 'react'
import { useMap } from '../mapcn/map'
import { prefersReducedMotion } from '../../lib/motion'
import type { StoryStop } from '../../lib/routeStory'
import {
  ROUTE_STORY_DOT_CORE_LAYER,
  ROUTE_STORY_DOT_GLOW_LAYER,
  ROUTE_STORY_DOT_SOURCE,
  buildDayDrawPlan,
  copyLngLatList,
  dayDrawSignature,
  dayVisitKey,
  resolveDayDrawStart,
  sampleDayDraw,
  setDayCorridorHidden,
  shouldAnimateDayDraw,
  type DayDrawPlan,
} from '../../lib/routeDrawMotion'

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
      if (prevPhase !== 'idle' && prevDay != null) {
        const cur = propsRef.current
        const coordsToRestore = cur.dayFilter === prevDay && cur.coords.length >= 2 ? copyLngLatList(cur.coords) : prevCoords
        const stopsToRestore = cur.dayFilter === prevDay
          ? Array.from(new Set([...prevStops, ...cur.stops.map(s => s.id)]))
          : prevStops
        restoreDay(prevDay, coordsToRestore, stopsToRestore)
      } else {
        setSourceData(mapInstance, ROUTE_STORY_DOT_SOURCE, EMPTY_POINTS)
        delete container.dataset.routeDrawing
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
      if (stateRef.current.phase !== 'idle') finish()
      removeDotLayers(mapInstance)
      resumeHoldRef.current = null
      propsRef.current.controllerRef.current = null
    }
  }, [map, isLoaded])

  // Stop cleanly if day, trip data, dashed grade, theme, edit pause or camera ownership changes mid-draw.
  // While waiting for the camera glide or holding for a pending road, let the measured road replace
  // the stand-in cleanly: keep hidden during the glide, or start drawing at once once the hold resolves.
  useEffect(() => {
    const st = stateRef.current
    if (st.phase === 'idle') return
    if (props.paused || props.cameraOwnedElsewhere || !props.enabled || props.dayFilter !== st.dayIndex) {
      propsRef.current.controllerRef.current?.finish()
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

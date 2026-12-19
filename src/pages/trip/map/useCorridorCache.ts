// #420 slice 11: the corridor cache owns the plan freshness and the scans.
//
// The inputs hash, its publish, the fraction fallback and the main corridor
// scan move together. They share one hash value. They share one loading
// latch. Splitting them would hide the latch contract (#544).
//
// MapTab reads the rows and metadata while rendering. Event handlers can
// report a provider limit from the search box or from a day slot.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Trip } from '../../../data/types'
import { appRoadMeasurementEnabled } from '../../../lib/appRoadPolicy'
import { MODE_SPEED } from '../../../lib/engine'
import {
  planJourneyHalts, searchNearbyPoisMulti, routeHash,
  effectiveDrivingDays, drivingPlanFingerprint,
  type DrivingPlan, type NearbyOpts, type PlaceHit, type SegmentHit,
} from '../../../lib/geocode'
import { anchorHash, corridorAnchors, corridorPickCount, hasCoords, polylineKm, ROUTE_STRETCH_KM, type HaltPurpose, type DiscoveryCoverage } from '../../../lib/providers/hits'
import { dayDiscoveryRows } from '../../../lib/ridePlan'
import { QuotaExhaustedError, googleEnabled } from '../../../lib/providers/google'
import { currentMapResult, MAP_SCAN_FIRST_PASS, MapScanBudget } from '../../../lib/providers/mapScanBudget'
import type { PlaceFamily } from '../../../lib/providers/families'
import { planInputsHash, isMapCacheFresh, useSuggestionCache } from '../../../hooks/useSuggestionCache'
import { loadHaltPinsForTrip } from '../../../lib/uiPrefs'
import { buildDnaVectorAcrossTrips, loadDnaLog, crewSeedEvents, type CrewSeed } from '../../../lib/tripDna'
import type { MapRoadView } from '../../../lib/tripRoad'
import { retainCorridorRowsOnFailure } from './corridorSnapshot'

/**
 * Map V2 ticket 09 AC5: the trip/route-scoped scan asks three place families
 * — one query per family per scan. Water and views stay out until their
 * timing facts are confirmed. Day scans use the same family limit.
 */
const MIN_USEFUL_PICKS = 3
const CORRIDOR_FAMILIES: readonly PlaceFamily[] = ['nature', 'faith', 'culture']

export interface DayDiscoveryInput {
  dayIndex: number
  /** Only the selected day's road. Null means no measured day road. */
  routeGeometry: MapRoadView['geometry']
  stayBase: { lat: number; lng: number } | null
  purposes: HaltPurpose[]
  categoryBias?: Record<string, number>
  scopeMinutes?: 15 | 30 | 45 | 60
}

/** Builds search and ranking inputs from the same saved day. Titles do not affect discovery. */
export function dayDiscoveryContext(input: Omit<DayDiscoveryInput, 'dayIndex'> & {
  day: { id: string; index: number; title?: string; stops: { lat: number; lng: number; name?: string; category?: string }[] } | undefined
}) {
  const valid = (p: { lat: number; lng: number }) => hasCoords({ latitude: p.lat, longitude: p.lng, id: '', name: '', kind: 'poi' })
  const stops = (input.day?.stops ?? []).filter(valid).map(({ lat, lng, name, category }) => ({ lat, lng, name, category }))
  const road = input.day ? input.routeGeometry?.filter(([lng, lat]) => valid({ lat, lng })) ?? null : null
  const routeGeometry = road && road.length >= 2 ? road : null
  const stayBase = input.day && input.stayBase && valid(input.stayBase) ? input.stayBase : null
  const anchors = [...stops.map(({ lat, lng }) => ({ lat, lng })), ...(stayBase && !stops.some(stop => Math.abs(stop.lat - stayBase.lat) < 0.0001 && Math.abs(stop.lng - stayBase.lng) < 0.0001) ? [stayBase] : [])]
  if (anchors.length === 0 && routeGeometry) anchors.push(...routeGeometry.map(([lng, lat]) => ({ lat, lng })))
  const scopeMinutes = input.scopeMinutes ?? 30
  const purposes = [...new Set(input.purposes)].sort()
  return {
    kind: anchors.length > 0 ? 'ready' as const : 'needs-anchor' as const,
    anchors, routeGeometry, purposes, scopeMinutes,
    plannedStops: stops,
    key: JSON.stringify(['day-discovery-v2', input.day?.id ?? null, input.day?.index ?? null, stops, routeGeometry, stayBase, purposes, scopeMinutes, input.categoryBias ?? null]),
  }
}

/**
 * The day's lodging as a search base: the last hotel stop with coordinates on
 * that day, else on the day before. Null when the trip holds none. No base
 * is invented from the start location.
 */
export function dayStayBase(trip: Pick<Trip, 'days'>, dayIndex: number): { lat: number; lng: number } | null {
  const days = [...trip.days].sort((a, b) => b.index - a.index).filter(day => day.index <= dayIndex)
  for (const day of days.slice(0, 2)) {
    const hotel = [...day.stops].reverse().find(stop => stop.category === 'hotel' && stop.status !== 'rejected'
      && hasCoords({ latitude: stop.lat, longitude: stop.lng, id: '', name: '', kind: 'poi' }))
    if (hotel) return { lat: hotel.lat, lng: hotel.lng }
  }
  return null
}

export type CorridorCacheArgs = {
  discoveryDay?: DayDiscoveryInput
  trip: Trip
  anchors: { lat: number; lng: number }[]
  routeGeometry: MapRoadView['geometry']
  scopeKm: number
  dayRainPct: (number | null)[] | null
  dayWeatherCode: (number | null)[] | null
  crewSeeds: CrewSeed[]
  dnaTick: number
  onInputsHash?: (inputsHash: string, scopeKm: number) => void
  /** Writes the live plan rows owned by the caller. */
  setPois: React.Dispatch<React.SetStateAction<SegmentHit[]>>
  nearbyOpts: NearbyOpts
  planKm: number
  wholeTripMin: number
  drivingPlan: DrivingPlan
  refreshTick: number
  moreTick?: number
  roadPending?: boolean
  suggestionCache: ReturnType<typeof useSuggestionCache>
}

export function useCorridorCache({
  trip, anchors: tripAnchors, routeGeometry: tripRouteGeometry, scopeKm, dayRainPct, dayWeatherCode, crewSeeds,
  dnaTick, onInputsHash, setPois, nearbyOpts: rawNearbyOpts, planKm, wholeTripMin,
  drivingPlan, refreshTick, moreTick = 0, suggestionCache, discoveryDay, roadPending = false,
}: CorridorCacheArgs) {
  const dayContext = discoveryDay ? dayDiscoveryContext({
    ...discoveryDay, day: trip.days.find(day => day.index === discoveryDay.dayIndex),
  }) : null
  const dayKey = dayContext?.key ?? null
  const anchorsKey = dayKey ?? anchorHash(tripAnchors)
  const anchors = useMemo(() => dayContext?.anchors ?? tripAnchors, [anchorsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const optionsKey = JSON.stringify(dayContext ? { ...rawNearbyOpts, routeCoords: null, dayRainPct: null, dayWeatherCode: null } : rawNearbyOpts)
  const nearbyOpts = useMemo(() => rawNearbyOpts, [optionsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const routeGeometry = dayContext?.routeGeometry ?? (dayContext ? null : tripRouteGeometry)
  const scanOpts = {
    ...nearbyOpts,
    ...(dayContext ? { routeCoords: routeGeometry, homeCenter: null, plannedStops: dayContext.plannedStops, purposes: dayContext.purposes, categoryBias: discoveryDay?.categoryBias } : {}),
  }
  const [loadingPois, setLoadingPois] = useState(false)
  /** Which branch produced the current corridor rows: cache, scan, retained or none. */
  const [corridorSource, setCorridorSource] = useState<'cache' | 'scan' | 'none' | 'retained'>('none')
  /** The query the CURRENT rows came from. Never relabelled by a newer query. */
  const [poisMeta, setPoisMeta] = useState<{ hash: string; scopeKm: number; fetchedAt: number | null; coverage: DiscoveryCoverage | null; rows: SegmentHit[]; dayIndex: number | null } | null>(null)
  const poisMetaRef = useRef<typeof poisMeta>(null)
  const lastRefreshRef = useRef(refreshTick)
  const lastMoreRef = useRef(moreTick)
  const [moreAvailableFor, setMoreAvailableFor] = useState<string | null>(null)

  // #331: one hash is shared by the main plan and the light fraction fallback.
  // Missing fields stay optional for older callers/tests; the Map tab passes all
  // current engine inputs explicitly.
  const providerMode = googleEnabled() ? 'google' : 'free'
  const mapInputsHash = useMemo(() => planInputsHash({
    anchorsHash: anchorHash(anchors),
    routeHash: routeHash(routeGeometry),
    travelStyle: trip.travelStyle,
    transportMode: trip.transportMode,
    drivesPart: trip.drivesPart,
    scopeKm,
    // #335: planInputsHash keys the suggestion cache on the same cadence crew
    // the nearby fetch above reads — `travellers`, never the member list.
    travellers: trip.travellers,
    driverCount: trip.driverCount,
    hasVulnerable: trip.hasVulnerable,
    driveAfterDinnerMin: trip.driveAfterDinnerMin,
    dayStartTimes: trip.days.map(d => d.startTime ?? '08:30'),
    dayRainPct: dayContext ? null : dayRainPct,
    dayWeatherCode: dayContext ? null : dayWeatherCode,
    haltPins: loadHaltPinsForTrip(trip.id),
    dnaVector: buildDnaVectorAcrossTrips(loadDnaLog(), crewSeedEvents(trip.id, crewSeeds)),
    speedKmph: MODE_SPEED[trip.transportMode] ?? 40,
    budgetPerPersonInr: trip.budgetPerPersonInr,
    fuelEconomyKmL: trip.fuelEconomyKmL,
    fuelPricePerL: trip.fuelPricePerL,
    roundTrip: trip.roundTrip,
    vehicleProfile: trip.vehicleProfile,
    planFingerprint: dayContext ? dayKey ?? undefined : `${drivingPlanFingerprint(drivingPlan)}|${planKm}|${wholeTripMin}`,
    // Ticket 09 AC5: the family set is part of the scan the cache answers,
    // so a changed set must never serve the previous set's rows.
    families: CORRIDOR_FAMILIES,
    // #842 F18: the scan reads these ranking inputs — hash them, or a
    // category-only edit re-runs the scan but the fresh-cache check still
    // serves the old ranked pool.
    purposes: scanOpts.purposes,
    categoryBias: scanOpts.categoryBias,
    plannedStops: scanOpts.plannedStops,
    providerMode,
    discoveryContext: JSON.stringify([trip.id, trip.startDate, dayKey]),
    // dnaTick re-reads the DNA log after each accept or decline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [anchors, routeGeometry, trip, scopeKm, dayRainPct, dayWeatherCode, crewSeeds, dnaTick, drivingPlan, nearbyOpts, dayKey, providerMode])

  // #404: the Overview's slot matrix gates on the SAME freshness this tab's cache
  // was written with — `isMapCacheFresh(cache.map, scopeKm, mapInputsHash)` — and
  // it cannot recompute the hash: `routeHash(routeGeometry)` needs the measured
  // road, and the rain/code arrays are this tab's state. A partial hash computed
  // workspace-side would never equal this one, so its comparison would report
  // "stale" forever — worse than today's silence. Publishing the pair is the fix.
  // The ref makes the call idempotent per VALUE: a parent re-rendering with a
  // fresh callback identity must not be re-notified, or the two tabs ping-pong
  // state at each other.
  const publishedInputsRef = useRef('')
  useEffect(() => {
    if (!onInputsHash) return
    const key = `${mapInputsHash}|${scopeKm}`
    if (publishedInputsRef.current === key) return
    publishedInputsRef.current = key
    onInputsHash(mapInputsHash, scopeKm)
  }, [mapInputsHash, scopeKm, onInputsHash])

  // Fraction fallback pool (P1-C): below the fatigue floor the planner is
  // honestly silent, but the strip must never read as "nothing around" —
  // one light corridor fetch feeds the ¼/½/¾ rows.
  const [fractionPois, setFractionPois] = useState<PlaceHit[] | null>(null)
  const scans = suggestionCache.mapScanContinuation
  const [dailyResetAt, setDailyResetAt] = useState<number | null>(() => suggestionCache.mapScanContinuation.getDailyResetAt())
  const [corridorQuotaOut, setCorridorQuotaOut] = useState(() => scans.searchPaused())
  /** Main-scan quota only. The fraction fallback has its own note. */
  const [scanQuotaOut, setScanQuotaOut] = useState(() => scans.searchPaused())
  // #704: a failed search is not an empty one. The Map tab shows a note for it.
  const [scanFailed, setScanFailed] = useState(false)
  const [fractionFailed, setFractionFailed] = useState(false)
  const [budgetReset, setBudgetReset] = useState(0)
  // A provider limit applies to the next map request, regardless of whether
  // the response came from the day scan, place search or a slot search.
  function pauseSearch(error: QuotaExhaustedError) {
    scans.pauseSearch(error.dailyResetAt)
    setDailyResetAt(error.dailyResetAt)
    setCorridorQuotaOut(true)
    setScanQuotaOut(true)
  }
  useEffect(() => {
    if (dailyResetAt == null) return
    const timer = setTimeout(() => {
      scans.setDailyResetAt(null)
      setDailyResetAt(null)
      setCorridorQuotaOut(false)
      setScanQuotaOut(false)
      setBudgetReset(value => value + 1)
    }, Math.max(0, dailyResetAt - Date.now()))
    return () => { clearTimeout(timer) }
  }, [dailyResetAt, scans])
  // Ranking (for example a late weather forecast) can rerun on the same
  // provider inputs. Reuse that scan's requests and budget, not a second batch.
  const budgetKey = JSON.stringify([
    trip.id, providerMode, anchorsKey, routeHash(routeGeometry), scopeKm,
    nearbyOpts.purposes, nearbyOpts.includeFuel, scanOpts.purposes, CORRIDOR_FAMILIES,
  ])
  const storedMap = suggestionCache.cache.map
  const budgetRef = useRef<MapScanBudget | null>(null)
  const budgetOwnerRef = useRef<object>({})
  useEffect(() => {
    const owner = budgetOwnerRef.current
    if (refreshTick !== lastRefreshRef.current) scans.discard(budgetKey)
    const cachedHash = scans.cached(budgetKey, mapInputsHash)?.inputsHash ?? currentMapResult(storedMap)?.inputsHash ?? null
    budgetRef.current = scans.get(budgetKey, owner, cachedHash, () =>
      new MapScanBudget(error => error instanceof QuotaExhaustedError, undefined, MAP_SCAN_FIRST_PASS))
    return () => { scans.release(budgetKey, owner) }
  }, [budgetKey, budgetReset, refreshTick, mapInputsHash, storedMap, scans])

  useEffect(() => {
    if (anchors.length === 0) {
      // No route means no current corridor. Clear the rows and their query after
      // the render commits so an old snapshot cannot survive as if it belonged
      // to this trip state.
      let cancelled = false
      queueMicrotask(() => {
        if (cancelled) return
        setScanFailed(false)
        setScanQuotaOut(false)
        setCorridorQuotaOut(false)
        setCorridorSource('none')
        setFractionPois(null)
        setFractionFailed(false)
        setPois([])
        poisMetaRef.current = null
        setPoisMeta(null)
        setLoadingPois(false)
      })
      return () => { cancelled = true }
    }
    const remembered = scans.cached(budgetKey, mapInputsHash)
    const cached = remembered ?? currentMapResult(storedMap)
    // #331: the shared hash covers route shape, weather/time cadence, pinned
    // halts, DNA preferences, speed, crew/fuel/budget and scope. Cache hits
    // therefore survive tab switches but never serve a stale engine plan.
    const inputsHash = mapInputsHash
    const rowsAreStale = poisMetaRef.current?.hash !== inputsHash
    // Never show a different route or day while a pause or pending road can
    // keep its next scan from starting.
    const requestedMore = moreTick !== lastMoreRef.current
    lastMoreRef.current = moreTick
    // Persisted results win across tab switches and unrelated saves.
    if (cached && isMapCacheFresh(cached, scopeKm, inputsHash) && refreshTick === lastRefreshRef.current && !requestedMore) {
      // A fresh cache answers at once: publish it instead of starting a paid
      // scan. Deferred one microtask so the effect commits no state inline.
      let cancelled = false
      queueMicrotask(() => {
        if (cancelled) return
        if (rowsAreStale) {
          setPois([])
          setFractionPois(null)
          poisMetaRef.current = null
          setPoisMeta(null)
        }
        // Keep Overview and Timeline on the last selected result. A return
        // to a day keeps its original expiry and avoids a new request.
        if (remembered && storedMap?.inputsHash !== inputsHash) {
          suggestionCache.setMapCache(cached.segments, inputsHash, scopeKm, cached.plan, {
            storedAt: cached.ts, fetchedAt: cached.fetchedAt ?? null, coverage: cached.coverage ?? null,
          })
        }
        if (dayContext && !remembered) scans.complete(budgetKey, budgetOwnerRef.current, inputsHash, cached)
        const quotaPaused = scans.searchPaused()
        setCorridorQuotaOut(quotaPaused); setScanQuotaOut(quotaPaused); setScanFailed(false)
        const fraction = suggestionCache.cache.fraction
        setFractionPois(cached.segments.length === 0 && fraction && isMapCacheFresh(fraction, scopeKm, inputsHash) ? fraction.hits : null)
        setFractionFailed(false)
        setCorridorSource('cache')
        setMoreAvailableFor(budgetRef.current?.canExpand() ? inputsHash : null)
        setPois(cached.segments)
        poisMetaRef.current = { hash: inputsHash, scopeKm, fetchedAt: cached.fetchedAt ?? null, coverage: cached.coverage ?? null, rows: cached.segments, dayIndex: discoveryDay?.dayIndex ?? null }
        setPoisMeta(poisMetaRef.current)
      })
      return () => { cancelled = true }
    }
    // Day discovery uses point search by design. Only the whole drive waits.
    if ((!dayKey && roadPending) || scans.searchPaused()) {
      let cancelled = false
      queueMicrotask(() => {
        if (cancelled) return
        const blocked = scans.searchPaused()
        setCorridorQuotaOut(blocked)
        setScanQuotaOut(blocked)
        setScanFailed(false)
        setFractionFailed(false)
        setMoreAvailableFor(null)
        if (!rowsAreStale) return
        setPois([])
        setFractionPois(null)
        poisMetaRef.current = null
        setPoisMeta(null)
        setCorridorSource('none')
      })
      return () => { cancelled = true }
    }
    let cancelled = false
    const controller = new AbortController()
    const mapBudget = budgetRef.current ?? suggestionCache.mapScanContinuation.get(budgetKey, budgetOwnerRef.current, null, () =>
      new MapScanBudget(error => error instanceof QuotaExhaustedError, undefined, MAP_SCAN_FIRST_PASS))
    if (requestedMore) mapBudget.expand()
    lastRefreshRef.current = refreshTick
    let coverage: DiscoveryCoverage | null = null
    const failurePolicy = { rejectOnFailure: true, mapBudget }
    queueMicrotask(() => {
      if (cancelled) return
      setLoadingPois(true)
      setMoreAvailableFor(null)
      setScanFailed(false)
      setScanQuotaOut(false)
      setFractionFailed(false)
      setCorridorSource('scan')
      if (poisMetaRef.current?.hash !== inputsHash) {
        setFractionPois(null)
        setPois([])
        poisMetaRef.current = null
        setPoisMeta(null)
      }
    })
    // Day Planner arming (P1-B/#121): the ROUTE arms the split — the clock
    // walk when it speaks ('ok' → its day count), the drive-day split when the
    // clock defers, tonight's hop otherwise. NEVER the planned day count: a
    // 700 km 1-day plan still needs its night halt; a 3-day 200 km trip none.
    const scan = () => dayContext
      ? searchNearbyPoisMulti(
          corridorAnchors(routeGeometry?.map(([lng, lat]) => ({ lat, lng })) ?? anchors, null, scopeKm * 1000),
          // A longer drive keeps more picks, spread stretch by stretch.
          scopeKm * 1000, corridorPickCount(polylineKm(routeGeometry)),
          { ...scanOpts, ...failurePolicy, spreadKm: ROUTE_STRETCH_KM, signal: controller.signal, families: CORRIDOR_FAMILIES, onCoverage: value => { coverage = value } },
        ).then(hits => dayDiscoveryRows(hits, anchors, dayContext.purposes, { routePolyline: routeGeometry?.map(([lng, lat]) => ({ lat, lng })) }))
      : planJourneyHalts(anchors, planKm, wholeTripMin, {
      ...nearbyOpts, plan: drivingPlan, signal: controller.signal,
      ...failurePolicy,
      families: CORRIDOR_FAMILIES,
      // Runtime hours (repair of #887): the corridor scores each halt against
      // its own trip day date. The trip's own start date, never today's date.
      tripStartDate: trip.startDate,
      onCoverage: value => { coverage = value },
    }, scopeKm * 1000)
    const runPass = async () => {
      const plan = await scan()
      // Short drives have no halt rows. Only a successful empty main scan
      // can start the supplemental search, and it spends the same budget.
      let fraction: PlaceHit[] | null = null
      let fallbackFailed = false
      if (!cancelled && !dayKey && plan.length === 0 && anchors.length >= 2) {
        try {
          fraction = await searchNearbyPoisMulti(anchors, scopeKm * 1000, 12, {
            ...nearbyOpts, ...failurePolicy, purposes: ['sight', 'meal'], signal: controller.signal,
          })
        } catch (error) {
          if (error instanceof QuotaExhaustedError || controller.signal.aborted) throw error
          fallbackFailed = true
        }
      }
      return { plan, fraction, fallbackFailed }
    }
    runPass()
      .then(async result => {
        const found = new Set([
          ...result.plan.flatMap(row => row.hit ? [row.hit.id] : []),
          ...(result.fraction ?? []).map(hit => hit.id),
        ]).size
        if (!cancelled && found < MIN_USEFUL_PICKS && mapBudget.expand()) {
          // Keep usable first-pass rows if Google refuses the extra requests.
          if (found > 0) {
            setPois(result.plan)
            setFractionPois(result.fraction)
            poisMetaRef.current = { hash: inputsHash, scopeKm, fetchedAt: Date.now(), coverage, rows: result.plan, dayIndex: discoveryDay?.dayIndex ?? null }
            setPoisMeta(poisMetaRef.current)
          }
          result = await runPass()
        }
        const { plan, fraction, fallbackFailed } = result
        if (!cancelled && !controller.signal.aborted) {
          setMoreAvailableFor(mapBudget.canExpand() ? inputsHash : null)
          const blocked = scans.searchPaused()
          setCorridorQuotaOut(blocked)
          setScanQuotaOut(blocked)
          setScanFailed(false)
          setPois(plan)
          setFractionPois(fraction)
          setFractionFailed(fallbackFailed)
          const fetchedAt = dayContext || coverage ? Date.now() : null
          poisMetaRef.current = { hash: inputsHash, scopeKm, fetchedAt, coverage, rows: plan, dayIndex: discoveryDay?.dayIndex ?? null }
          setPoisMeta(poisMetaRef.current)
          // Reuse a complete scan, including when road estimates are deliberate.
          // A failed measurement still makes the whole-drive scan provisional.
          const degradedScan = appRoadMeasurementEnabled() && !dayKey && routeGeometry == null && anchors.length >= 2
          if (!fallbackFailed && !degradedScan) {
            if (fraction !== null) suggestionCache.setFractionCache(fraction, inputsHash, scopeKm)
            const setMapCache = (rows: SegmentHit[], hash: string, scope: number, days?: ReturnType<typeof effectiveDrivingDays>) => {
              suggestionCache.setMapCache(rows, hash, scope, days, { fetchedAt, coverage })
            }
            if (dayContext) setMapCache(plan, inputsHash, scopeKm)
            else setMapCache(plan, inputsHash, scopeKm, effectiveDrivingDays(drivingPlan, plan))
            scans.complete(budgetKey, budgetOwnerRef.current, inputsHash, dayContext ? {
              segments: plan, inputsHash, scopeKm, ts: fetchedAt ?? Date.now(), fetchedAt, coverage: coverage ?? undefined,
            } : undefined)
          }
        }
      })
      .catch((err: unknown) => {
        if (cancelled || controller.signal.aborted) return
        // Approved decision #3: retain valid rows for the SAME query. A changed
        // route/scope is never relabelled as current.
        const retain = retainCorridorRowsOnFailure({
          hasRows: (poisMetaRef.current?.rows.length ?? 0) > 0,
          meta: poisMetaRef.current,
          inputsHash,
          scopeKm,
        })
        if (retain) setCorridorSource('retained')
        else {
          setPois([])
          poisMetaRef.current = null
          setPoisMeta(null)
          setCorridorSource('scan')
        }
        if (err instanceof QuotaExhaustedError) {
          pauseSearch(err)
        }
        // #704: a failed scan is not an empty one, so the Map tab shows a note for it.
        else { setScanQuotaOut(false); setScanFailed(true) }
      })
      .finally(() => { if (!cancelled) setLoadingPois(false) })
    return () => {
      cancelled = true
      controller.abort()
      // #544: the cancelled run was the flag's owner, so the cleanup releases
      // it. The re-run re-raises it only when it truly starts a new scan; a
      // fresh-cache early return must not inherit a phantom in-flight flag —
      // that latch read as a permanent "searching…" and disabled Refresh and
      // the detour-scope slider until a full reload.
      setLoadingPois(false)
    }
    // The cache identity and raw geometry stay out; nearbyOpts covers geometry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchors, nearbyOpts, mapInputsHash, refreshTick, moreTick, roadPending, budgetKey, budgetReset, scans])

  return {
    mapInputsHash,
    pauseSearch,
    canSearchMore: moreAvailableFor === mapInputsHash && !corridorQuotaOut,
    fractionPois,
    corridorQuotaOut,
    dailyResetAt,
    loadingPois,
    // The page note keeps the old "any search failed" meaning; the snapshot
    // status uses `scanFailed` only (P7).
    poisFailed: scanFailed || fractionFailed,
    scanFailed,
    scanQuotaOut,
    corridorSource,
    poisInputsHash: poisMeta?.hash ?? null,
    poisScopeKm: poisMeta?.scopeKm ?? null,
    fetchedAt: poisMeta?.hash === mapInputsHash ? poisMeta.fetchedAt : null,
    coverage: poisMeta?.hash === mapInputsHash ? poisMeta.coverage : null,
    // The day the CURRENT rows were scanned for. A day change keeps the old
    // rows labelled with their own day until the new scan replaces them.
    discoveryDayIndex: poisMeta ? poisMeta.dayIndex : discoveryDay?.dayIndex ?? null,
    discoveryRows: poisMeta?.hash === mapInputsHash ? poisMeta.rows : [],
    discoveryStatus: anchors.length === 0 ? 'needs-anchor' as const
      : loadingPois ? 'loading' as const
      : corridorSource === 'retained' ? 'retained' as const
      : scanQuotaOut ? 'quota' as const
      : scanFailed ? 'failed' as const
      : poisMeta?.hash !== mapInputsHash ? 'unscanned' as const
      : poisMeta.rows.length === 0 ? 'empty' as const : 'ready' as const,
  }
}

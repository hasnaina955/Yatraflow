// ============ Trip workspace — Timeline TravelPanel (extracted from TimelineTab.tsx,
// restructure Phase 3) — the unified travel card: mode/distance/fuel stats,
// departure→ETA, the halt planner (HaltPlanDraft/HaltPlanRow) and corridor search.
// ============ Trip workspace — Timeline tab ============
// Mechanical extraction from src/pages/TripWorkspace.tsx (M3.4) — no behavior changes.
// Includes DaySection, DayWeatherChip, TravelPanel, HaltPlanRow,
// MoveStopModal and ClampedText — the whole timeline hot path.
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {

  BedDouble, Coffee, Eye, ExternalLink, Fuel,
  Plus, RotateCcw, Route as RouteIcon, Search,
  TriangleAlert, Utensils, X,
} from 'lucide-react'
import type { Trip, ItineraryStop } from '../../../data/types'
import {
  getAssumptions, minutesToHM, hmToMinutes, formatInr,
  addMinutesToClock, FUEL_PRICE_INR_PER_L, dayRoadPolyline, isAirMode,
} from '../../../lib/engine'
import { motionTiming, prefersReducedMotion, scrollBehavior } from '../../../lib/motion'
import { MODE_SPEED } from '../../../lib/engine'
import type { Journey, LegEstimate } from '../../../lib/engine'
import { openExternal } from '../../../lib/native'
import { googleMapsDirectionsUrl } from '../../../lib/externalMaps'
import { useTimeFormat, formatHM } from '../../../lib/timefmt'
import { toast } from '../../../components/ui'
import { useSuggestionCache } from '../../../hooks/useSuggestionCache'
import { searchNearbyPoisMulti, searchCitiesAlong, corridorAnchors, reasonForHit, filterPlannedNearby, asymmetricDetourMinutes, googleEnabled, googleCitiesAlong, anchorHash, routeHash } from '../../../lib/geocode'
import { intendedVisitMinutes, visitDatesForPlan } from '../../../lib/hoursContext'
import { googleMapsProxyEnabled } from '../../../lib/providers/googleMapsTransport'
import type { PlaceHit, SegmentHit } from '../../../lib/geocode'
import { hasCoords, kmFromStartForHit, type HaltPurpose } from '../../../lib/providers/hits'
import { haltDraftError, suggestedHaltKm, segmentsFromPlan, assignSegmentHits, annotateSegmentHits, type HaltPlanItem } from '../../../lib/ridePlan'
import { daySlackMin, slackPrompt, pickSlackHit } from '../../../lib/slackPrompts'
import { pointAtKm } from '../../../lib/geo'
import { loadHaltPinsForTrip } from '../../../lib/uiPrefs'
import { planInputsHash, isHaltCacheFresh } from '../../../hooks/useSuggestionCache'
import type { LucideIcon } from 'lucide-react'
import { InlineIcon } from '../../../components/icons'
import { FlightsPanel } from './FlightsPanel'
import { Mascot } from '../../../components/mascot/Mascot'
import { cap } from '../shared'
import type { TimeFormat } from '../../../lib/timefmt'
import type { JourneyRow } from '../../../lib/journeyProjection'
import type { JourneyDay, JourneyStatus } from '../journey/journeyDays'
import { journeyRowMeta, travelJourneyRows } from './travelJourneyRows'
import { timelineAddUnavailableCopy, type TimelineAddAvailability } from './timelineAddAvailability'
function modeLabelMode(m: string): string {
  const map: Record<string, string> = {
    car: 'Car', motorcycle: 'Motorcycle', 'rented-motorcycle': 'Rented motorcycle', taxi: 'Taxi', bus: 'Bus',
    train: 'Train', flight: 'Flight', mixed: 'Mixed',
  }
  return map[m] ?? cap(m)
}

/**
 * The one travel panel — every day, any distance, any mode. Shows the day's
 * journey (mode, distance, drive time, fuel), the departure → arrival clocks,
 * planned halts, and lets you add halts manually or from real spots along the
 * route corridor. Replaces the old split where long rides got a completely
 * different "LongRidePanel" with its own ride-style options.
 */
export function TravelPanel({ trip, day, editable, journey, onSetDayStart, onAddPlannedHalts, suggestionCache, legCorrections, journeyDay, journeyStatus, onAddProjectedRow, projectedAddBusy, previewOpen, projectedAddError, onRetryProjectedRow, projectedRetryAvailable, projectedTerminal, projectedUnresolved, projectedRetryBlockedReason, projectedAvailability }: {
  trip: Trip
  day: Trip['days'][number]
  editable: boolean
  journey: Journey
  legCorrections?: Record<string, LegEstimate>
  onSetDayStart: (dayIndex: number, time: string) => void
  onAddPlannedHalts: (dayIndex: number, halts: { km: number; stop: Omit<ItineraryStop, 'id' | 'orderInDay'> }[]) => void
  suggestionCache: ReturnType<typeof useSuggestionCache>
  /** S4: the shared day model. Optional so existing render sites stay valid. */
  journeyDay?: JourneyDay
  journeyStatus?: JourneyStatus
  /** S4 repair: the real #841 writer hop. Absent = Add stays unavailable. */
  onAddProjectedRow?: (row: JourneyRow, dayIndex: number) => void
  projectedAddBusy?: boolean
  previewOpen?: boolean
  projectedAddError?: string | null
  onRetryProjectedRow?: () => void
  projectedRetryAvailable?: boolean
  projectedTerminal?: string | null
  projectedUnresolved?: boolean
  projectedRetryBlockedReason?: string | null
  /** S4: typed covered-Add reason from the measured road grade. Optional so a
   *  direct render without the hop keeps its own disabled reason. */
  projectedAvailability?: TimelineAddAvailability
}) {
  const A = getAssumptions(trip)
  const hasAirLeg = journey.points.some(p => p.legIn?.kind === 'air')
  const timeFormat = useTimeFormat()
  const retryReasonId = useId()
  const { cache: sugCache, setHaltCache } = suggestionCache
  // S4: the covered rows come from the shared producer. The panel does not
  // derive slots, drive rows or a second projection.
  const journeyRows = journeyDay ? travelJourneyRows(journeyDay) : []
  const journeyStatusNow: JourneyStatus = journeyStatus ?? { kind: 'unscanned' }

  // The day's ride as one continuous ROAD polyline (assembled from the routing
  // provider's per-leg geometry). Planned halts are placed along it, so a halt
  // "after N km" lands N road-km in — on the road the map draws. Null while
  // the routing layer hasn't resolved (offline estimate) — placement then
  // falls back to the straight-line stop chain.
  const roadPolyline = useMemo(
    () => dayRoadPolyline(journey.points, legCorrections),
    [journey, legCorrections],
  )
  // Hand the day's ride to the traveller's own Google Maps for turn-by-turn
  // directions — the panel describes the ride, the app doesn't navigate it.
  // journey.points carries the synthesized legs (outbound continuation, ride
  // home), so anchor-only days get a full origin → destination URL too.
  const directionsUrl = useMemo(
    () => isAirMode(trip.transportMode) ? null : googleMapsDirectionsUrl(journey.points.map(p => ({ lat: p.lat, lng: p.lng }))),
    [journey, trip.transportMode],
  )

  // ---- Halt planner ----
  // The plan is user-authored: WHERE along the ride (km) and HOW LONG (minutes),
  // per halt, plus what kind of stop it is. `hit` is the best real place found
  // near that km (empty until 🔎 is pressed); `pin` picks the real spot over a
  // generic break stop pinned at the route km.
  const [plan, setPlan] = useState<HaltPlanDraft[]>([])
  // #414: a cached plan survives only the inputs it was authored against. The
  // stamp is the SAME planInputsHash the Map freshness gate uses, over the
  // inputs the ride itself reads — the trip's party/fuel/budget/vehicle/dates
  // plus the day's own start and the accepted halt pins. (The Map's hash adds
  // map-only inputs — scope, weather, DNA vector — which move its suggestion
  // copy, not where a km point sits; those stay on the map side. One hash
  // FUNCTION, never a second one.)
  const haltInputsHash = useMemo(() => planInputsHash({
    anchorsHash: anchorHash(journey.points),
    routeHash: routeHash(roadPolyline ? roadPolyline.map(p => [p.lng, p.lat] as [number, number]) : null),
    travelStyle: trip.travelStyle,
    transportMode: trip.transportMode,
    drivesPart: trip.drivesPart,
    scopeKm: 0,
    travellers: trip.travellers,
    driverCount: trip.driverCount,
    hasVulnerable: trip.hasVulnerable,
    driveAfterDinnerMin: trip.driveAfterDinnerMin,
    dayStartTimes: [day.startTime ?? '08:30'],
    haltPins: loadHaltPinsForTrip(trip.id),
    speedKmph: MODE_SPEED[trip.transportMode] ?? 40,
    budgetPerPersonInr: trip.budgetPerPersonInr,
    fuelEconomyKmL: trip.fuelEconomyKmL,
    fuelPricePerL: trip.fuelPricePerL,
    roundTrip: trip.roundTrip,
    vehicleProfile: trip.vehicleProfile,
  }), [journey.points, roadPolyline, trip, day.startTime])
  // Set when a persisted plan was DROPPED for staleness — the note says so out
  // loud instead of the halts silently disappearing (#414's "party changed").
  const [haltStale, setHaltStale] = useState(false)
  const plannerToggle = useRef<HTMLButtonElement>(null)
  const plannerForm = useRef<HTMLDivElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const previousHeight = useRef<number | null>(null)
  const [draftKm, setDraftKm] = useState<string | null>(null)
  const [draftMin, setDraftMin] = useState('20')
  const [draftPurpose, setDraftPurpose] = useState<HaltPurpose>('meal')
  const [resolving, setResolving] = useState(false)
  const [searched, setSearched] = useState(false)
  // The halt form is a disclosure, not a permanent block: on every expanded day
  // it stood ~180px tall before the first stop, most of it explanation. The
  // planner's rows stay visible whenever a plan exists; only the form folds.
  const [plannerOpen, setPlannerOpen] = useState(false)
  // Open only as much space as the controls need above the phone dock.
  // The form is still folded here. Its inner grid already has its full size.
  useLayoutEffect(() => {
    const button = plannerToggle.current
    const form = plannerForm.current
    if (!plannerOpen || !button || !form) return
    const dock = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0
    const bottom = window.innerHeight - Math.max(16, dock)
    const rect = button.getBoundingClientRect()
    const needed = rect.bottom + form.offsetHeight + 12 - bottom
    const ribbon = document.querySelector('.tl-root-review .tl-ribbon')
    const top = ribbon?.getBoundingClientRect().bottom ?? parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
    const space = rect.top - (top || 0) - 12
    if (needed > 0 && space > 0) window.scrollBy({ top: Math.min(needed, space), behavior: scrollBehavior() })
  }, [plannerOpen])
  // Exchange the form for its summary on the same beat. Start from the
  // current painted height, including a partially completed previous edit.
  useLayoutEffect(() => {
    const from = previousHeight.current
    previousHeight.current = null
    const el = results.current
    if (from == null || !el?.animate || prefersReducedMotion()) return
    const to = el.offsetHeight
    if (from === to) return
    const motion = motionTiming('--motion-slow')
    const easing = getComputedStyle(el).getPropertyValue('--ease-resize').trim() || motion.easing
    const animation = el.animate(
      [{ height: `${from}px`, overflow: 'clip' }, { height: `${to}px`, overflow: 'clip' }],
      { duration: motion.duration, easing },
    )
    return () => animation.cancel()
  }, [plan])
  const spotRequest = useRef(0)
  useLayoutEffect(() => {
    ++spotRequest.current
    setResolving(false)
    return () => { ++spotRequest.current }
  }, [trip.id, day.index, editable])
  // nearby pool for slack prompts — refreshed on every spot search, picked
  // live against current slack so any itinerary change re-computes the nudge
  const [slackPool, setSlackPool] = useState<{ hit: PlaceHit; detourMin: number | null }[]>([])

  // Hydrate the persisted plan + resolved spots so tab switches don't lose work.
  // Only rehydrates while the plan is empty, so in-flight edits are never
  // clobbered by this component's own cache write coming back around.
  // #346: keyed on trip id + day index + a tick that moves ONLY on cache
  // writes — not on `day` (a fresh clone on every store commit) nor on the
  // sugCache object (new identity per write) — so unrelated saves no longer
  // re-run this at all. The id regenerates from a POSITIONAL index over the
  // SAME sorted order commitPlan caches, so pre/post-reload ids cannot flip.
  const [haltCacheTick, setHaltCacheTick] = useState(0)
  const haltCacheRef = useRef(sugCache.halts)
  const dayIndexRef = useRef(day.index)
  const dayIdRef = useRef(trip.id)
  dayIndexRef.current = day.index
  dayIdRef.current = trip.id
  // Latest-value refs for resolveSpots' two passes: the re-anchor pass must
  // read the road, journey and plan AS THEY ARE NOW, not as the closure's
  // first pass captured them (#346's stale-chords fix).
  const roadPolylineRef = useRef(roadPolyline)
  roadPolylineRef.current = roadPolyline
  const journeyRef = useRef(journey)
  journeyRef.current = journey
  const planRef = useRef(plan)
  planRef.current = plan
  useEffect(() => {
    const cached = haltCacheRef.current[dayIndexRef.current]
    setPlan(prev => {
      if (prev.length > 0) return prev
      if (!cached) return []
      // #414: the stamp must match the ride as it stands NOW. A plan tuned
      // against a 3-day bus trip is not served against a 4-day private car —
      // the tuned list is dropped (a re-search finds fresh spots) and the
      // panel says why rather than presenting foreign km points as current.
      if (!isHaltCacheFresh(cached, haltInputsHash)) { setHaltStale(true); return [] }
      setHaltStale(false)
      // commitPlan sorts by km before caching, so cache order IS canonical;
      // re-derive the sort here (stable, same comparator) instead of trusting
      // the stored array's order, which older versions left unsorted.
      const stored = (cached.plan ?? []).map((p, i) => ({ p, i }))
        .sort((a, b) => a.p.km - b.p.km)
      return stored.map(({ p, i }, pos) => ({
        id: `pl-${dayIndexRef.current}-${pos}-${p.km}-${p.minutes}`,
        km: p.km, minutes: p.minutes, purpose: p.purpose,
        hit: cached.segments[i]?.hit ?? null,
        // The tick is the user's "use the real spot" choice — persisted with
        // the plan since #346. Read defensively: payloads cached before the
        // field existed hydrate unpinned, exactly as they always behaved.
        pin: p.pin === true,
      }))
    })
  }, [haltCacheTick, day.index, trip.id, haltInputsHash])
  // A completed search is what makes "searched" true — the hydrate effect no
  // longer sets it (#346: it fired on unrelated commits, so appending a halt
  // to a searched plan re-marked searched and the honest-empty hint could
  // never appear). resolveSpots sets it on success AND on a resolved failure
  // (the search ran; the empty-hint stays honest either way).

  // No real drive — no travelling card at all. Stay days (parked at the base
  // with no chain) and local days (visits around one place) render nothing
  // here: with no ride on the road there is no drive to clock and no halt to
  // add. The full panel appears the moment the day actually drives — e.g. the
  // user adds a stop in another town via the day's "+ Add stop" or drags one
  // in — which revives the departure clocks, halts and corridor suggestions.
  const hasDrive = journey.distanceKm >= 0.5 || journey.driveMinutes > 0
  if (!hasDrive) return null

  const startMin = hmToMinutes(journey.startTime)
  const isReturn = journey.direction === 'return'
  const fuelPrice = A.fuelPricePerL ?? FUEL_PRICE_INR_PER_L
  const fuelCost = journey.fuelLitres != null ? journey.fuelLitres * fuelPrice : journey.transportCostInr
  // The halt that ends the ride at a bed. The planner files an overnight halt as
  // `hotel` (see addHaltsToDay), so the category is the honest test here.
  const nightHalt = journey.halts.find(h => h.category === 'hotel') ?? null

  // Each planned halt adds its duration and the per-stop buffer to arrival.
  // Finite-guarded (#343): a stored halt with a missing/NaN minutes value used
  // to turn the arrival preview into `NaNh NaNm` — the same class of hole the
  // visitMinutes guard closed in the engine.
  const planMinutes = plan.reduce((a, p) => a + (Number.isFinite(p.minutes) ? p.minutes : 0), 0)
  const planBuffer = plan.length * A.bufferMinutesPerStop
  // The last visit ends after arrival. Add breaks to the same clock shown
  // in the travel panel, without counting the final visit a second time.
  const previewAt = (extra: number) => formatHM(
    addMinutesToClock(hmToMinutes(journey.arrivalTime), planMinutes + planBuffer + extra), timeFormat,
  )
  const kmText = draftKm ?? String(suggestedHaltKm(journey.distanceKm, plan))
  const draftError = haltDraftError(Number(kmText), Number(draftMin), journey.distanceKm)


  /** Persist the plan (and its best spots) so it survives tab switches.
   *  Cancels any in-flight spot search — but SAYS so (#346): the button
   *  re-enabling silently used to read as the search finishing. The search's
   *  OWN final write (its commitPlan inside resolveSpots) is exempt: it is
   *  the completion, not a supersede. */
  let searchCommitting = false
  function commitPlan(next: HaltPlanDraft[]) {
    if (resolving && !searchCommitting) {
      ++spotRequest.current
      setResolving(false)
      toast('Plan changed. The spot search was restarted. Press search again when ready.')
    }
    previousHeight.current = results.current?.offsetHeight ?? null
    setPlan(next)
    const sorted = [...next].sort((a, b) => a.km - b.km)
    const segments = segmentsFromPlan(sorted, journey.distanceKm || 0, journey.driveMinutes)
    const hits: SegmentHit[] = segments.map((seg, i) => ({ segment: seg, hit: sorted[i]?.hit ?? null, score: 0 }))
    setHaltCache(day.index, hits, sorted.map(s => ({ km: s.km, minutes: s.minutes, purpose: s.purpose, pin: s.pin })), haltInputsHash)
    setHaltCacheTick(t => t + 1)
    setHaltStale(false)
    searchCommitting = false
  }

  function addPlanHalt() {
    if (draftError) return
    const km = Number(kmText)
    const minutes = Number(draftMin)
    plannerToggle.current?.focus({ preventScroll: true })
    setPlannerOpen(false)
    setDraftKm(null)
    commitPlan([...plan, { id: `pl-${Date.now()}-${plan.length}`, km, minutes, purpose: draftPurpose, hit: null, pin: false }])
    setSearched(false)
  }

  function removePlanHalt(id: string) {
    plannerToggle.current?.focus({ preventScroll: true })
    commitPlan(plan.filter(p => p.id !== id))
  }

  function togglePin(id: string) {
    commitPlan(plan.map(p => (p.id === id ? { ...p, pin: !p.pin } : p)))
  }

  /**
   * Find a real spot near each planned km point (restaurant / fuel / hotel,
   * matched to the halt's purpose) along the day's corridor. Runs only on this
   * explicit action — never on derived-state churn.
   *
   * #346: geometry revalidation. Anchors and detours are captured from the
   * road polyline at call start; if the polyline re-forms mid-flight (OSRM
   * landing after the user pressed search, or an edit re-deriving the day),
   * one re-anchor pass runs against the FRESH shape instead of resolving on
   * stale chords. The final commitPlan runs with `resolving` still true but
   * is exempt from the supersede toast via the inFlight flag below — it IS
   * the search's own write, not a user edit cancelling it.
   */
  async function resolveSpots() {
    if (!editable || plan.length === 0) return
    const request = ++spotRequest.current
    const ownsRequest = () => request === spotRequest.current
    setResolving(true)
    let inFlight = true
    const geometrySig = (pts: { lat: number; lng: number }[] | null): string =>
      (pts ?? []).map(p => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|')
    const startSig = geometrySig(roadPolylineRef.current)
    const runPass = async (): Promise<void> => {
      const roadNow = roadPolylineRef.current
      const routePts = journeyRef.current.points.map(p => ({ lat: p.lat, lng: p.lng }))
      // Sample the search anchors along the ROAD polyline when routing has
      // resolved — chord anchors sit off the highway on curvy rides and bias
      // which POIs the scan finds. Home-zone exclusion still applies inside.
      const anchors = corridorAnchors(roadNow ?? routePts, trip.startLocationCoords, 35000, 8)
      const planNow = planRef.current
      const journeyNow = journeyRef.current
      const purposes = [...new Set(planNow.map(p => p.purpose))]
      const [hits, cities] = await Promise.all([
        searchNearbyPoisMulti(anchors, 35000, 16, {
          purposes,
          includeFuel: trip.transportMode === 'car' || trip.transportMode === 'motorcycle' || trip.transportMode === 'rented-motorcycle',
          homeCenter: trip.startLocationCoords ?? null,
          // Google mode: scan as one road-true Search-Along-Route request;
          // detours are measured geometrically against this polyline. Free
          // mode ignores it.
          routeCoords: roadNow ? roadNow.map(p => [p.lng, p.lat] as [number, number]) : null,
        }),
        (googleEnabled()
          ? googleCitiesAlong(anchors, 35000, 8).catch(err => {
              if (!googleMapsProxyEnabled()) throw err
              return searchCitiesAlong(anchors, 35000, 8)
            })
          : searchCitiesAlong(anchors, 35000, 8)
        ),
      ])
      if (!ownsRequest()) return
      const seen = new Set<string>()
      const candidates: PlaceHit[] = []
      for (const h of [...cities, ...hits]) {
        if (!h.name) continue
        const key = h.name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        candidates.push(h)
      }
      const sorted = [...planNow].sort((a, b) => a.km - b.km)
      const segments = segmentsFromPlan(sorted, journeyNow.distanceKm || 0, journeyNow.driveMinutes)
      const planned = trip.days.flatMap(d => d.stops)
        .filter(s => s.status !== 'rejected' && Number.isFinite(s.lat) && Number.isFinite(s.lng))
        .map(s => ({ lat: s.lat, lng: s.lng, name: s.title }))
      const unplanned = planned.length > 0 ? filterPlannedNearby(candidates, planned) : candidates
      // refresh the slack pool: cheapest-detour unplanned hits (cap 12) —
      // detours measured asymmetrically against the road polyline when
      // available (on-the-way hits cost ~0), matching the Map tab.
      const speed = MODE_SPEED[trip.transportMode] ?? 40
      setSlackPool(
        unplanned
          .map(h => ({ hit: h, detourMin: asymmetricDetourMinutes(h, anchors, roadNow, speed) }))
          .filter((o): o is { hit: PlaceHit; detourMin: number } => o.detourMin != null && Number.isFinite(o.detourMin) && o.detourMin >= 0)
          .sort((a, b) => a.detourMin - b.detourMin)
          .slice(0, 12),
      )
      const assigned = annotateSegmentHits(
        assignSegmentHits(unplanned, segments, anchors, {
          homeCenter: trip.startLocationCoords ?? null,
          routePolyline: roadNow ?? (routePts.length >= 2 ? routePts : null),
          speedKmph: MODE_SPEED[trip.transportMode] ?? 40,
          // Runtime hours (repair of #887): score each halt against its own trip
          // day date, so a weekday closure and a full-visit overrun are real facts.
          visitDates: visitDatesForPlan(segments, trip.startDate),
        }),
        candidates,
      )
      const hitById = new Map<string, PlaceHit | null>()
      sorted.forEach((item, i) => hitById.set(item.id, assigned[i]?.hit ?? null))
      setSearched(true)
      // The search's own write: exempt from the supersede toast.
      searchCommitting = true
      commitPlan(planNow.map(item => ({ ...item, hit: hitById.get(item.id) ?? null })))
    }
    try {
      await runPass()
      // The road re-formed under the search: one re-anchor pass on the fresh
      // shape. (A supersede — a user edit — bumps spotRequest and this skip
      // holds; only this request still owning the flight re-runs.)
      if (ownsRequest() && geometrySig(roadPolylineRef.current) !== startSig) {
        await runPass()
      }
    } catch {
      if (ownsRequest()) {
        toast('Could not find spots for your halts.', 'err')
        setSearched(true)
      }
    } finally {
      inFlight = false
      if (ownsRequest()) setResolving(false)
    }
  }

  /** Turn the planned halts into real day stops (pinned spot, else generic at the route km). */
  function addHaltsToDay() {
    if (plan.length === 0) return
    const genericTitle = (purpose: HaltPurpose) =>
      purpose === 'meal' ? 'Meal break' : purpose === 'fuel' ? 'Fuel stop' : purpose === 'overnight' ? 'Overnight stay' : 'Break: tea & stretch'
    const halts = plan.map(item => {
      const useSpot = item.pin && item.hit
      // Unpinned halts sit ON the road at the requested road-km: interpolate
      // along the routing provider's geometry when it has resolved, so the
      // point rides the actual highway rather than the stop-to-stop chord.
      const pt = useSpot
        ? { lat: item.hit!.latitude, lng: item.hit!.longitude }
        : (pointAtKm(roadPolyline ?? journey.points, item.km) ?? journey.points[0])
      const cat: ItineraryStop['category'] =
        item.purpose === 'meal' ? 'food' : item.purpose === 'fuel' ? 'transport-hub' : item.purpose === 'overnight' ? 'hotel' : 'rest'
      return {
        km: item.km,
        stop: {
          title: useSpot ? item.hit!.name : genericTitle(item.purpose),
          category: cat,
          locationName: useSpot ? (item.hit!.description || item.hit!.name) : 'Ride break en route',
          lat: pt.lat, lng: pt.lng,
          description: useSpot ? item.hit!.description ?? '' : '',
          notes: `Halt at ~${Math.round(item.km)} km (+${item.minutes} min)${useSpot ? ` · ${item.hit!.name}` : ''}`,
          visitMinutes: item.minutes, openTime: '', closeTime: '',
          entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
          priority: 'nice-to-have', sourceUrl: '', status: 'confirmed',
        } as Omit<ItineraryStop, 'id' | 'orderInDay'>,
      }
    })
    onAddPlannedHalts(day.index, halts)
  }

  const title = isReturn
    ? `Return drive · back to ${journey.endTitle}`
    : `${journey.startTitle} → ${journey.endTitle}`

  // Slack prompt: leftover day window plus the cheapest fitting nearby pick.
  // Recomputes live, so any itinerary change refreshes the nudge.
  const slackMin = daySlackMin({
    dayEndMin: hmToMinutes(A.dayEnd), startMin,
    driveMin: journey.driveMinutes, dwellMin: journey.dwellMinutes,
    planMin: planMinutes, bufferMin: planBuffer,
  })
  const slackCands = slackPool.map(o => ({ name: o.hit.name, detourMin: o.detourMin == null ? Number.POSITIVE_INFINITY : o.detourMin, category: o.hit.category, visitMin: intendedVisitMinutes(o.hit) }))
  const slackPickHit = (() => {
    const pick = pickSlackHit(slackMin, slackCands)
    if (!pick) return null
    return slackPool.find(o => o.hit.name === pick.name)?.hit ?? null
  })()
  const slackText = slackPrompt(slackMin, journey.startTitle, slackCands)

  return (
    <div className="travel-panel">
      <div className="travel-panel-head">
        <div className="travel-panel-toprow">
          <div className="travel-panel-title"><InlineIcon icon={RouteIcon} size={13} gap={4} />{title}</div>
          {directionsUrl && (
            <button
              className="btn btn-ghost btn-sm" aria-label="Directions"
              style={{ marginLeft: 'auto', flex: 'none' }}
              onClick={() => openExternal(directionsUrl)}
              title="Open this ride with turn-by-turn directions in Google Maps"
            >
              <InlineIcon icon={ExternalLink} size={16} gap={0} /><span>Directions</span>
            </button>
          )}
        </div>
        <div className="small muted">
          {modeLabelMode(trip.transportMode)} · {journey.distanceKm.toFixed(0)} km · {minutesToHM(journey.driveMinutes)} {hasAirLeg ? 'in transit' : 'drive'}
          {journey.dwellMinutes > 0 && ` · ${minutesToHM(journey.dwellMinutes)} ${hasAirLeg ? 'waiting and stops' : 'at stops'}`}
        </div>
      </div>

      <div className="travel-panel-eta">
        {editable ? (
          <label className="tps-dep">
            <span className="tps-label">Departure</span>
            <input type="time" className="input input--compact" value={journey.startTime} onChange={e => onSetDayStart(day.index, e.target.value)} />
            <span className="time-preview">= {formatHM(journey.startTime, timeFormat)}</span>
          </label>
        ) : (
          <span className="tps-label">Departure {formatHM(journey.startTime, timeFormat)}</span>
        )}
        <span className="tps-arrow">→</span>
        <div className="tps-eta">
          <div className="tps-label">{isReturn ? 'Home by' : 'Arrival'}</div>
          <b>{formatHM(journey.arrivalTime, timeFormat)}</b>
        </div>
        {journey.fuelLitres != null ? (
          <span className="travel-panel-fuel">
            ≈ {journey.fuelLitres.toFixed(1)} L × ₹{fuelPrice}/L = <b>{formatInr(Math.round(fuelCost))}</b>
            {' '}<span className="small muted">{A.fuelPriceIsUserSet ? '(your pump price)' : '(indicative national rate)'}</span>
          </span>
        ) : (
          <span className="travel-panel-fuel">
            <span className="small muted">Est. transport</span> <b>{formatInr(Math.round(fuelCost))}</b>
          </span>
        )}
        {(journey.startDayOffset ?? 0) < 0 && <div className="small muted">Your airport transfer starts on the previous day.</div>}
      </div>

      {/* The flight card — only a flight-mode trip renders one. Everything
          else on this panel is unchanged. */}
      <FlightsPanel trip={trip} day={day} editable={editable} />

      {!hasAirLeg && journey.driveMinutes >= 420 && journey.halts.length === 0 && (
        <div className="warn-item sev-medium" style={{ marginTop: 10 }}>
          <span className="warn-icon"><TriangleAlert size={13} aria-hidden /></span>
          <div>
            <div className="warn-title">~{minutesToHM(journey.driveMinutes)} behind the wheel with no halt</div>
            <div className="warn-fix">Riding more than ~6–7 h in one go is a fatigue risk. Add a halt or split the drive across two days.</div>
          </div>
        </div>
      )}

      {journey.halts.length > 0 && (
        <div className="travel-panel-halts">
          {journey.halts.map(h => (
            <span key={h.id} className="tp-halt-chip">{h.title} · {minutesToHM(h.visitMinutes || 0)}</span>
          ))}
        </div>
      )}

      {/* The night halt is its own line: a ride that ends at a town to sleep is
          the one halt the traveller must act on, so it earns the sleepy head
          beside it (plan §3). The chips above stay a quiet count. */}
      {nightHalt && (
        <p className="travel-panel-night">
          <Mascot pose="head-sleepy" size={26} inline />
          <span><b>Night halt</b> · {nightHalt.title}{nightHalt.visitMinutes > 0 ? ` · ${minutesToHM(nightHalt.visitMinutes)}` : ''}</span>
        </p>
      )}

      {editable && (
        <div className="halt-planner">
          <button type="button" ref={plannerToggle} className="halt-planner-toggle"
            aria-expanded={plannerOpen} aria-controls={`halt-planner-${day.index}`}
            onClick={() => setPlannerOpen(open => !open)}>
            <Plus size={16} aria-hidden />
            {plannerOpen ? 'Close planner' : plan.length > 0 ? 'Plan another halt' : 'Add a halt'}
          </button>
          {haltStale && (
            <div className="hint-text ts-warn-note">
              <InlineIcon icon={TriangleAlert} size={12} gap={3} />Trip details changed. Review the halt distances and search again.
            </div>
          )}
          <div id={`halt-planner-${day.index}`} className={`halt-planner-form${plannerOpen ? ' open' : ''}`}
            inert={!plannerOpen} aria-hidden={!plannerOpen}
            onKeyDown={event => {
              if (event.key !== 'Escape') return
              event.stopPropagation()
              plannerToggle.current?.focus({ preventScroll: true })
              setPlannerOpen(false)
            }}>
            <div className="halt-planner-fields">
              <div className="halt-planner-inputs" ref={plannerForm}>
                <div className="hp-types" role="group" aria-label="Halt type">
                  {(['meal', 'stretch', 'fuel', 'overnight'] as const).map(purpose => {
                    const { Icon, label } = HALT_PURPOSE_META[purpose]
                    return (
                      <button key={purpose} type="button" aria-pressed={draftPurpose === purpose}
                        onClick={() => setDraftPurpose(purpose)}>
                        <Icon size={16} aria-hidden />{label}
                      </button>
                    )
                  })}
                </div>
                <label className="hp-field">
                  After (km)
                  <input type="number" inputMode="numeric" min={1} max={Math.round(journey.distanceKm)} value={kmText}
                    className="input input--compact" onChange={e => setDraftKm(e.target.value)}
                    aria-label="Halt after how many km" />
                </label>
                <label className="hp-field">
                  Duration (min)
                  <input type="number" inputMode="numeric" min={5} max={480} value={draftMin}
                    className="input input--compact" onChange={e => setDraftMin(e.target.value)}
                    aria-label="Halt duration in minutes" />
                </label>
                <div className="hp-preview" role="status">
                  {draftError || <>Arrive ~<b>{previewAt(Number(draftMin) + A.bufferMinutesPerStop)}</b></>}
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={addPlanHalt} disabled={!!draftError}>
                  Plan halt
                </button>
              </div>
            </div>
          </div>
          <div className="halt-plan-results" ref={results}>
            {plan.length > 0 && (
              <>
                <div className="halt-plan-list">
                  {plan.map(item => (
                    <HaltPlanRow key={item.id} item={item}
                      onRemove={() => removePlanHalt(item.id)}
                      onTogglePin={() => togglePin(item.id)} />
                  ))}
                </div>
                <div className="halt-plan-summary">
                  <span className="small muted" role="status">
                    {plan.length} halt{plan.length !== 1 ? 's' : ''} {planBuffer > 0 && ` · ${planBuffer} min buffer`} · Arrive ~<b>{previewAt(0)}</b>
                  </span>
                  <div className="halt-plan-actions">
                    <button className="btn btn-outline btn-sm" onClick={resolveSpots} disabled={resolving}>
                      {resolving ? 'Searching the route…'
                        : plan.some(p => p.hit) ? <><InlineIcon icon={RotateCcw} size={13} gap={4} />Search again</>
                        : <><InlineIcon icon={Search} size={13} gap={4} />Find places</>}
                    </button>
                    <button className="btn btn-primary btn-sm" onClick={addHaltsToDay}><InlineIcon icon={Plus} size={13} gap={4} />Add to Day {day.index + 1}</button>
                  </div>
                </div>
                {searched && !plan.some(p => p.hit) && (
                  <span className="small muted" role="status">
                    No nearby places found. You can still add these breaks on the route.
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="travel-panel-suggestions">
        {journeyStatusNow.kind !== 'unscanned' && <div className="small muted">
          <InlineIcon icon={RouteIcon} size={13} gap={4} />
          Along the drive · Day {day.index + 1}
          {journeyStatusNow.kind === 'ready' && journeyRows.length > 0
            ? ` · ${journeyRows.length} ${journeyRows.length === 1 ? 'place' : 'places'}`
            : ''}
        </div>}
        <div role="status" aria-live="polite">
        {journeyStatusNow.kind === 'unscanned' && (
          <div className="hint-text">Suggestions appear after the Map scans this route.</div>
        )}
        {journeyStatusNow.kind === 'scanning' && (
          <div className="hint-text">Scanning the route…</div>
        )}
        {journeyStatusNow.kind === 'failed' && (
          <div className="hint-text ts-warn-note">
            {journeyRows.length > 0
              ? 'The route scan failed. Showing the places already found.'
              : 'The route scan failed. These suggestions are unavailable, not empty. Retry on the Map.'}
          </div>
        )}
        {journeyStatusNow.kind === 'quota' && (
          <div className="hint-text ts-warn-note">
            {journeyRows.length > 0
              ? 'Suggestion search is paused at the provider quota. Places already found stay visible.'
              : 'Suggestion search is paused at the provider quota. No places were returned before the pause.'}
          </div>
        )}
        {journeyStatusNow.kind === 'ready' && journeyRows.length === 0 && (
          <div className="hint-text">No places matched along this route.</div>
        )}
        </div>
        {journeyRows.length > 0 && (
          <div className="halt-plan-list">
            {journeyRows.map(row => {
              const usable = hasCoords(row.hit)
              const connected = onAddProjectedRow != null
              // The typed road reason is the truthful cause of an absent hop.
              // It wins over the writer-disconnected line, so an unmeasured road
              // never reads as a lost writer. canAdd keeps its own gate below.
              const roadUnavailableReason = timelineAddUnavailableCopy(projectedAvailability)
              const canAdd = editable && row.actions.add && usable && connected && !projectedAddBusy && !previewOpen && !projectedRetryAvailable && !projectedUnresolved
              const addReason = !editable || !row.actions.add
                ? null
                : !usable
                  ? 'No usable map position for this place.'
                  : projectedRetryAvailable || projectedUnresolved
                    ? 'Resolve the unconfirmed save before adding another place.'
                  : roadUnavailableReason
                    ? roadUnavailableReason
                  : !connected
                    ? 'The shared writer is not connected yet.'
                    : previewOpen
                      ? 'Finish or discard the current preview first.'
                      : projectedAddBusy
                        ? 'Adding this place…'
                        : null
              return (
                <ProjectedJourneyRow
                  key={row.key}
                  row={row}
                  dayIndex={day.index}
                  editable={editable}
                  timeFormat={timeFormat}
                  canAdd={canAdd}
                  addReason={addReason}
                  onAdd={() => onAddProjectedRow?.(row, day.index)}
                />
              )
            })}
          </div>
        )}
        {projectedTerminal && (
          <div className="hint-text ts-warn-note" role="status">{projectedTerminal}</div>
        )}
        {projectedAddError && (
          <div className="hint-text ts-warn-note" role="status">
            {projectedAddError}
            {projectedRetryAvailable && onRetryProjectedRow && (
              <>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={projectedRetryBlockedReason ? undefined : onRetryProjectedRow}
                  disabled={!!projectedRetryBlockedReason}
                  aria-describedby={projectedRetryBlockedReason ? retryReasonId : undefined}
                >
                  Retry save
                </button>
                {projectedRetryBlockedReason && (
                  <span id={retryReasonId} className="muted small">{projectedRetryBlockedReason}</span>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {editable && slackText && slackPickHit && (
        <div className="poi-desc small" style={{ marginTop: 6 }}>
          ☀ {slackText}
          {' '}
          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              const h = slackPickHit
              const km = kmFromStartForHit({ latitude: h.latitude, longitude: h.longitude }, roadPolyline ?? journey.points) ?? 0
              onAddPlannedHalts(day.index, [{
                km,
                stop: {
                  title: h.name,
                  category: (h.category as ItineraryStop['category']) ?? 'sightseeing',
                  locationName: h.description || h.name,
                  lat: h.latitude, lng: h.longitude,
                  description: h.description ?? '',
                  notes: "Slack pick: fits the day's leftover time",
                  visitMinutes: intendedVisitMinutes(h),
                  openTime: '', closeTime: '',
                  entryFeeInrPerPerson: 0, transportCostInrTotal: 0,
                  priority: 'nice-to-have', sourceUrl: '', status: 'suggested',
                },
              }])
              setSlackPool(prev => prev.filter(o => o.hit.name !== h.name))
              toast(`“${h.name}” added to Day ${day.index + 1} as a suggestion`)
            }}
          >+ Add</button>
        </div>
      )}
    </div>
  )
}

/** One user-planned halt in the halt planner: km point + duration + purpose,
 *  plus the best real spot found near that km and whether to pin to it. */
interface HaltPlanDraft extends HaltPlanItem {
  id: string
  hit: PlaceHit | null
  pin: boolean
}

const HALT_PURPOSE_META: Record<HaltPurpose, { label: string; Icon: LucideIcon }> = {
  meal: { label: 'Meal', Icon: Utensils },
  stretch: { label: 'Break', Icon: Coffee },
  fuel: { label: 'Fuel', Icon: Fuel },
  overnight: { label: 'Overnight', Icon: BedDouble },
  rest: { label: 'Break', Icon: Coffee },
  sight: { label: 'Stop', Icon: Eye },
}

/** One planned halt: where along the ride, how long, and the real spot found near it (pinnable). */
function HaltPlanRow({ item, onRemove, onTogglePin }: {
  item: HaltPlanDraft
  onRemove: () => void
  onTogglePin: () => void
}) {
  const h = item.hit
  const usingSpot = item.pin && h
  return (
    <div className="ride-spot halt-plan-row">
      <div className="ride-spot-main">
        <div className="ride-spot-title">
          <span className={`ride-purpose ride-purpose-${item.purpose}`}>{(() => { const m = HALT_PURPOSE_META[item.purpose]; return <><InlineIcon icon={m.Icon} size={11} gap={3} />{m.label}</> })()}</span>
          <b>{usingSpot ? h!.name : 'On the route'}</b>
        </div>
        <span className="muted small">
          After ~{Math.round(item.km)} km · {item.minutes} min halt
          {usingSpot && h!.offRouteKm != null ? ` · ~${Math.round(h!.offRouteKm)} km off route` : ''}
        </span>
        {usingSpot && h && reasonForHit(h) && (
          <span className="muted small">Why: {reasonForHit(h)}</span>
        )}
        {h && (
          <label className="hp-pin muted small">
            <input type="checkbox" checked={item.pin} onChange={onTogglePin} aria-label={`Detour to ${h.name} instead of halting on the route`} />
            <span>Detour to {h.name}{h.nearestCity ? ` (near ${h.nearestCity})` : ''} instead of the route point</span>
          </label>
        )}
      </div>
      <div className="ride-spot-actions">
        <button className="btn btn-ghost btn-sm" onClick={onRemove} title="Remove this planned halt"
          aria-label={`Remove the halt planned at ${Math.round(item.km)} km`}><X size={13} aria-hidden /></button>
      </div>
    </div>
  )
}

/** One covered suggestion row. It reads only the shared JourneyRow. */
function ProjectedJourneyRow({ row, dayIndex, editable, timeFormat, canAdd, addReason, onAdd }: {
  row: JourneyRow
  dayIndex: number
  editable: boolean
  timeFormat: TimeFormat
  canAdd: boolean
  addReason: string | null
  onAdd: () => void
}) {
  const reasonId = useId()
  const meta = journeyRowMeta(row, {
    clock: clock => formatHM(clock, timeFormat),
    minute: minutes => formatHM(addMinutesToClock(0, minutes), timeFormat),
  })
  const purpose = HALT_PURPOSE_META[row.purpose as HaltPurpose]
  const facts = [meta.arrival, meta.detour, meta.budget, meta.offRoute, meta.window]
    .filter((part): part is string => part != null)
  const evidence = [meta.source, meta.freshness]
    .filter((part): part is string => part != null)
  return (
    <div className="ride-spot">
      <div className="ride-spot-main">
        <div className="ride-spot-title">
          <span className={`ride-purpose ride-purpose-${purpose ? row.purpose : 'muted'}`}>
            {purpose ? <><InlineIcon icon={purpose.Icon} size={11} gap={3} />{purpose.label}</> : cap(row.purpose)}
          </span>
          <b>{row.hit.name}</b>
        </div>
        <span className="muted small">{facts.join(' · ')}</span>
        {row.reason && <span className="muted small">Why: {row.reason}</span>}
        {evidence.length > 0 && <span className="muted small">{evidence.join(' · ')}</span>}
      </div>
      {editable && row.actions.add && (
        <div className="ride-spot-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={canAdd ? onAdd : undefined}
            disabled={!canAdd}
            aria-describedby={addReason ? reasonId : undefined}
            aria-label={`Add ${row.hit.name} to Day ${dayIndex + 1}`}
          >
            + Add
          </button>
          {!canAdd && addReason && <span id={reasonId} className="muted small">{addReason}</span>}
        </div>
      )}
    </div>
  )
}

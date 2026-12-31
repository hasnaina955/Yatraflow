// ============ Board — spatial group coordination (Calm Travel Intelligence §6.4) ============
// A supplementary planning mode: the route stays visible on a pinned map while
// day columns float above it for kanban-style cross-day rearrangement. Every
// change routes through the same applyChange → impact-preview flow as the
// Timeline, so nothing persists without its consequence visible first.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft, ListOrdered, ChevronDown, ChevronUp, CircleCheck, CircleHelp, Loader2, LocateFixed, Map as MapIcon,
  MoveHorizontal, Plus, RefreshCw, Trash2, TriangleAlert, GripVertical, MoreHorizontal, Pencil,
} from 'lucide-react'
import { CoverMedia } from './CoverMedia'
import { useDayCover, useDayCoverHint } from '../hooks/useDayCover'
import { prefersReducedMotion } from '../lib/motion'
import {
  activeStopsInOrder, carryStopLinkedRecords, moveActiveStopWithinDay, moveStopToDay, nextOrderInDay,
  pendingStopId,
} from '../lib/stopOrder'
import { InlineIcon, KindIcon, modeIcon } from './icons'
import type { Trip, ItineraryStop, FlightLeg } from '../data/types'
import { computeTotals, computeHealth, collectWarnings, minutesToHM, formatInr, buildJourney, dayRoadPolyline, isRoadMeasuredMode, isAirMode, tripJourneyGeometry, flightForDay } from '../lib/engine'
import type { ScheduleWarning, LegEstimate, Journey } from '../lib/engine'
import { AIR_TIME_ASSUMPTION_TEXT } from '../lib/air'
import { allowedAppRoadResult, appRoadMeasurementEnabled } from '../lib/appRoadPolicy'
import { mapRoadSegmentsFromLegs, mapReturnGeometryFromLegs, mapRoadViewFromLegs, type TripRoadView } from '../lib/tripRoad'
import type { ImpactResult } from '../lib/impact'
import { useTimeFormat, formatHM } from '../lib/timefmt'
import { stopPresentation } from '../lib/stopKind'
import { stopInitialValues, stopLegContext, stopEditorKey, stopDayIndex, type StopEditorTarget } from '../lib/stopForm'
import { setStopStatus, useDb } from '../store/store'
import { useReorder, useMedia, Modal, toast } from './ui'
import { refuseWhileStaged, removeStopWithUndo } from '../lib/mutationLifecycle'
import { healthBandClass } from '../lib/healthBand'
import { boardLoadWord, hasBoardLoadLocation } from '../lib/boardLoad'
import { dayColor } from '../lib/mapStyles/dayColors'
import { visitDateForDay } from '../lib/hoursContext'
import { warningDigest, warningLines, worstSeverity } from '../lib/warningDigest'
import { isAlreadyAdded, placeIdentity } from '../lib/placeIdentity'
import { kmFromStartForHit } from '../lib/providers/hits'
import { glideOffsetPx, insertionIndexFor, rowLayoutBoxes, cancelRowSettle, cancelListSettles, settleRow } from '../lib/touchDnd'
import { BOARD_PHONE_QUERY, boardIsPhone, boardPeekActive, showBoardMap } from '../lib/boardLayout'
import { StopEditor, type StopFormValues } from './StopEditor'
import { useStopConflict } from './useStopConflict'
import { RemoteEditBanner } from './RemoteEditBanner'
import { useTabAdd } from '../lib/universalAddStore'

/** One shared empty list: `?? []` in a prop position mints a NEW array every
 *  render and would defeat the column memo (#372). */
const NO_WARNINGS: ScheduleWarning[] = []
/** The map is the heaviest child of the board and reads only trip + focus —
 *  memoized so a drag, the editor opening or the map-focus toggle cannot
 *  re-render it (#372). It is also a lazy chunk (as in the Map tab): a phone
 *  never mounts the map (row 02.4), so it never requests the code either. */
const LazyTripMap = React.lazy(() => import('./TripMap').then(m => ({ default: m.TripMap })))
const MemoTripMap = React.memo(LazyTripMap)

export function BoardView({ trip, editable, applyChange, health, totals, onOpenOverview, onOpenTimeline, legCorrections: suppliedLegCorrections, previewOpen, road: suppliedRoad, dayFocus, onDayFocusChange }: {
  trip: Trip
  editable: boolean
  /** The 4th argument is the follow-up a staged change runs once the user KEEPS
   *  it (delete → Undo) — the same shape the Timeline and the Map pass (#372). */
  applyChange: (mutator: (d: Trip) => void, kind: ImpactResult['kind'], dayIndex: number, onKept?: () => void) => void
  health: ReturnType<typeof computeHealth>
  totals: ReturnType<typeof computeTotals>
  onOpenOverview: () => void
  /** The workspace's road measurement — the move dialog inserts by ROAD order
   *  with it, the same chain the Timeline's dialog uses. */
  legCorrections?: Record<string, LegEstimate>
  /** True while an impact preview is open. Staged board edits CHAIN onto it
   *  (#334); the one direct writer on this surface — the stop status flip —
   *  refuses with the shared message, exactly like the Timeline's. */
  previewOpen?: boolean
  /** The workspace's ONE road measurement (#188/#370). The board's map draws
   *  the SAME line as the Map tab — start leg, every stop, the drive home and
   *  the destination tail — instead of self-measuring a shorter stops-only road
   *  while its own figures come from the full chain. */
  road?: TripRoadView
  onOpenTimeline?: (stopId: string) => void
  /** #425 PR 2: the shared day-focus axis — the SAME selection the workspace
      hands the Map tab. `number` = that day's route + its column highlighted,
      'all' = whole trip. Owned by the workspace; the board only reports. */
  dayFocus?: number | 'all'
  /** reports the board's day-axis choice (column click, fit-to-trip) back up. */
  onDayFocusChange?: (day: number | 'all') => void
}) {
  const road = allowedAppRoadResult(suppliedRoad)
  const legCorrections = allowedAppRoadResult(suppliedLegCorrections)
  const db = useDb()
  const days = useMemo(() => [...trip.days].sort((a, b) => a.index - b.index), [trip])
  // #425 PR 2: the board no longer holds its own selection — the workspace's
  // shared day-focus IS the column focus; the local state is a fallback so the
  // component keeps working when a host has not adopted the axis yet. Writes
  // go through BOTH: the fallback for the local reads, the report for the
  // workspace so the Map tab and the Board agree whichever was touched.
  const [localFocusDay, setLocalFocusDay] = useState<number | 'all'>('all')
  const focusedDay = dayFocus ?? localFocusDay
  const setFocusedDay = useCallback((day: number | 'all') => {
    setLocalFocusDay(day)
    onDayFocusChange?.(day)
  }, [onDayFocusChange])
  // Map-focus ("peek") mode: columns slide ~90% off the bottom edge so the map
  // owns the board; a 48px sliver of each column stays visible (and Escape or
  // the same button brings everything back with a staggered settle). Transient.
  const [mapFocus, setMapFocus] = useState(false)
  // Row 02.4: below tablet width the Board is columns only. `phone` follows the
  // viewport live (rotate a tablet, resize a window); the first render already
  // reads the real width, so a phone never mounts the map for one frame.
  const phone = useMedia(BOARD_PHONE_QUERY, boardIsPhone())
  const [pulseOpen, setPulseOpen] = useState(false)
  const dayCover = useDayCoverHint(trip)
  const showMap = showBoardMap(phone)
  const peek = boardPeekActive(mapFocus, phone)
  // A peek request must not survive a trip through phone width and back.
  // (Adjusted during render, the React-sanctioned way, not in an effect.)
  if (phone && mapFocus) setMapFocus(false)
  useEffect(() => {
    if (!peek) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMapFocus(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [peek])

  /** Same-day reorder from a board column — the shared stopOrder rule the
      Timeline's drag uses, in its ACTIVE-list form: the Board hides rejected
      cards, and the helper still renumbers every stop on the day, so a hidden
      one cannot keep a stale or duplicated number (#371). Stable identity so
      the column memo below bites on interactive re-renders (#372). */
  const reorderWithinDay = useCallback((dayIndex: number, fromIdx: number, toIdx: number) => {
    applyChange(draft => {
      const day = draft.days.find(d => d.index === dayIndex)
      if (day) moveActiveStopWithinDay(day, fromIdx, toIdx)
    }, 'reorder', dayIndex)
  }, [applyChange])

  // Warnings on the engine's OWN identity (#369): grouped by `dayIndex`, never
  // by parsing a title. The digest counts WARNINGS — not days — and reserves
  // “overloaded” for days the engine actually calls over-full; the old regex
  // dropped opening-hours, commitment and hotel warnings entirely.
  const warn = useMemo(() => {
    const warnings = collectWarnings(trip)
    return { ...warningDigest(warnings), lines: warningLines(warnings) }
  }, [trip])

  const openDecisions = db.decisions.filter(d => d.tripId === trip.id && d.status === 'open').length
  const optionalExpenses = trip.expenses.filter(e => e.optional).length
  /** Board adds run through the ONE “already added” predicate (#345/#372) —
   *  the identity the rail, the tray, the slots and the map pins already use. */
  const identity = useMemo(() => placeIdentity(trip), [trip])

  // #370: the Board draws the workspace's chain through the SAME two derivations
  // the Map tab uses — `mapRoadViewFromLegs` for the outbound line (plus a
  // one-way destination tail) and `mapReturnGeometryFromLegs` for the drive home
  // — so one trip cannot have two roads: the Board's line used to stop at its
  // stops while its own numbers described the full chain. Self-measurement stays
  // off: the workspace is the single measurement (#188/#323), and what the two
  // surfaces draw is graded identically (`routeDrawGrade` in TripMap).
  const roadView = useMemo(
    () => mapRoadViewFromLegs(road?.chain ?? null, road?.legs ?? null, trip.days.map(d => d.index)),
    [road, trip.days],
  )
  const roadSegments = useMemo(
    () => mapRoadSegmentsFromLegs(road?.chain ?? null, road?.legs ?? null),
    [road],
  )
  const mapReturnGeometry = useMemo(
    () => mapReturnGeometryFromLegs(road?.chain ?? null, road?.legs ?? null),
    [road],
  )
  // A flight trip has no road chain to draw (the workspace never measures one
  // for that mode), so the Board takes the journey the Map tab draws — ground
  // legs plus the sector's great-circle arc — through the same engine helper.
  // Without this the Board's map would be blank on a flight trip.
  const airGeometry = useMemo(
    () => (isAirMode(trip.transportMode) ? tripJourneyGeometry(trip, legCorrections).geometry : null),
    [trip, legCorrections],
  )
  const journeys = useMemo(
    () => new Map(days.map(day => [day.index, buildJourney(trip, day, legCorrections)])),
    [trip, days, legCorrections],
  )
  /** The road did not resolve (or is being re-measured after a failed attempt)
   *  AND this trip is actually driven: the map's line is graded rough, and the
   *  board's budget/health figures are haversine estimates — said out loud here
   *  rather than left to be discovered (#370). Conducted modes (train/flight/
   *  bus) are excluded: no road was ever theirs. The retry note stays up while
   *  a manual retry is in flight: a gate keyed on `failed` alone would blink
   *  the honest note off the moment the retry flipped status to pending, and
   *  nothing else on this surface says the figures are estimates.
   *  (#road-retry: the measurement offers a retry — it existed on the road
   *  view since #188 but no surface consumed it.) */
  const roadUnmeasured = !!trip.transportMode && isRoadMeasuredMode(trip.transportMode)
    && (!appRoadMeasurementEnabled() || road?.status === 'failed' || road?.status === 'pending')
  const roadRetrying = road?.status === 'pending'

  /** Cross-day move — the shared stopOrder rule, and every Board mutation
      previews. The drag passes its own insertion slot; the move dialog passes
      none, so the stop lands by ROAD order instead of being appended — the
      same rule the Timeline's dialog follows. A day that has since vanished
      refuses with a message, never a silent drop. */
  const handleMoveStopInto = useCallback((stopId: string, _fromDayIndex: number, toDayIndex: number, position: number | null) => {
    if (!trip.days.some(d => d.index === toDayIndex)) {
      toast(`Day ${toDayIndex + 1} is no longer on this trip. The stop stayed on its day.`, 'err')
      return
    }
    let carriedTitles: string[] = []
    applyChange(draft => {
      let kmOf: ((s: ItineraryStop) => number | null) | undefined
      if (position == null) {
        const target = draft.days.find(d => d.index === toDayIndex)
        if (!target) return
        const journey = buildJourney(draft, target, legCorrections)
        const road = dayRoadPolyline(journey.points, legCorrections) ?? journey.points
        kmOf = (s) => kmFromStartForHit({ latitude: s.lat, longitude: s.lng }, road)
      }
      if (moveStopToDay(draft.days, stopId, toDayIndex, position, kmOf)) {
        carriedTitles = carryStopLinkedRecords(draft, stopId, toDayIndex)
      }
    }, 'move-day', toDayIndex)
    if (carriedTitles.length > 0) {
      toast(`${carriedTitles.join(', ')} moved to Day ${toDayIndex + 1} with the stop. Review and keep`)
    }
  }, [applyChange, trip.days, legCorrections])

  /** The same destructive-stop path as the Timeline's handleDelete (#424):
      `removeStopWithUndo` stages the removal so Keep/Remove is the confirmation
      step, and the Keep moment leaves an Undo that puts the captured stop back
      where it was — the stop is captured BEFORE staging, since the cache drops
      it the moment Keep writes (#337/#372). */
  const handleDelete = useCallback((stopId: string, dayIndex: number) => {
    removeStopWithUndo({ trip, stopId, dayIndex, applyChange })
  }, [applyChange, trip])

  /** Status flips are the same lightweight GROUP signal the Timeline offers —
   *  applied straight to the committed row (never staged into the preview), so
   *  #334 refuses them while a preview is open: the flip would land on the
   *  cache, and Keep would then write the proposal the preview was built from,
   *  silently reverting it. Documented here because it is deliberate. */
  const handleStatus = useCallback((stop: ItineraryStop, status: ItineraryStop['status']) => {
    if (refuseWhileStaged(previewOpen)) return
    setStopStatus(trip.id, status, stop.id)
    toast(`“${stop.title}” marked ${status === 'needs-booking' ? 'needs booking' : status}`)
  }, [trip.id, previewOpen])

  /** Add/edit stop editor, opened from the header button or a day column's
      add-zone. Same form, same save path as the Timeline's. */
  const [editorTarget, setEditorTarget] = useState<StopEditorTarget>(null)
  // ---- M6 B3 · remote-edit conflict surfacing — the Board opens the SAME
  // StopEditor modal as the Timeline, so a crew member editing from here gets
  // the same amber keep-mine/take-theirs banner when a remote save lands
  // mid-edit (previously this surface edited stale data with no banner at all).
  const conflictState = useStopConflict(trip, editorTarget)
  const openEditorTarget = useCallback((next: StopEditorTarget) => {
    conflictState.openEditor(next, setEditorTarget)
  }, [conflictState.openEditor])
  /** Stable per-column callbacks (#372): the column receives these by
   *  reference, so opening the editor or dragging one card does not re-render
   *  its siblings. */
  const handleAdd = useCallback((dayIndex: number) => openEditorTarget({ mode: 'add', dayIndex }), [openEditorTarget])
  const handleEdit = useCallback((stopId: string) => openEditorTarget({ mode: 'edit', stopId }), [openEditorTarget])
  // #1064: the universal Add control opens this Board's own "Add a stop", for
  // the focused day. On the whole route ('all'), publish no day so the label
  // stays "Add stop", and fall back to Day 1 when clicked.
  const boardAddDay = focusedDay === 'all' ? null : focusedDay
  useTabAdd({
    tripId: trip.id,
    tab: 'board',
    stopDay: editable ? boardAddDay : null,
    handlers: editable ? { 'add-stop': dayIndex => handleAdd(dayIndex ?? boardAddDay ?? 0) } : {},
  })
  const toggleDayFocus = useCallback((dayIndex: number) => {
    setFocusedDay(focusedDay === dayIndex ? 'all' : dayIndex)
  }, [focusedDay])

  const handleSave = useCallback((v: StopFormValues) => {
    if (!editorTarget) return
    const { legFromSource: _drop, ...legFields } = v
    if (editorTarget.mode === 'add') {
      const dayIndex = editorTarget.dayIndex
      // #372 · dedupe through the shared predicate with the same words the map
      // uses, so an add cannot mint a second copy of a place already planned.
      // The editor stays OPEN on a refusal — the fix is to change the title,
      // and closing it would throw the typed stop away.
      if (isAlreadyAdded({ name: v.title, placeId: v.placeId }, identity)) {
        toast(`“${v.title}” is already in your trip.`)
        return
      }
      applyChange(draft => {
        const day = draft.days.find(d => d.index === dayIndex)
        if (!day) return
        day.stops.push({
          ...(legFields as unknown as ItineraryStop),
          id: pendingStopId(),
          orderInDay: nextOrderInDay(day),
        })
      }, 'add', dayIndex)
    } else {
      const stopId = editorTarget.stopId
      applyChange(draft => {
        for (const day of draft.days) {
          const s = day.stops.find(x => x.id === stopId)
          if (s) { Object.assign(s, legFields); break }
        }
      }, 'edit', stopDayIndex(trip, stopId))
    }
    setEditorTarget(null)
  }, [editorTarget, applyChange, trip, identity])

  const colsRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const colsEl = colsRef.current
    if (!colsEl) return
    const measure = () => {
      const paddingBottom = parseFloat(getComputedStyle(colsEl).paddingBottom) || 0
      for (const col of colsEl.querySelectorAll<HTMLElement>('.board-col')) {
        const header = col.querySelector<HTMLElement>('.board-col-header')
        if (!header) continue
        const colHeight = col.getBoundingClientRect().height
        const headerHeight = header.getBoundingClientRect().height
        const peekY = Math.max(0, Math.floor(colHeight - headerHeight - col.clientTop + paddingBottom - 1))
        col.style.setProperty('--board-peek-y', `${peekY}px`)
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(colsEl)
    for (const col of colsEl.querySelectorAll<HTMLElement>('.board-col')) ro.observe(col)
    return () => ro.disconnect()
  }, [days])

  const fitToTrip = useCallback(() => setFocusedDay('all'), [])
  return (
    <div className={`board-tab${peek ? ' board--mapfocus' : ''}`}>
      {/* ---- slim board header (above the map board, normal flow) ---- */}
      <div className="row-between board-head">
        <div>
          <h2>Trip board</h2>
          <p className="muted small">{editable ? (showMap ? 'Drag to move · Click a day to focus' : 'Hold a stop to move it') : (showMap ? 'Click a day to focus' : 'Tap a day to highlight')}</p>
        </div>
        {editable && (
          <div style={{ display: 'flex', gap: 8 }}>
            {/* The peek toggle needs the map, so a phone (no map) has no button. */}
            {showMap && (
              <button type="button" className={`btn btn-sm ${peek ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setMapFocus(f => !f)} aria-pressed={peek}
                title={peek ? 'Bring the day columns back' : 'Slide the columns aside and read the map full-bleed (Esc)'}>
                {peek
                  ? <><InlineIcon icon={ArrowLeft} size={13} gap={4} />Show days</>
                  : <><InlineIcon icon={MapIcon} size={13} gap={4} />View map</>}
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => handleAdd(focusedDay === 'all' ? 0 : focusedDay)}>
              <InlineIcon icon={Plus} size={13} gap={4} />Add a stop
            </button>
          </div>
        )}
      </div>

      <div className="board">
        {/* pinned route map — the existing component, no second map system (§8 guardrail).
            Tablet width and up only (row 02.4): on a phone it is not mounted, so
            no map code, tile or listener loads behind the columns. */}
        {showMap && (
          <div className="board-map">
            <React.Suspense fallback={null}>
              <MemoTripMap trip={trip} focusDay={focusedDay} showToolbar={false}
                mainRouteGeometry={airGeometry ?? roadView.geometry} returnRouteGeometry={mapReturnGeometry}
                showReturn allowSelfMeasurement={false} mainRouteSegments={roadSegments} legCorrections={legCorrections} />
            </React.Suspense>
          </div>
        )}

        {/* floating info card (normal-flow top bar above the columns; the map still
            paints behind everything, so nothing can cover a column) */}
        <div className="board-topbar">
          {/* One home per fact: the page head owns the title and the help
              line, the add zones own "Impact preview before saving". This
              panel keeps only the route controls and the road-failed state.
              "Fit route" is a map action, so a phone drops it; the panel then
              shows only when the road note or the retry has something to say. */}
          {(showMap || roadUnmeasured) && <div className="glass board-info">
            {roadUnmeasured && (
              <span className="small board-road-note">
                <InlineIcon icon={TriangleAlert} size={12} gap={3} />
                {roadRetrying
                  ? <><span>Measuring the road…</span> · <span>Estimates shown</span></>
                  : <><span>Road: not measured</span> · <span>Estimates shown</span></>}
              </span>
            )}
            <div className="board-info-actions">
              {appRoadMeasurementEnabled() && roadUnmeasured && !roadRetrying && road && (
                <button type="button" className="btn btn-outline btn-sm"
                  onClick={road.retry}
                  title="Ask the routing provider again. The first tries may have been rate-limited">
                  <InlineIcon icon={RefreshCw} size={12} gap={4} />Retry road measurement
                </button>
              )}
              {showMap && <button type="button" className="board-fit" onClick={fitToTrip}><InlineIcon icon={LocateFixed} size={13} gap={4} />Fit route</button>}
            </div>
          </div>}

          {/* Trip Pulse — health, decisions, budget (doc §6.4) */}
          <div className="glass board-pulse">
            {phone && (
              <button type="button" className="board-pulse-toggle" aria-controls="board-health"
                aria-expanded={pulseOpen} onClick={() => setPulseOpen(value => !value)}>
                <span className={`board-score board-pulse-band ${healthBandClass(health.band)}`}>
                  <svg viewBox="0 0 44 44" aria-hidden>
                    <circle cx="22" cy="22" r="19" pathLength="100" />
                    <circle cx="22" cy="22" r="19" pathLength="100" strokeDasharray={`${health.score} 100`} />
                  </svg>
                  {health.score}
                </span>
                <span className="board-pulse-summary">
                  <strong>Trip pulse · {health.band}</strong>
                  <span>{warn.total ? warn.summary : 'No warnings'}{openDecisions > 0 && ` · ${openDecisions} open decision${openDecisions === 1 ? '' : 's'}`}</span>
                </span>
                <ChevronDown size={18} aria-hidden />
              </button>
            )}
            <div id="board-health" className="board-health" inert={phone && !pulseOpen}>
              <div>
                {!phone && <>
                  <span className="pulse-label">Trip pulse</span>
                  <div className="board-pulse-row">
                    {/* The band word leads. Colour comes from the BAND the engine
                        stated, never from score cuts re-invented here: the old
                        `>=70 ok | >=40 mid` painted a 45-point “Unrealistic” trip
                        in reassuring blue (#369). The warning count sits on its
                        own line below, so the band never says “needs attention”
                        about a band that does not. */}
                    <b className={`board-pulse-band board-pulse-lead ${healthBandClass(health.band)}`}>
                      {health.band}
                    </b>
                    <span className="board-pulse-score">{health.score} of 100</span>
                  </div>
                  <div className="health-bar" aria-hidden="true">
                    <i className={healthBandClass(health.band)} style={{ '--bar': Math.max(4, health.score) } as React.CSSProperties} />
                  </div>
                </>}
                <div className="board-pulse-lines">
                  {/* Every warning counts here — day-scoped and trip-wide — and
                      “overloaded” is said only for days the engine calls over-full
                      (density / fatigue / travel). */}
                  {warn.total > 0 && <span title={warn.lines}><InlineIcon icon={TriangleAlert} size={12} gap={3} />{warn.summary}</span>}
                  {/* Warnings that belong to no day (accommodation churn) need a
                      home of their own — they used to be dropped on the floor. */}
                  {warn.tripWide.length > 0 && (
                    <span title={warningLines(warn.tripWide)}>
                      <InlineIcon icon={TriangleAlert} size={12} gap={3} />{warn.tripWide[0].title}{warn.tripWide.length > 1 ? ` +${warn.tripWide.length - 1}` : ''}
                    </span>
                  )}
                  {openDecisions > 0 && <span>{openDecisions} open decision{openDecisions === 1 ? '' : 's'}</span>}
                  <span>{formatInr(totals.totalCostInr)} est. budget{optionalExpenses > 0 ? ` · ${optionalExpenses} optional item${optionalExpenses === 1 ? '' : 's'}` : ''}</span>
                </div>
                <button type="button" className="board-pulse-link" onClick={onOpenOverview}>Open health advice</button>
              </div>
            </div>
          </div>
        </div>

        {/* floating day columns — near-opaque so cards stay readable (§3.1) */}
        <div ref={colsRef} className="board-cols" data-yf-hscroll role="list" aria-label="Trip days">
          {days.map(day => {
            const journey = journeys.get(day.index)
            const loadLabel = (hasBoardLoadLocation(day.stops) || (isAirMode(trip.transportMode) && flightForDay(trip, day.index))) ? boardLoadWord({
              distanceKm: journey?.distanceKm,
              stopCount: activeStopsInOrder(day).length,
              hours: journey ? journey.driveMinutes / 60 : undefined,
            }) : null
            return (
              <BoardColumn key={day.id} day={day} allDays={days} editable={editable} transportMode={trip.transportMode}
                flightJourney={isAirMode(trip.transportMode) ? journey : undefined} flight={flightForDay(trip, day.index)}
                loadLabel={loadLabel} date={visitDateForDay(trip.startDate, day.index)}
                warnings={warn.byDay.get(day.index) ?? NO_WARNINGS}
                focused={focusedDay === day.index}
                hasMap={showMap}
                onToggleFocus={toggleDayFocus}
                onMoveStopIn={handleMoveStopInto}
                onReorder={reorderWithinDay}
                onDelete={handleDelete}
                onStatus={handleStatus}
                onAdd={handleAdd}
                onEdit={handleEdit} dayCover={dayCover} onOpenTimeline={onOpenTimeline} />
            )
          })}
        </div>
      </div>

      {/* Add/edit stop, without leaving the board. Same form as the Timeline's —
          StopEditor owns its own modal chrome; the shared stopForm helpers give
          it the same prefill and leg context. */}
      <StopEditor
        open={!!editorTarget}
        onClose={() => { setEditorTarget(null); conflictState.clearConflict() }}
        initial={stopInitialValues(editorTarget, trip)}
        resetKey={stopEditorKey(editorTarget) + (conflictState.takeTheirsTick ? `:theirs-${conflictState.takeTheirsTick}` : '')}
        onSave={handleSave}
        dayLabel={editorTarget?.mode === 'add' ? `Day ${editorTarget.dayIndex + 1}` : undefined}
        legContext={stopLegContext(editorTarget, trip)}
        banner={conflictState.conflict && editorTarget?.mode === 'edit' ? (
          <RemoteEditBanner
            byName={conflictState.conflictByName?.profile.name ?? ''}
            onKeepMine={conflictState.keepMine}
            onTakeTheirs={conflictState.takeTheirs}
          />
        ) : undefined}
      />
    </div>
  )
}
// React.memo (#372): the Board re-renders on every interaction (a drag's
// insertion slot, the editor opening, the focus toggle), and unmemoized columns
// meant all of them plus the embedded map re-rendered for each. The props are
// now stable between commits — one shared NO_WARNINGS array, useCallback'd
// handlers, booleans and the day object itself (immutable between writes) — so
// a column bails out unless ITS day, focus or warnings changed. The map is
// memoized separately above.
function BoardDayArt({ day, trip }: {
  day: Trip['days'][number]
  trip: ReturnType<typeof useDayCoverHint>
}) {
  const plan = useDayCover(day, trip)
  return (
    <span className="board-day-art" aria-hidden>
      <CoverMedia plan={plan} ratio="84:60" sizes="84px" className="board-art-image" alt="" />
    </span>
  )
}

const BoardColumn = React.memo(function BoardColumn({ day, dayCover, onOpenTimeline, allDays, editable, transportMode, flightJourney, flight, loadLabel, date, warnings, focused, hasMap, onToggleFocus, onMoveStopIn, onReorder, onDelete, onStatus, onAdd, onEdit }: {
  day: Trip['days'][number]
  allDays: Trip['days']
  editable: boolean
  transportMode: Trip['transportMode']
  flightJourney?: Journey
  flight: FlightLeg | null
  loadLabel: string | null
  date: string | null
  warnings: ScheduleWarning[]
  focused: boolean
  /** False on a phone, where the Board has no map: the day button then only
   *  highlights the column (and the shared day focus), so its title says so. */
  hasMap: boolean
  onToggleFocus: (dayIndex: number) => void
  onMoveStopIn: (stopId: string, fromDay: number, toDay: number, position: number | null) => void
  onReorder: (dayIndex: number, fromIdx: number, toIdx: number) => void
  onDelete: (stopId: string, dayIndex: number) => void
  onStatus: (stop: ItineraryStop, status: ItineraryStop['status']) => void
  onAdd: (dayIndex: number) => void
  dayCover: ReturnType<typeof useDayCoverHint>
  onOpenTimeline?: (stopId: string) => void
  onEdit: (stopId: string) => void
}) {
  // Keyboard/touch alternative to dragging: ▲▼ reorders within the day, the
  // ↔ button opens a move-to-day modal (UI audit: Board was drag-only).
  const [warningsOpen, setWarningsOpen] = useState(false)
  const warningButtonRef = useRef<HTMLButtonElement>(null)
  const warningPanelRef = useRef<HTMLDivElement>(null)
  const [warningPosition, setWarningPosition] = useState<Pick<React.CSSProperties, 'left' | 'top' | 'bottom' | 'maxHeight'>>({ left: 8, top: 8, maxHeight: 200 })
  useLayoutEffect(() => {
    if (!warningsOpen) return
    const position = () => {
      const rect = warningButtonRef.current?.getBoundingClientRect()
      if (!rect) return
      const { clientHeight, clientWidth } = document.documentElement
      const left = Math.max(8, Math.min(rect.left, clientWidth - 328))
      const top = Math.max(8, rect.bottom + 6)
      const roomBelow = clientHeight - top - 8
      const bottom = Math.max(8, clientHeight - rect.top + 6)
      const roomAbove = clientHeight - bottom - 8
      setWarningPosition(roomBelow >= 100 || roomBelow >= roomAbove
        ? { left, top, maxHeight: Math.max(0, Math.min(320, roomBelow)) }
        : { left, bottom, maxHeight: Math.max(0, Math.min(320, roomAbove)) })
    }
    position()
    warningPanelRef.current?.focus({ preventScroll: true })
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => { window.removeEventListener('resize', position); window.removeEventListener('scroll', position, true) }
  }, [warningsOpen])
  useEffect(() => {
    if (!warningsOpen) return
    const close = () => { setWarningsOpen(false); warningButtonRef.current?.focus({ preventScroll: true }) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close() } }
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !warningPanelRef.current?.contains(event.target) && !warningButtonRef.current?.contains(event.target)) close()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('click', onClick)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('click', onClick) }
  }, [warningsOpen])
  const [openActions, setOpenActions] = useState<string | null>(null)
  const actionId = React.useId()
  const [moveStop, setMoveStop] = useState<ItineraryStop | null>(null)
  const ordered = useMemo(() => activeStopsInOrder(day), [day])
  const stopsRef = useRef<HTMLDivElement>(null)
  // Reveal the last command even when the card opens at the bottom of the list.
  useLayoutEffect(() => {
    if (!openActions) return
    const card = stopsRef.current?.querySelector<HTMLElement>('.board-stop.actions-open')
    card?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }, [openActions])
  // A live carry unclips the stop list so the card can cross into the next
  // day. A list that is scrolled must keep its clip: without it the list loses
  // its scroll offset, the rows jump by that offset, and the card and the drop
  // slot leave the pointer. At offset 0 nothing moves, so that list (a phone
  // column with 5 stops is often one) still unclips. Measure on press
  // (capture phase), before the drag render.
  const [keepsScroll, setKeepsScroll] = useState(false)
  const measureListScroll = useCallback(() => {
    setKeepsScroll((stopsRef.current?.scrollTop ?? 0) > 0)
  }, [])
  // Liquid drag pattern (bencho-style, Timeline parity): the DOM order NEVER
  // changes mid-drag. The carried card is pinned to the pointer by the engine
  // (lib/touchDnd.ts) and its skin tilts; cards between the
  // carried slot and the cursor target glide out of the way in real time
  // (transform transition), and the final arrangement settles ONCE via the
  // FLIP pass on commit. The insertion index is the source of truth for
  // same-day drops.
  const [insertIdx, setInsertIdx] = useState<number | null>(null)
  const insertRef = useRef(insertIdx)
  insertRef.current = insertIdx
  /** viewport rect of the card as it was carried at release — the FLIP pass
      below springs it from there into its new slot */
  const dropRect = useRef<{ id: string; x: number; y: number } | null>(null)

  const { dndHandlers, dayDropHandlers, dragging, foreignOver, takeCarryRect, listId } = useReorder(
    ordered,
    // Same-list commits resolve through the insertion index, not the card the
    // cursor happened to be over: idx counts positions in the full list
    // (dragged slot included), so adjust for the removal shift.
    (fromIdx) => {
      const idx = insertRef.current ?? fromIdx
      const toIdx = idx > fromIdx ? idx - 1 : idx
      // consume the carry rect on EVERY self-drop: a no-op slot (released at
      // rest) must not leak the engine's rect into a later FLIP pass
      const rect = takeCarryRect()
      if (toIdx !== fromIdx) {
        if (rect && ordered[fromIdx]) dropRect.current = { id: ordered[fromIdx].id, x: rect.x, y: rect.y }
        onReorder(day.index, fromIdx, toIdx)
      }
      setInsertIdx(null)
    },
    {
      dragPayload: (s) => JSON.stringify({ stopId: s.id, fromDay: day.index }),
      onForeignDrop: (payload, toIdx) => {
        try {
          const p = JSON.parse(payload) as { stopId?: string; fromDay?: number }
          if (p.stopId && typeof p.fromDay === 'number' && p.fromDay !== day.index) {
            const rect = takeCarryRect()
            if (rect) dropRect.current = { id: p.stopId, x: rect.x, y: rect.y }
            onMoveStopIn(p.stopId, p.fromDay, day.index, toIdx)
          }
        } catch { /* malformed payload — ignore */ }
      },
      /** engine hover → insertion slot from STABLE layout geometry: the
          carried card's centre against each card's own midpoint (pure
          insertionIndexFor, lib/touchDnd.ts). Transform-immune — the gliding
          cards cannot chase the zones — and defined everywhere, so the flex
          gaps and whitespace keep the reading alive instead of freezing it.
          The engine re-fires while the centre moves; the ref guard keeps
          this from re-rendering until the slot actually flips. */
      onOwnHover: (_idx, _x, centreY, dragIdx) => {
        const root = stopsRef.current
        if (!root || dragIdx < 0) return
        const cards = Array.from(root.querySelectorAll<HTMLElement>('[data-stop-id]'))
        if (cards.length === 0) return
        const next = insertionIndexFor(rowLayoutBoxes(root, cards), centreY, dragIdx)
        if (insertRef.current !== next) setInsertIdx(next)
      },
    },
  )

  useEffect(() => { if (dragging === null) setInsertIdx(null) }, [dragging])

  /** Live glide offset for card i while a drag is open: rows between the
   *  carried slot and the insertion index slide toward the carried row's
   *  origin, so the gap reopens under the cursor. The sign math lives in the
   *  pure glideOffsetPx (lib/touchDnd.ts) so tests can pin it. */
  function glideOffset(i: number): number | null {
    if (prefersReducedMotion() || dragging === null || insertIdx === null) return null
    const card = stopsRef.current?.querySelectorAll<HTMLElement>('[data-stop-id]')[dragging]
    const h = card ? card.offsetHeight + 6 : 0
    return glideOffsetPx(dragging, insertIdx, i, h)
  }

  const sev = worstSeverity(warnings)

  // FLIP slot-in: when this column's card arrangement changes (same-day drag
  // reorder, or a card slotting in from another day), every card animates from
  // its previous position to the new one — compositor-only, no ghosting. The
  // carried card springs from where the finger released it (the engine's
  // carry rect) rather than from its old slot. Fires once per committed
  // arrangement, never during the drag itself.
  const prevRects = useRef<Map<string, { x: number; y: number }> | null>(null)
  useLayoutEffect(() => {
    const rootEl = stopsRef.current
    if (!rootEl) return
    const interrupted = new Map<string, DOMRect>()
    const now = new Map<string, { x: number; y: number }>()
    for (const el of Array.from(rootEl.querySelectorAll<HTMLElement>('[data-stop-id]'))) {
      const visual = cancelRowSettle(el)
      if (visual) interrupted.set(el.dataset.stopId!, visual)
      const r = el.getBoundingClientRect()
      now.set(el.dataset.stopId!, { x: r.left, y: r.top })
    }
    const prev = prevRects.current
    const dropped = dropRect.current
    dropRect.current = null
    // A returning Board can change width as the workspace header settles.
    // Do not animate that layout shift as a drop. It moves the focused
    // button outside its column even though the stops did not move.
    const previousOrder = prev?.keys()
    const reordered = prev && (prev.size !== now.size ||
      Array.from(now.keys()).some(id => id !== previousOrder?.next().value))
    if (prev && (dropped || reordered) && !prefersReducedMotion()) {
      for (const [id, p] of now) {
        const q = dropped && dropped.id === id ? dropped : prev.get(id)
        if (!q) continue
        const visual = interrupted.get(id)
        const dx = q.x - p.x + (visual && q !== dropped ? visual.left - p.x : 0)
        const dy = q.y - p.y + (visual && q !== dropped ? visual.top - p.y : 0)
        if (dx || dy) {
          const el = rootEl.querySelector<HTMLElement>(`[data-stop-id="${CSS.escape(id)}"]`)
          if (el && !el.classList.contains('is-carried')) settleRow(el, dx, dy, listId)
        }
      }
    }
    prevRects.current = now
  }, [ordered, listId])
  useLayoutEffect(() => () => cancelListSettles(listId), [listId])

  return (
    <div style={{ "--board-day-color": dayColor(day.index) } as React.CSSProperties}
      className={`board-col${focused ? ' board-col--focused' : ''}${dragging !== null ? ' drag-live' : ''}`}
      data-yf-hcol
      {...(editable && dragging === null ? dayDropHandlers(ordered.length) : {})}
      role="listitem">
      <div className="board-col-header">
      <button type="button" className="board-col-head" onClick={() => onToggleFocus(day.index)}
        aria-pressed={focused} title={hasMap
          ? (focused ? `Show the whole route again` : `Focus the map on Day ${day.index + 1}`)
          : (focused ? `Clear the highlight on Day ${day.index + 1}` : `Highlight Day ${day.index + 1}`)}>
        <BoardDayArt day={day} trip={dayCover} />
        <span className="board-col-day"><i style={{ backgroundColor: dayColor(day.index) }} />Day {day.index + 1}{date && <span className="board-col-date">{new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</span>}</span>
        {day.title && <span className="board-col-subtitle" title={day.title}>{day.title}</span>}
        {loadLabel && <span className={`board-col-load load-${loadLabel.includes('long') ? 'long' : loadLabel.includes('full') ? 'full' : loadLabel.includes('light') ? 'light' : 'stay'}`}><span className="board-load-track"><span className="board-load-fill" /></span>{loadLabel}</span>}
      </button>
      {sev && <button ref={warningButtonRef} type="button" className={`board-warning-toggle sev-${sev}`} aria-expanded={warningsOpen} aria-controls={`board-warnings-${day.id}`} aria-label={`${warnings.length} warning${warnings.length === 1 ? '' : 's'} for Day ${day.index + 1}`} onClick={event => {
        if (warningsOpen) event.currentTarget.focus({ preventScroll: true })
        setWarningsOpen(!warningsOpen)
      }}><span><InlineIcon icon={TriangleAlert} size={14} gap={4} />{warnings.length}</span></button>}
      {sev && typeof document !== 'undefined' && createPortal(<div ref={warningPanelRef} id={`board-warnings-${day.id}`} className={`board-warnings popover${warningsOpen ? ' is-open' : ''}`} style={warningPosition} aria-hidden={!warningsOpen} inert={!warningsOpen} role="region" aria-label={`Warnings for Day ${day.index + 1}`} tabIndex={0}>{warnings.map((warning, index) => <p key={index} tabIndex={0}>{warning.title}: {warning.detail} {warning.fix}</p>)}</div>, document.body)}
      </div>

      <div className={`board-col-stops${dragging !== null ? ' is-dragging' : ''}${dragging !== null && keepsScroll ? ' keeps-scroll' : ''}`}
        ref={stopsRef} data-yf-list={listId} onPointerDownCapture={measureListScroll}>
        {flightJourney && <BoardFlightJourney journey={flightJourney} flight={flight} />}
        {ordered.map((s, i) => {
          const { kind, label, mode } = stopPresentation(s, transportMode)
          const actionsId = `${actionId}-actions-${i}`
          // The place often equals the stop name ("Panaji market"): show it
          // only when it adds a fact the title does not already carry.
          const place = s.locationName.trim()
          const meta = [
            place.toLowerCase() === s.title.trim().toLowerCase() ? '' : place,
            minutesToHM(s.visitMinutes),
            s.entryFeeInrPerPerson > 0 ? `₹${s.entryFeeInrPerPerson}/person` : '',
          ].filter(Boolean).join(' · ')
          return (
            // Position layer (.board-row) / skin (.board-stop): the engine
            // pins the row to the pointer while the skin tilts independently.
            <div key={s.id} className="board-row"
              data-stop-id={s.id}
              title={meta ? `${s.title} · ${meta}` : s.title}
              style={{ transform: glideOffset(i) != null ? `translateY(${glideOffset(i)}px)` : undefined }}
              {...(editable ? dndHandlers(i) : {})}>
              <div onKeyDown={event => {
                if (event.key !== 'Escape' || openActions !== s.id) return
                event.stopPropagation()
                setOpenActions(null)
                event.currentTarget.querySelector<HTMLButtonElement>('.board-actions-toggle')?.focus({ preventScroll: true })
              }} className={`board-stop stop-card kind-${kind} status-${s.status} ${foreignOver === i && dragging === null ? 'foreign-over' : ''}${openActions === s.id ? ' actions-open' : ''}`}>
                {editable && <GripVertical className="board-stop-grip" size={13} aria-hidden />}
                <span className="board-stop-icon" aria-label={label}>{mode ? modeIcon(mode, 14) : <KindIcon kind={kind} size={14} />}</span>
                <div className="stop-main">
                  {editable ? (
                    <button type="button" className="board-stop-title-btn" onClick={() => onEdit(s.id)}
                      title={meta ? `Edit ${s.title} · ${meta}` : `Edit ${s.title}`}
                      aria-label={meta ? `Edit ${s.title} · ${meta}` : `Edit ${s.title}`}>
                      <span className="stop-title">{s.title}</span>
                    </button>
                  ) : (
                    <span className="stop-title">{s.title}</span>
                  )}
                  {s.visitMinutes > 0 && <span className="board-stop-meta">{minutesToHM(s.visitMinutes)}</span>}
                </div>
                {!editable && onOpenTimeline && (
                  <button type="button" className="board-time-link" title="Show in Timeline" aria-label={`Show ${s.title} in Timeline`}
                    onClick={() => onOpenTimeline(s.id)}><ListOrdered size={18} aria-hidden /></button>
                )}
                {editable && <button type="button" className="board-actions-toggle" aria-label={`Actions for ${s.title}`} aria-controls={actionsId} aria-expanded={openActions === s.id} onClick={() => setOpenActions(openActions === s.id ? null : s.id)}><MoreHorizontal size={16} aria-hidden /></button>}
                {editable && (
                  <div id={actionsId} className="stop-actions board-stop-actions" role="group" aria-label={`Stop actions for ${s.title}`}>
                    {onOpenTimeline && (
                      <button type="button" className="board-time-link" title="Show in Timeline" aria-label={`Show ${s.title} in Timeline`}
                        onClick={() => onOpenTimeline(s.id)}><ListOrdered size={16} aria-hidden />Show in Timeline</button>
                    )}
                    <button type="button" className="move-btn" onClick={() => onEdit(s.id)} aria-label={`Edit ${s.title}`}><Pencil size={13} aria-hidden /><span>Edit</span></button>
                    <div className="move-btns">
                      <button type="button" className="move-btn" disabled={i === 0}
                        onClick={() => onReorder(day.index, i, i - 1)} aria-label={`Move ${s.title} up`}>
                        <ChevronUp size={13} aria-hidden /><span>Up</span>
                      </button>
                      <button type="button" className="move-btn" disabled={i === ordered.length - 1}
                        onClick={() => onReorder(day.index, i, i + 1)} aria-label={`Move ${s.title} down`}>
                        <ChevronDown size={13} aria-hidden /><span>Down</span>
                      </button>
                    </div>
                    {allDays.length > 1 && (
                      <button type="button" className="move-btn" onClick={() => setMoveStop(s)}
                        title="Move to another day" aria-label={`Move ${s.title} to another day`}>
                        <MoveHorizontal size={13} aria-hidden /><span>Move day</span>
                      </button>
                    )}
                    {/* Status rides the same lightweight group signal the
                        Timeline offers (confirmed ⇄ maybe) — previously the
                        only way to set it was to leave the Board (#372). */}
                    {s.status === 'confirmed'
                      ? <button type="button" className="move-btn" onClick={() => onStatus(s, 'maybe')}
                        title={`Mark ${s.title} maybe`} aria-label={`Mark ${s.title} maybe`}>
                        <CircleHelp size={13} aria-hidden /><span>Maybe</span>
                      </button>
                      : <button type="button" className="move-btn" onClick={() => onStatus(s, 'confirmed')}
                        title={`Mark ${s.title} confirmed`} aria-label={`Mark ${s.title} confirmed`}>
                        <CircleCheck size={13} aria-hidden /><span>Confirm</span>
                      </button>}
                    <button type="button" className="move-btn move-btn--danger"
                      onClick={() => onDelete(s.id, day.index)}
                      title={`Delete ${s.title}. You'll see the impact first; Undo is offered after Keep`}
                      aria-label={`Delete ${s.title}`}>
                      <Trash2 size={13} aria-hidden /><span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
        {editable ? (
          <button type="button" className={`board-col-zone board-col-zone--add${foreignOver === ordered.length && dragging === null ? ' foreign-over' : ''}`}
            {...dayDropHandlers(ordered.length)}
            onClick={() => onAdd(day.index)}
            title={`Add a stop to Day ${day.index + 1}`}
            aria-label={`Add a stop to Day ${day.index + 1}`}>
            <b><InlineIcon icon={Plus} size={13} gap={3} />Add or drop a stop</b>
            <span className="small">Impact preview before saving</span>
          </button>
        ) : (
          <div className="board-col-zone" role="note">
            <span className="small">Day {day.index + 1}</span>
          </div>
        )}
      </div>

      {moveStop && (
        <Modal open title={`Move “${moveStop.title}” to…`} onClose={() => setMoveStop(null)}>
          <p className="small muted" style={{ margin: '0 0 12px' }}>It lands where the day's route says it belongs, not at the end.</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {allDays.filter(d => d.index !== day.index).map(d => {
              // Count what the column header counts: rejected stops are hidden
              // on the Board and must not inflate the day's size here (#371).
              const count = activeStopsInOrder(d).length
              return (
                <button key={d.id} type="button" className="btn btn-outline" style={{ width: '100%', justifyContent: 'flex-start' }}
                  onClick={() => { onMoveStopIn(moveStop.id, day.index, d.index, null); setMoveStop(null) }}>
                  Day {d.index + 1}{d.title ? ` · ${d.title}` : ''} · {count} stop{count === 1 ? '' : 's'}
                </button>
              )
            })}
          </div>
        </Modal>
      )}
    </div>
  )
})

function BoardFlightJourney({ journey, flight }: { journey: Journey; flight: FlightLeg | null }) {
  const timeFormat = useTimeFormat()
  const sectorIndex = journey.points.findIndex(point => point.legIn?.kind === 'air')
  if (sectorIndex < 1) return null
  const sector = journey.points[sectorIndex]
  const departure = journey.points[sectorIndex - 1].depart
  const groundMinutes = journey.points.reduce((sum, point) =>
    sum + (point.legIn?.kind !== 'air' ? point.legIn?.durationMinutes ?? 0 : 0), 0)
  const statedTimes = [flight?.departAt, flight?.arriveAt].every(time =>
    typeof time === 'string' && /^(?:\d|[01]\d|2[0-3]):[0-5]\d$/.test(time.trim()))
  return (
    <div className="board-stop board-flight stop-card kind-drive" role="group" aria-label="Flight journey">
      <div className="stop-main">
        <span className="board-stop-kicker">{modeIcon('flight', 12)}Flight</span>
        <span className="stop-title">Flight time {minutesToHM(sector.legIn!.durationMinutes)}{statedTimes ? '' : ' (estimated)'}</span>
        <span className="board-stop-meta">{sector.legIn!.fromTitle} → {sector.title}</span>
        <span className="board-stop-meta">{formatHM(departure, timeFormat)} → {formatHM(sector.arrive, timeFormat)}{sector.arrive <= departure ? ' (+1 day)' : ''}</span>
        <span className="board-stop-meta">Ground travel {minutesToHM(groundMinutes)}</span>
        <span className="board-stop-meta">Total travel {minutesToHM(journey.driveMinutes)}</span>
        {!statedTimes && <span className="board-stop-meta">{AIR_TIME_ASSUMPTION_TEXT}</span>}
      </div>
    </div>
  )
}

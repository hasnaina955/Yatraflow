import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Check, ChevronDown, Clock3, Compass, LoaderCircle, RefreshCw } from 'lucide-react'
import { Modal } from '../../../components/ui'
import type { ItineraryDay, Trip } from '../../../data/types'
import { appRoadMeasurementEnabled } from '../../../lib/appRoadPolicy'
import { addMinutesToClock, formatInr, getAssumptions, hmToMinutes, type LegEstimate } from '../../../lib/engine'
import { DINNER_WINDOW } from '../../../lib/ridePlan'
import { durationLabel } from '../../../lib/routeIq'
import { formatHM, useTimeFormat, type TimeFormat } from '../../../lib/timefmt'
import { evaluateSmartDay, smartDayGaps, smartDayPlan, type SmartDayInput, type SmartDayPlan } from '../../../lib/smartDayPlan'
import type { SmartDayMapSnapshot } from '../journey/smartDayReuse'
import type { SmartDaySession } from '../journey/smartDaySession'
import type { CorridorSnapshot } from '../map/corridorSnapshot'
import { buildJourneyDays } from '../journey/journeyDays'
import { captureManualPicks, type UseJourneyDaysInput } from '../journey/useJourneyDays'
import { useSmartDayDiscovery } from '../journey/useSmartDayDiscovery'
import { detourDisplay } from '../map/detourRule'
import { plannedDriveBudget } from '../map/LensRailExtras'
import { type TimelineAddAvailability, timelineAddUnavailableCopy } from './timelineAddAvailability'
import type { TimelineProjectedWriter } from './useTimelineProjectedWriter'

export type SmartDayContext = Pick<UseJourneyDaysInput,
  'decisions' | 'dnaVector' | 'dnaTick' | 'slotManual' | 'netAddedRoad' | 'presence' | 'identityGeneration'> & { mapSnapshot?: SmartDayMapSnapshot | null }

interface Props {
  trip: Trip
  day: ItineraryDay
  context: SmartDayContext
  session: SmartDaySession
  legCorrections?: Record<string, LegEstimate>
  writer: TimelineProjectedWriter
  availability?: TimelineAddAvailability
  onClose: () => void
}

const reasons: Record<NonNullable<SmartDayPlan['reason']>, string> = {
  'poor-fit': 'The extra driving or tight finish would leave little time to enjoy these stops.',
  'no-options': 'No new places match the openings in this day.',
  'no-placement': 'The route has no suitable place for another stop.',
  'invalid-day': 'This day has changed. Reopen it to plan again.',
  invalid: 'There is too little route information to check these stops.',
  'unknown-detour': 'We could not estimate the drive to these places.',
  'detour-budget': 'These detours take more time than this day allows.',
  'day-end': 'These stops would push the day past your finish time.',
  rest: 'These stops leave too little rest before the next day.',
  'drive-limit': 'These stops would add too much driving.',
  route: 'These stops would disrupt your route.',
  hours: 'The visits would fall outside reported opening hours.',
  window: 'These stops miss the available time window.',
  commitment: 'These stops would get in the way of a fixed time.',
  flight: 'These stops leave too little time for a flight.',
  density: 'This day is already full for your travel pace.',
  budget: 'The estimated cost would exceed your trip budget.',
}

function clock(minutes: number, fmt: TimeFormat) {
  const day = Math.floor(minutes / 1440)
  return formatHM(addMinutesToClock(0, minutes), fmt) + (day > 0 ? ` (+${day}d)` : '')
}

function signed(minutes: number) {
  return (minutes > 0 ? '+' : minutes < 0 ? '−' : '') + durationLabel(Math.abs(minutes))
}

function Notice({ title, text, retry, busy }: {
  title: string; text: string; retry?: () => void; busy?: boolean
}) {
  return (
    <div className="smart-day-notice" role="status">
      {busy ? <LoaderCircle size={24} aria-hidden className="smart-day-spinner" /> : <Compass size={24} aria-hidden />}
      <strong>{title}</strong>
      <span>{text}</span>
      {retry && <button type="button" className="btn btn-outline btn-sm" onClick={retry}>
        <RefreshCw size={15} aria-hidden />Try again
      </button>}
    </div>
  )
}

// Share one projected schedule between the search quality check and the sheet.
// Each settings or route change creates a new projection. A different candidate
// pool gets a new schedule even when the trip has not changed.
function plannerForDay({ trip, day, context, legCorrections, project }: {
  trip: Trip; day: ItineraryDay; context: SmartDayContext
  legCorrections?: Record<string, LegEstimate>; project: NonNullable<TimelineProjectedWriter['projectSmartDayRows']>
}) {
  const plans = new WeakMap<CorridorSnapshot, { revision: string; input: SmartDayInput; best: SmartDayPlan }>()
  return (snapshot: CorridorSnapshot) => {
    const previous = plans.get(snapshot)
    if (previous) return previous
    const projection = buildJourneyDays({
      ...context, trip, snapshot, legCorrections, editable: true,
      manualPicksByDay: captureManualPicks(trip, snapshot, context.slotManual),
    }).byDay.get(day.index)
    if (!projection) return null
    const used = plannedDriveBudget(projection.dayStops, projection.projection.rows, projection.budgetMin, true)
    const input: SmartDayInput = {
      trip, projection: projection.projection, legCorrections, mealSlots: projection.slots,
      preview: rows => project(rows, day.index),
      plannedDetourMin: used.kind === 'empty' ? 0 : used.usedMin,
    }
    const model = { revision: projection.revision, input, best: smartDayPlan(input) }
    plans.set(snapshot, model)
    return model
  }
}

/** Discover only after the traveller opens the sheet. */
export function SmartDayPlanner({ trip, day, context, session, legCorrections, writer, availability, onClose }: Props) {
  const air = availability?.kind === 'road-unmeasured' && availability.reason === 'air-journey'
  const pending = availability?.kind === 'road-unmeasured' && availability.reason === 'pending'
  const { projectSmartDayRows } = writer
  const prepare = useMemo(() => projectSmartDayRows && availability?.kind !== 'road-unmeasured'
    ? plannerForDay({ trip, day, context, legCorrections, project: projectSmartDayRows })
    : null, [trip, day, context, legCorrections, availability?.kind, projectSmartDayRows])
  const { scan, snapshot, status, dayIndex, hits } = useSmartDayDiscovery({
    session, mapSnapshot: context.mapSnapshot, assessmentKey: prepare ? 'ready' : 'unmeasured',
    assess: result => {
      const model = result.snapshot && prepare?.(result.snapshot)
      return model ? smartDayGaps(model.input, model.best) : []
    },
    trip, legCorrections, dnaVector: context.dnaVector, identityGeneration: context.identityGeneration, enabled: !air,
  })
  const [requested, setRequested] = useState(false)
  useEffect(() => {
    if (air || pending) return
    const id = window.setTimeout(() => { setRequested(true); scan(day.index) }, 0)
    return () => window.clearTimeout(id)
  }, [air, pending, scan, day.index])

  const model = status === 'ready' && dayIndex === day.index && snapshot ? prepare?.(snapshot) : null
  const retry = () => scan(day.index, { refresh: true })
  const unavailable = timelineAddUnavailableCopy(availability)

  function content() {
    if (air) return <Notice title="Flight itinerary" text="Plan a drive day to see stops along the road." />
    if (pending) return <Notice busy title="Checking travel times" text="Waiting for the road measurement." />
    if (status === 'scanning' || !requested) return <Notice busy title="Finding places" text="Checking the route, visit times and detours." />
    if (status === 'idle') return <Notice title="Checking your day" text="Use the latest route to look for places." retry={retry} />
    if (status === 'failed') return <Notice title="Search unavailable" text="We could not reach the place providers. Check your connection." retry={retry} />
    if (status === 'quota') return <Notice title="Search paused" text="The place provider reached its daily limit. Add a known stop or reopen after the limit resets." />
    if (status === 'needs-anchor') return <Notice title="Where does the day start?" text="Pin a starting location or a stop on the map, then try again." />
    if (status === 'empty') return <Notice title="No places found nearby" text="Try another day or add a stop you already know." retry={retry} />
    if (!model) return (
      <>
        <Notice title="Route needed" text={unavailable ?? 'Reopen this day when your route is available.'} />
        {hits.length > 0 && <details className="smart-day-math">
          <summary>Nearby places · Times unchecked<ChevronDown size={16} aria-hidden /></summary>
          {hits.slice(0, 4).map(hit => <p key={hit.id}>{hit.name}</p>)}
        </details>}
      </>
    )
    return <SmartDayReview key={model.revision} input={model.input} best={model.best} writer={writer} onClose={onClose} />
  }

  return createPortal(
    <Modal open onClose={onClose} title={`Day ${day.index + 1} · Plan my day`} initialFocus=".smart-day">
      <div className="smart-day" tabIndex={-1}>{content()}</div>
    </Modal>, document.body,
  )
}

function SmartDayReview({ input, best, writer, onClose }: {
  input: SmartDayInput; best: SmartDayPlan; writer: TimelineProjectedWriter; onClose: () => void
}) {
  const fmt = useTimeFormat()
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => pending.current?.abort(), [])
  const [other, setOther] = useState(false)
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set())
  const [removedOther, setRemovedOther] = useState<ReadonlySet<string>>(() => new Set())
  const [refused, setRefused] = useState(false)
  const alternative = useMemo(() => other
    ? smartDayPlan({ ...input, excludeKeys: new Set(best.picks.map(p => p.row.key)) })
    : null, [input, best, other])
  const plan = alternative?.picks.length ? alternative : best
  const showOther = plan !== best
  const omitted = showOther ? removedOther : removed
  // A shorter route can move lunch before the restaurant opens.
  // Keep the exact reviewed order for the writer and recompute all clocks.
  const current = useMemo(() => {
    if (!omitted.size) return plan
    return evaluateSmartDay(input, plan.picks.filter(p => !omitted.has(p.row.key)).map(p => p.sourceRow ?? p.row))
  }, [input, plan, omitted])
  const assumptions = getAssumptions(input.trip)
  const dinnerNote = DINNER_WINDOW[0] + assumptions.bufferMinutesPerStop >= hmToMinutes(assumptions.dayEnd) &&
    (input.mealSlots?.some(s => s.key === 'dinner' && s.state !== 'filled') ||
      input.projection.rows.some(r => r.slotKey === 'dinner' && r.actions.add))
    ? `Dinner starts at ${clock(DINNER_WINDOW[0], fmt)}. The meal and its buffer cannot fit before the ${formatHM(assumptions.dayEnd, fmt)} finish.`
    : ''
  if (!plan.picks.length) {
    const reason = reasons[plan.reason ?? 'no-options']
    return <Notice title="Leave this time open" text={dinnerNote ? `${reason} ${dinnerNote}` : reason} />
  }
  const { fit, preview, picks } = current
  const active = new Map(picks.map(p => [p.row.key, p]))
  const none = omitted.size === plan.picks.length
  const unverified = new Set(fit?.unverifiedHours)
  const canPreview = !!writer.addSmartDay && !!fit && !!preview && !writer.busy && !writer.unresolved && !none
  const more = input.projection.rows.some(r => r.actions.add && !r.stopId && !best.picks.some(p => r.key === p.row.key))
  const display = [...plan.picks].sort((a, b) => a.arrivalMin - b.arrivalMin)
  const sources = { google: 'Google Maps', mappls: 'Mappls', 'open-meteo': 'Open-Meteo', wikipedia: 'Wikipedia', osm: 'OpenStreetMap' }
  const provider = [...new Set(display.flatMap(p => p.row.source ? [sources[p.row.source]] : []))].join(' · ')
  const visits = picks.reduce((n, pick) => n + pick.stop.visitMinutes, 0)
  const buffers = picks.length * assumptions.bufferMinutesPerStop
  const otherTime = fit ? fit.addedMinutes - visits - buffers - fit.addedDriveMinutes : 0

  function toggle(key: string) {
    setRefused(false)
    const update = showOther ? setRemovedOther : setRemoved
    update(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function stage() {
    if (!canPreview || !preview || !writer.addSmartDay) return
    setRefused(false)
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    const staged = await writer.addSmartDay(picks.map(p => p.row), input.projection.dayIndex, preview, request.signal)
    pending.current = null
    // Staging can mount Impact and tear down this sheet before the promise
    // resolves. Clear the selected day or discarding Impact restarts discovery.
    if (staged) onClose()
    else if (!request.signal.aborted) setRefused(true)
  }

  return (
    <>
      <div className="smart-day-head">
        <span><Compass size={16} aria-hidden />Suggested stops</span>
        {more && <button className="smart-day-more" type="button" disabled={writer.busy}
          onClick={() => { setOther(!other); setRefused(false) }}>
          <RefreshCw size={14} aria-hidden />{other ? 'First picks' : 'Other ideas'}
        </button>}
      </div>
      {alternative && !alternative.picks.length && <p role="status">These are the only picks that fit.</p>}
      <div className="smart-day-picks">
        {display.map(({ row, stop, reason }) => {
          const detour = detourDisplay(row.detourMin)
          const chosen = !omitted.has(row.key)
          const live = active.get(row.key)
          return (
            <label className="smart-day-pick" key={row.key}>
              <input className="sr-only" type="checkbox" checked={chosen} disabled={writer.busy}
                onChange={() => toggle(row.key)} aria-label={stop.title} />
              <span className="smart-day-check" aria-hidden>{chosen && <Check size={14} strokeWidth={3} />}</span>
              <span className="smart-day-place">
                <b>{stop.title}</b>
                <span>{durationLabel(stop.visitMinutes)} visit{detour.kind === 'extra'
                  ? ` · ${durationLabel(detour.minutes)} detour` : detour.kind === 'on-route' ? ' · On route' : ''}</span>
                <span className="smart-day-why">{reason}{live && unverified.has(live.stop.id) && ' · Check hours'}</span>
              </span>
              {live && <span className="smart-day-clock">{clock(live.arrivalMin, fmt)}</span>}
            </label>
          )
        })}
      </div>
      <div aria-live="polite">
        {none ? <p>Select at least one stop.</p>
          : !fit ? <p>{reasons[current.reason ?? 'invalid']}</p>
            : <>
              <div className="smart-day-summary">
                <span>{appRoadMeasurementEnabled() ? 'Added time' : 'Est. added time'}<b>{signed(fit.addedMinutes)}</b></span>
                <span>Est. finish<b>{clock(fit.endMin, fmt)}</b></span>
                <span>{appRoadMeasurementEnabled() ? 'Time left' : 'Est. time left'}<b>{durationLabel(fit.slackMinutes)}</b></span>
              </div>
              <details className="smart-day-math">
                <summary><Clock3 size={15} aria-hidden />How this fits<ChevronDown size={16} aria-hidden /></summary>
                <dl>
                  <div><dt>Visits</dt><dd>{signed(visits)}</dd></div>
                  <div><dt>Stop buffers</dt><dd>{signed(buffers)}</dd></div>
                  <div><dt>Driving in the preview</dt><dd>{signed(fit.addedDriveMinutes)}</dd></div>
                  {otherTime !== 0 && <div><dt>Other schedule changes</dt><dd>{signed(otherTime)}</dd></div>}
                  <div><dt>Group trip estimate</dt><dd>{formatInr(fit.totalCostInr)}</dd></div>
                </dl>
                {fit.reservedMinutes > 0 && <p>Time left excludes {durationLabel(fit.reservedMinutes)} for detours beyond the drive in the preview.</p>}
                {dinnerNote && <p>{dinnerNote}</p>}
                <p>Finish includes the last visit and its buffer. {appRoadMeasurementEnabled() ? 'Drive times can change when the new route is measured.' : 'Drive times are straight-line estimates, not road measurements.'} Meals and unlisted fees may cost extra.</p>
              </details>
            </>}
        {provider && <p>Places from {provider}</p>}
        {(refused || writer.unresolved) && <p className="err-text" role="alert">{writer.error || writer.terminal || 'The route or a place changed. Close this plan and try again.'}</p>}
      </div>
      <div className="smart-day-footer">
        <button type="button" className="btn btn-primary" onClick={stage} disabled={!canPreview}>
          {writer.busy ? 'Checking stops…' : 'Preview changes'}<ArrowRight size={17} aria-hidden />
        </button>
        <span>Nothing changes until you keep the plan.</span>
      </div>
    </>
  )
}

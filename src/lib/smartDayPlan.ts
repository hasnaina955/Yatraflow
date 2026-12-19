// Search the existing day's journey rows. Reuse the writer for the actual
// stop order, visit length and road evidence, and the schedule for feasibility.
// This module neither discovers places nor writes to the itinerary.
import type { ItineraryStop, Trip } from '../data/types'
import type { DaySlot } from './daySlots'
import { dayDetourBudgetForDay } from './detourBudget'
import { addMinutesToClock, buildJourney, computeCategoryBias, getAssumptions, hmToMinutes } from './engine'
import { visitDateForDay } from './hoursContext'
import { scheduledOpeningVerdict } from './hours'
import type { LegCorrections } from './impact'
import type { JourneyProjection, JourneyRow } from './journeyProjection'
import { isAlreadyAdded, isSameEntity, placeIdentity } from './placeIdentity'
import { calibratedQuality, hasCoords } from './providers/hits'
import { BREAKFAST_WINDOW, DINNER_WINDOW, LUNCH_WINDOW, isSightCategory } from './ridePlan'
import { prepareSmartDayFit, type SmartDayFitReason, type SmartDayFitResult } from './smartDayFit'

export interface SmartDayPreview {
  proposedTrip: Trip
  /** IDs follow the rows sent to preview, even if the road order differs. */
  stopIds: readonly string[]
}

export interface SmartDayInput {
  trip: Trip
  projection: JourneyProjection
  preview: (rows: readonly JourneyRow[]) => SmartDayPreview | null
  legCorrections?: LegCorrections
  plannedDetourMin?: number | null
  mealSlots?: readonly DaySlot[]
  excludeKeys?: ReadonlySet<string>
}

export interface SmartDayPick {
  row: JourneyRow
  /** Original provider evidence when the writer needs a specific shift. */
  sourceRow?: JourneyRow
  stop: ItineraryStop
  arrivalMin: number
  reason: string
}

type Fit = Extract<SmartDayFitResult, { ok: true }>
type Refusal = SmartDayFitReason | 'poor-fit' | 'no-options' | 'no-placement' | 'invalid-day'
export type SmartDayPlan =
  | { picks: SmartDayPick[]; fit: Fit; preview: SmartDayPreview; reason: null }
  | { picks: SmartDayPick[]; fit: null; preview: null; reason: Refusal }

function refused(reason: Refusal): SmartDayPlan {
  return { picks: [], fit: null, preview: null, reason }
}

// Bound writer previews on a phone, including any final shift correction.
// Prefer strong singles and pairs, then try other affordable combinations.
const POOL_LIMIT = 8
const PICK_LIMIT = 3
const MAX_TRIALS = 27

function meal(row: JourneyRow) {
  return row.slotKey === 'breakfast' || row.slotKey === 'lunch' || row.slotKey === 'dinner'
}

function relevant(row: JourneyRow, projection: JourneyProjection): boolean {
  if (row.tripId !== projection.tripId || row.dayId !== projection.dayId ||
    row.dayIndex !== projection.dayIndex || row.stopId != null || row.vote ||
    !row.actions.add || !row.actions.preview || row.freshness === 'stale') return false
  const { hit, slotKey, slotRef } = row
  if (!hasCoords(hit) || Math.abs(hit.latitude) > 90 || Math.abs(hit.longitude) > 180 ||
    !hit.name?.trim() || hit.isPopulatedPlace || hit.kind !== 'poi') return false
  // Leave poor venues for manual review. The threshold is the calibrated
  // average, so a few bad reviews alone cannot disqualify a venue.
  if (quality(row) <= 3) return false
  if (slotKey != null || slotRef != null) {
    if (!slotRef || slotRef.key !== slotKey || slotRef.tripId !== projection.tripId ||
      slotRef.dayId !== projection.dayId) return false
  }
  // Map also offers a town as a meal anchor and transport hubs as fuel
  // alternatives. Only propose a named venue for a timed meal, or a sight.
  if (meal(row)) return row.purpose === 'meal' && (hit.category === 'food' || hit.category === 'cafe')
  return isSightCategory(hit.category) && hit.category !== 'travel' &&
    (slotKey === 'stretch' || (slotKey == null && row.purpose === 'sight'))
}

function family(row: JourneyRow): string {
  return row.hit.family ?? row.hit.category ?? ''
}

function compatible(rows: readonly JourneyRow[], row: JourneyRow): boolean {
  return !rows.some(other => (row.slotKey != null && row.slotKey === other.slotKey) ||
    other.key === row.key || isSameEntity(other.hit, row.hit))
}

/** Use Map's review threshold and calibration. Unrated venues start at the neutral prior. */
function quality({ hit }: JourneyRow): number {
  if (!Number.isSafeInteger(hit.ratingCount) || (hit.ratingCount ?? 0) < 10) return 4
  return calibratedQuality(hit) ?? 4
}

function why(row: JourneyRow, hoursKnown: boolean): string {
  if (meal(row)) return `Fits the ${row.slotKey} window`
  if (row.origin === 'manual') return 'From your own picks'
  if (quality(row) >= 4.25) return `${row.hit.rating?.toFixed(1)} from ${row.hit.ratingCount} reviews`
  if (hoursKnown) return 'Open during your visit'
  if (row.hit.nearestCity) return `Near ${row.hit.nearestCity}`
  return row.slotKey === 'stretch' ? 'A scenic break' : 'Fits the day’s schedule'
}

function prepare(input: SmartDayInput) {
  const { trip, projection, preview, legCorrections, plannedDetourMin, excludeKeys } = input
  const { dayIndex, dayId } = projection
  const day = trip.days.find(d => d.index === dayIndex)
  if (!day || !dayId || dayId !== day.id || projection.tripId !== trip.id) return null
  const presence = placeIdentity(trip)
  const excluded = projection.rows.filter(row => row.vote || excludeKeys?.has(row.key))
  const rejected = day.stops.filter(stop => stop.status === 'rejected')
  const candidates = projection.rows.filter(row =>
    relevant(row, projection) && !isAlreadyAdded(row.hit, presence) &&
    !excluded.some(skip => isSameEntity(skip.hit, row.hit)) &&
    !rejected.some(stop => isSameEntity(stop, row.hit)))
  let check: ReturnType<typeof prepareSmartDayFit> | undefined

  function evaluate(rows: readonly JourneyRow[]): SmartDayPlan {
    if (!rows.length || rows.length > PICK_LIMIT || rows.some((row, i) =>
      !candidates.includes(row) || !compatible(rows.slice(0, i), row))) return refused('no-options')
    const result = preview(rows)
    if (!result || result.stopIds.length !== rows.length) return refused('no-placement')
    check ??= prepareSmartDayFit({ trip, dayIndex, legCorrections, plannedDetourMin })
    const fit = check({
      proposedTrip: result.proposedTrip,
      picks: rows.map(({ hit, windowMin, detourMin }, i) => ({ hit, windowMin, detourMin, stopId: result.stopIds[i] })),
    })
    if (!fit.ok) return refused(fit.reason)
    const proposed = result.proposedTrip.days.find(d => d.id === dayId)
    const picks: SmartDayPick[] = []
    for (const [i, row] of rows.entries()) {
      const id = result.stopIds[i]
      const stop = proposed?.stops.find(s => s.id === id)
      const arrivalMin = fit.arrivals.get(id)
      if (!stop || arrivalMin == null) return refused('no-placement')
      picks.push({ row, stop, arrivalMin, reason: why(row, !fit.unverifiedHours.includes(id)) })
    }
    return { picks, fit, preview: result, reason: null }
  }
  return { candidates, evaluate }
}

/** Recheck precisely the retained rows, without substituting another place.
 * If you remove a sight, lunch can move before its window. */
export function evaluateSmartDay(input: SmartDayInput, rows: readonly JourneyRow[]): SmartDayPlan {
  return withVisitHours(input, prepare(input)?.evaluate(rows) ?? refused('invalid-day'))
}

interface Option {
  row: JourneyRow
  value: number
  rank: number
}

function options(trip: Trip, rows: JourneyRow[]): Option[] {
  const bias = computeCategoryBias(trip)
  const ranked = rows.map(row => {
    // The shared projection already orders candidates by engine preference.
    // Keep that order on ties and preserve manual picks when they fit.
    const category = row.hit.category ?? ''
    const reviews = Math.min(4, (quality(row) - 4) * 8)
    const value = 10 + (bias[category] ?? 0) + reviews +
      (row.origin === 'manual' ? 4 : 0) + (meal(row) ? 5 : 0)
    const rank = value - (row.detourMin ?? Infinity) / 4
    return { row, value, rank }
  }).sort((a, b) => b.rank - a.rank)

  // Reserve a first look for different activities and meal windows, so one
  // popular category cannot fill every trial. Keep backups for closed venues.
  const counts = new Map<string, number>()
  const rounds: Option[][] = []
  for (const option of ranked) {
    const key = option.row.slotKey ?? family(option.row)
    const count = counts.get(key) ?? 0
    if (!rounds[count]) rounds[count] = []
    rounds[count].push(option)
    counts.set(key, count + 1)
  }
  return rounds.flat()
}

/** Compare complete schedules. A useful extra stop can win, but forcing a
 * second similar attraction or spending the last free minutes need not.
 * The reported detour and the engine's extra driving describe the same
 * journey, so use the larger cost once, never their sum. */
function utility(choices: Option[], fit: Fit): number {
  const activities = choices.filter(o => !meal(o.row))
  const repeats = activities.length - new Set(activities.map(o => family(o.row))).size
  const score = choices.reduce((sum, option) => sum + option.value, 0)
  const hoursKnown = choices.length - fit.unverifiedHours.length
  return score + 2 * hoursKnown - 14 * repeats -
    Math.max(fit.addedDriveMinutes, fit.detourMinutes) / 4 - Math.max(0, 30 - fit.slackMinutes) / 3
}

/** Ask for a missing kind of stop only after the writer has placed the
 * candidates and the schedule has checked them together. A closed restaurant
 * or a duplicate sight cannot fill a gap. */
export function smartDayGaps(input: SmartDayInput, plan = smartDayPlan(input)): ('sight' | 'meal')[] {
  const { trip, projection, legCorrections, plannedDetourMin = 0 } = input
  const day = trip.days.find(d => d.index === projection.dayIndex)
  if (!day || day.id !== projection.dayId || trip.id !== projection.tripId ||
      plannedDetourMin == null || plannedDetourMin > dayDetourBudgetForDay(trip, day.index)) return []
  const journey = buildJourney(trip, day, legCorrections)
  const active = journey.points.filter(p => (!p.synthesized || p.kind !== 'start') && !p.stop.id.startsWith('journey_air_'))
  const capacity = Math.min(6 - active.length, trip.travelStyle === 'relaxed' ? 2 : PICK_LIMIT)
  const start = hmToMinutes(journey.startTime) + (journey.startDayOffset ?? 0) * 1440
  const assumptions = getAssumptions(trip)
  const finish = hmToMinutes(assumptions.dayEnd)
  const room = finish - start - journey.driveMinutes - journey.dwellMinutes
  if (capacity < 1 || room <= assumptions.bufferMinutesPerStop) return []

  const meals = plan.picks.filter(p => meal(p.row))
  const sights = plan.picks.length - meals.length
  const openMeal = input.mealSlots
    ? input.mealSlots.some(slot => slot.kind === 'meal' && slot.state !== 'filled' && !slot.vote &&
      slot.windowMin && start <= slot.windowMin[1] && slot.windowMin[0] + assumptions.bufferMinutesPerStop < finish)
    : [BREAKFAST_WINDOW, LUNCH_WINDOW, DINNER_WINDOW].some(([from, until]) =>
      start <= until && from + assumptions.bufferMinutesPerStop < finish)
  const gaps: ('sight' | 'meal')[] = []
  if (sights < Math.min(2, capacity - meals.length)) gaps.push('sight')
  if (openMeal && !meals.length) gaps.push('meal')
  return gaps
}

export function smartDayPlan(input: SmartDayInput): SmartDayPlan {
  return withVisitHours(input, selectPlan(input))
}

// Providers with multiple shifts also expose the first shift as simple
// clocks. Keep the matching shift for older readers. The writer also keeps
// the full schedule so a later date change can select a different shift.
function withVisitHours(input: SmartDayInput, plan: SmartDayPlan): SmartDayPlan {
  if (!plan.fit || !plan.picks.some(p => p.row.hit.hours)) return plan
  const date = visitDateForDay(input.trip.startDate, input.projection.dayIndex)
  const rows = plan.picks.map(({ row, arrivalMin, stop }) => {
    const hit = row.hit
    if (!hit.hours) return row
    let corrected = row
    scheduledOpeningVerdict(hit.hours, date, arrivalMin, stop.visitMinutes, interval => {
      const { startMin, endMin } = interval
      if (endMin == null || endMin - startMin >= 1440) return
      const openTime = addMinutesToClock(0, startMin)
      const closeTime = addMinutesToClock(0, endMin)
      if (hit.openTime !== openTime || hit.closeTime !== closeTime) {
        corrected = { ...row, hit: { ...hit, openTime, closeTime } }
      }
    })
    return corrected
  })
  if (rows.every((r, i) => r === plan.picks[i].row)) return plan
  const preview = input.preview(rows)
  if (!preview || preview.stopIds.length !== rows.length) return refused('no-placement')
  const day = preview.proposedTrip.days.find(d => d.id === input.projection.dayId)
  const picks: SmartDayPick[] = []
  for (const [i, row] of rows.entries()) {
    const previous = plan.picks[i]
    const stop = day?.stops.find(s => s.id === preview.stopIds[i])
    if (!stop || stop.id !== previous.stop.id || stop.orderInDay !== previous.stop.orderInDay ||
        stop.visitMinutes !== previous.stop.visitMinutes) return refused('no-placement')
    picks.push({ ...previous, sourceRow: previous.row, stop, row })
  }
  return { ...plan, picks, preview }
}

function selectPlan(input: SmartDayInput): SmartDayPlan {
  const search = prepare(input)
  if (!search) return refused('invalid-day')
  if (!search.candidates.length) return refused('no-options')
  // Never spend the bounded trial pool on a visit that cannot fit even alone.
  const { trip, projection, plannedDetourMin = 0 } = input
  const known = search.candidates.filter(r => r.detourMin != null && Number.isFinite(r.detourMin) && r.detourMin >= 0)
  if (!known.length || plannedDetourMin == null || !Number.isFinite(plannedDetourMin) ||
    plannedDetourMin < 0) return refused('unknown-detour')
  const budget = dayDetourBudgetForDay(trip, projection.dayIndex)
  const ranked = options(trip, known.filter(r => plannedDetourMin + (r.detourMin ?? Infinity) <= budget))
  const pool = ranked.slice(0, POOL_LIMIT)
  if (!pool.length) return refused('detour-budget')
  const maxPicks = input.trip.travelStyle === 'relaxed' ? 2 : PICK_LIMIT
  const trialLimit = MAX_TRIALS - Number(ranked.some(o => o.row.hit.hours))
  let best: SmartDayPlan = refused('no-options')
  // An empty gap scores zero. A barely feasible diversion must
  // still offer enough value to justify its drive and loss of free time.
  let bestScore = 0
  let trials = 0
  let seeds: Option[][] = [[]]
  for (let size = 1; size <= maxPicks && seeds.length; size++) {
    const seen = new Set<string>()
    const successes: { choices: Option[]; score: number }[] = []
    // Leave room to extend the best pair with each remaining option. If
    // there is no feasible pair yet, spend those trials looking for one.
    const extensions = size === 2 && maxPicks === 3 ? Math.max(0, pool.length - 2) : 0
    extend: for (const seed of seeds) {
      // Try all options as extensions. A place that was closed on its own
      // can open in time after an earlier visit shifts its arrival.
      for (const next of pool) {
        if (trials >= trialLimit - (successes.length ? extensions : 0)) break extend
        if (!compatible(seed.map(o => o.row), next.row)) continue
        const choices = pool.filter(o => seed.includes(o) || o === next)
        if (choices.reduce((sum, o) => sum + (o.row.detourMin ?? Infinity), plannedDetourMin) > budget) continue
        const key = choices.map(o => pool.indexOf(o)).join(',')
        if (seen.has(key)) continue
        seen.add(key)
        trials++
        const proposal = search.evaluate(choices.map(o => o.row))
        if (!proposal.fit) {
          if (best.reason === 'no-options' || best.reason === 'no-placement') best = proposal
          continue
        }
        const score = utility(choices, proposal.fit)
        successes.push({ choices, score })
        if (score <= 0 && !best.fit) best = refused('poor-fit')
        if (score > bestScore) {
          bestScore = score
          best = proposal
        }
      }
    }
    seeds = successes.sort((a, b) => b.score - a.score).map(s => s.choices)
  }
  if (!best.fit) {
    // An affordable backup may lie beyond the first eight. Keep the
    // original work limit even if a low-value single seeded a pair.
    for (const backup of ranked.slice(POOL_LIMIT, POOL_LIMIT + trialLimit - trials)) {
      const proposal = search.evaluate([backup.row])
      if (!proposal.fit) continue
      if (utility([backup], proposal.fit) > 0) return proposal
      best = refused('poor-fit')
    }
  }
  return best
}

import type { Trip } from '../../../data/types'
import { computeImpact, type LegCorrections } from '../../../lib/impact'
import { fixIsOffered, type FixChangeSet } from '../../../lib/mapLensContracts'
import { applyFixChangeSet, verifyFixSet, warningRefs } from './fixLens'
import type { WriterPlannedItem } from './mapWriterActions'

/** A fix can outlive the warning it was drawn for. Check the actual draft. */
export function checkedFixDay(trip: Trip, set: FixChangeSet, legs?: LegCorrections) {
  const current = warningRefs(trip, set.dayIndex, legs)
  if (!current.some(ref => ref.code === set.target.code && ref.stopId === set.target.stopId)) return null
  const checked = verifyFixSet(trip, set, legs)
  if (!fixIsOffered(checked)) return null
  return applyFixChangeSet(trip, checked)?.days.find(day => day.index === set.dayIndex) ?? null
}

/** Bind the preview's edits to the writer's stop. Never copy a preview trip. */
function bindFix(set: FixChangeSet, previewId: string, id: string): FixChangeSet {
  const bind = (key: string) => key === previewId ? id : key
  return {
    ...set,
    target: { ...set.target, stopId: set.target.stopId == null ? null : bind(set.target.stopId) },
    changes: set.changes.map(change => {
      if (change.kind === 'shift-start') return change
      if (change.kind === 'swap') return { ...change, stopId: bind(change.stopId), withStopId: bind(change.withStopId) }
      return { ...change, stopId: bind(change.stopId) }
    }),
    verification: { kind: 'unverified' },
  }
}

export function addWithFix(set: FixChangeSet, previewId: string, legs?: LegCorrections) {
  return (_base: Trip, proposal: Trip, planned: readonly WriterPlannedItem[]): string | null => {
    const item = planned[0]
    const unavailable = 'The plan changed. Check this place again before adding it.'
    if (planned.length !== 1 || item.dayIndex !== set.dayIndex) return unavailable
    const id = item.plan.stop.id
    const bound = bindFix(set, previewId, id)
    // An acknowledgement checks the full content of this new stop, except for its order.
    if (bound.changes.some(c => (c.kind === 'remove' || c.kind === 'set-visit') && c.stopId === id)) return unavailable
    const day = checkedFixDay(proposal, bound, legs)
    const target = proposal.days.find(entry => entry.id === item.dayId)
    if (!day || !target || day.id !== target.id || !day.stops.some(stop => stop.id === id)) return unavailable
    target.stops = day.stops
    target.startTime = day.startTime
    return null
  }
}

/** Check the combined itinerary with the same road times as the Keep preview. */
export function batchReview(legs?: LegCorrections) {
  return (base: Trip, proposal: Trip, planned: readonly WriterPlannedItem[]): string | null => {
    const impact = computeImpact(base, proposal, 'add', planned[0].dayIndex, legs)
    const severe = impact.newWarnings.find(warning => warning.severity === 'high' || warning.code === 'commitment')
    const hours = impact.newWarnings.find(warning => warning.code === 'hours')
    const reason = severe?.detail
      || impact.commitmentConflicts.find(issue => !impact.existingCommitmentConflicts.includes(issue))
      || hours?.title
      || impact.openingHoursIssues.find(issue => !impact.existingOpeningHoursIssues.includes(issue))
    return reason ? `No stops added. ${reason} Try one stop at a time.` : null
  }
}

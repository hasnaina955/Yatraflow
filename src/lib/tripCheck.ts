// ============ Trip Check — the drawer's five fixed checks ============
// The drawer has no free-text input and calls no external provider. Each
// intent maps to one local rule in lib/ai.ts, so the drawer and the companion
// router share one body of trip analysis and can never drift apart.
import type { Trip } from '../data/types'
import type { LegEstimate } from './engine'
import { answerForIntent, hasPlannedStops, type AiReply } from './ai'
import type { CompanionIntent } from './jevTaxonomy'

/** The five checks the drawer offers. No other intent is exposed. */
export type TripCheckIntent = 'risks' | 'rain' | 'cheaper' | 'tiring' | 'airport'

/** `{ status: 'empty' }` says the trip has no stops for any check. */
export type TripCheckResult =
  | { status: 'empty' }
  | { status: 'ready'; reply: AiReply }

const INTENT_TO_COMPANION: Record<TripCheckIntent, CompanionIntent> = {
  risks: 'risks',
  rain: 'rain',
  cheaper: 'cheaper',
  tiring: 'tiring',
  airport: 'airport',
}

/**
 * Run one check for the drawer. The trip's planned stops gate every intent:
 * a trip without any returns `{ status: 'empty' }`. Unexpected errors
 * propagate, so the drawer shows a failure that stays separate from empty.
 */
export function runTripCheck(
  trip: Trip,
  intent: TripCheckIntent,
  legCorrections?: Record<string, LegEstimate>,
): TripCheckResult {
  if (!hasPlannedStops(trip)) return { status: 'empty' }
  return { status: 'ready', reply: answerForIntent(trip, INTENT_TO_COMPANION[intent], '', legCorrections) }
}

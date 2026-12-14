// ============ Trip-cost calculator → trip-creation hand-off ============
// The static destination calculators (public/<slug>/calculator/) price a trip
// on their own page and then send the visitor into the app with one link:
//
//   /new?ref=calculator&calc=goa&dest=Goa&days=4&people=4&mode=train&stay=comfort&budget=18500
//
// That query is the whole contract. A signed-out visitor is diverted to
// sign-up first (App.tsx's CalcPrefillGate), so the query cannot survive the
// trip through the auth page — this module turns it into one pending row in
// sessionStorage, which Auth reads for its banner and CreateTrip reads to
// pre-fill the form. Same shape and the same degradation rules as the Plan
// Bench hand-off in lib/planBench.ts: a pure parser the node-env tests assert
// on, guarded storage wrappers, and no invented value ever.
//
// Read-and-NOT-clear on purpose: Auth reads the row first (for the banner) and
// CreateTrip reads it again (for the form). Clearing on the first read would
// break the second, so the 30-minute TTL is what retires it.

import { canonicalPlaceName, hasCoords, placeDisplayKind, type PlaceHit } from './providers/hits'
export * from './calcPrefillCore'

// ---- The stated destination is a name, not a pin ----
// The arrival names a place, and the form resolves it through the same search the
// destination box uses. The steps that touch the network live in CreateTrip. The
// decisions live here, where the node tests can pin them.

/** A place name as a person reads it: case, accents and spacing aside. */
function placeKey(v: string): string {
  return v.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** The search hit that answers a calculator's destination name, or null. Only a
 *  place answers, never a point of interest, and only a hit whose own name is the
 *  stated destination. A longer name such as Goa Velha is a different place.
 *  Prefer an explicit state, then a place that names itself as its region.
 *  A Wikipedia state page keeps its article kind for ranking. */
export function calcDestHit(dest: string, hits: readonly PlaceHit[]): PlaceHit | null {
  const want = placeKey(dest)
  if (!want) return null
  const stateName = placeKey(canonicalPlaceName({ name: dest, placeType: 'state' }))
  const exact = hits.filter(h => placeDisplayKind(h) === 'place' &&
    (placeKey(h.name) === want || (h.placeType === 'state' && placeKey(canonicalPlaceName(h)) === stateName)))
  if (exact.length === 0) return null
  return exact.find(h => h.placeType === 'state')
    ?? exact.find(h => !!h.admin1 && placeKey(h.admin1) === placeKey(h.name)) ?? exact[0]
}

export function calcDestinationOptions(dest: string) {
  return {
    indiaOnly: true,
    acceptSuggestions: (hits: readonly PlaceHit[]) => calcDestHit(dest, hits) !== null,
  }
}

/** A destination with a real position, ready to become a route stop. */
export interface CalcDestStop {
  name: string
  lat: number
  lng: number
}

/** The stop a pinned hit becomes, or null when the hit has no real position. A
 *  null is the staged case: the name waits in the stop box for the traveller. */
export function calcDestStop(pinned: PlaceHit | null): CalcDestStop | null {
  if (!pinned || !hasCoords(pinned)) return null
  const name = canonicalPlaceName(pinned)
  const region = pinned.admin1 && name === pinned.name && placeKey(pinned.admin1) !== placeKey(name) ? `, ${pinned.admin1}` : ''
  return { name: `${pinned.name}${region}`, lat: pinned.latitude, lng: pinned.longitude }
}

/** Where a calculator destination stands while the form resolves it. */
export type CalcDestPhase = 'finding' | 'missing' | 'failed'

/** The stop box after an unpinned destination is staged. The name fills an empty
 *  box. Text the traveller already typed stays as it is. */
export function stageCalcDest(box: string, dest: string): string {
  return box.trim() === '' ? dest : box
}

/** The line under the stop box for a calculator destination, or null. The search
 *  in progress reads differently from a miss and from a failure. A miss or a
 *  failure shows only while the staged name is still in the box. */
export function calcDestNote(phase: CalcDestPhase, dest: string, box: string): string | null {
  if (phase === 'finding') return `Finding ${dest} on the map…`
  if (box.trim() !== dest.trim()) return null
  // The box searches only when the traveller types, so the note says how to see suggestions.
  return phase === 'missing'
    ? `Found no map place for ${dest}. Edit the name to see suggestions, or add it without a map pin.`
    : `Couldn’t pin ${dest} on the map. Edit the name to see suggestions, or add it without a map pin.`
}

/** The longest the form waits on a calculator destination before it gives up. */
export const CALC_PIN_TIMEOUT_MS = 8000

/** Where a calculator destination's pin ends: a stop, a miss, or a failure. */
export type CalcDestOutcome = { phase: 'pinned'; stop: CalcDestStop } | { phase: 'missing' | 'failed' }

/** The pin's outcome, or `failed` once `ms` passes first. The timeout is final: a
 *  result that lands later is not delivered, so the form never adds a stop after it
 *  has told the traveller the pin failed. A rejected pin is a failure too. */
export function withCalcPinTimeout(
  pending: Promise<CalcDestOutcome>,
  ms: number = CALC_PIN_TIMEOUT_MS,
): Promise<CalcDestOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<CalcDestOutcome>(resolve => {
    timer = setTimeout(() => resolve({ phase: 'failed' }), ms)
  })
  const settled = pending.catch((): CalcDestOutcome => ({ phase: 'failed' }))
  return Promise.race([settled, timeout]).finally(() => clearTimeout(timer))
}

/** What a settled calculator lookup does to the form: add the pinned stop, stage the
 *  name in the empty stop box, or drop the result. */
export type CalcDestAction =
  | { kind: 'add'; stop: CalcDestStop }
  | { kind: 'stage'; phase: 'missing' | 'failed' }
  | { kind: 'drop' }

/** The decision for a settled lookup. A lookup writes only while the traveller has
 *  not taken over the form. A route that already has stops belongs to the traveller.
 *  So does a stop box that the traveller has typed in or cleared. Then every
 *  outcome is dropped, a pinned one included. Otherwise a pin adds its stop, and a
 *  miss or a failure stages its name in the empty box. */
export function calcDestAction(
  outcome: CalcDestOutcome,
  taken: { routeHasStops: boolean; boxEdited: boolean },
): CalcDestAction {
  if (taken.routeHasStops || taken.boxEdited) return { kind: 'drop' }
  if (outcome.phase === 'pinned') return { kind: 'add', stop: outcome.stop }
  return { kind: 'stage', phase: outcome.phase }
}

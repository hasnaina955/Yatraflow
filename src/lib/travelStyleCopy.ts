import type { TravelStyle } from '../data/types'

/** Explainer copy — grounded in what the style really tunes later: halt cadence
 *  (cadenceForCrew), daily detour budget (STYLE_DELTA, relaxed +15 / packed −15
 *  around the 45-min base) and the suggestion category priors in
 *  computeCategoryBias. It does NOT price anything: the bed is the Budget
 *  preference dial's job, and the two dials are deliberately independent
 *  (see `stayKeyFor` in lib/engine.ts). Never claim more than the algorithm does. */
export const STYLE_COPY: Record<TravelStyle, string> = {
  relaxed: 'More frequent driving breaks and more time for suggested detours.',
  packed: 'Longer stretches between driving breaks and less time for detours.',
  balanced: 'Regular driving breaks and time for suggested detours.',
  adventure: 'Suggestions favour treks, trails and outdoor stops.',
  luxury: 'Uses the standard driving pace. Choose accommodation separately above.',
  budget: 'Uses the standard driving pace. Choose accommodation separately above.',
  family: 'Plan for the whole family. Groups of five or more get more frequent driving breaks.',
  spiritual: 'Suggestions favour temples and sacred sites.',
  'food-focused': 'Suggestions favour local food stops.',
  creator: 'Suggestions favour landmarks and museums.',
}

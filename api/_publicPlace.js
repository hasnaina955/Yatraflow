// ============ Public place coarsening for share handlers (#1109) ============
// Copy of src/lib/publicPlace.ts for Vercel serverless readers outside src/.
// tests/public-place.test.ts runs both implementations on the same inputs.

import knownPublicPlaces from '../src/data/knownPublicPlaces.json' with { type: 'json' }

const PIN_RE = /\b\d{6}\b/g
const STREET_PREFIX_RE = /^(?:#|no\.?\s*\d|\d)/i
const STREET_KEYWORD_RE = /\b(?:flat|apt|apartment|house|plot|door|floor|building|bldg|tower|wing|suite|road|rd|street|st|lane|ln|avenue|ave|marg|cross|main|sector|block|phase|colony|enclave|layout|extn|pin|pincode|home)\b/i
const KNOWN_PUBLIC_PLACES = new Set(knownPublicPlaces)

/** Coarsen a start place to its last non-street segment.
 *  Keep a single-part name only if it matches a known state, UT, or airport city. */
export function coarsenPublicPlace(place) {
  if (typeof place !== 'string') return ''
  let realParts = 0
  const segs = []
  for (const raw of place.split(',')) {
    const cleaned = raw.replace(PIN_RE, '').replace(/\s+/g, ' ').trim()
    if (!cleaned) continue
    if (cleaned.toLowerCase() === 'india') continue
    realParts += 1
    if (STREET_PREFIX_RE.test(cleaned)) continue
    if (STREET_KEYWORD_RE.test(cleaned)) continue
    segs.push(cleaned)
  }
  if (realParts === 0 || segs.length === 0) return ''
  const last = segs[segs.length - 1]
  if (realParts === 1) {
    return KNOWN_PUBLIC_PLACES.has(last.toLowerCase()) ? last : ''
  }
  return last
}

/** True when a stored start still looks like a raw address. Same test as the
 *  backfill guard in 20261201b. A clean, already coarsened name is not raw. */
export function looksLikeRawPlace(place) {
  if (typeof place !== 'string') return true
  return /,|\b\d{6}\b/.test(place)
    || STREET_PREFIX_RE.test(place)
    || STREET_KEYWORD_RE.test(place)
    || place.trim().toLowerCase() === 'india'
    || place.trim() === ''
}

/** Coarsen element 0 of a stored route_summary array at the public read boundary.
 *  Slot 0 is always the start, so this never removes an element: a hidden start
 *  becomes ''. A clean start is not coarsened again, because coarsening is not
 *  idempotent ('Hill Road, Munnar' gives 'Munnar', and 'Munnar' gives ''). */
export function coarsenPublicRouteSummary(route) {
  if (!Array.isArray(route)) return route
  if (route.length === 0) return []
  const first = route[0]
  if (!looksLikeRawPlace(first)) return [...route]
  return [coarsenPublicPlace(first), ...route.slice(1)]
}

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

/** Coarsen element 0 of a stored route_summary array at the public read boundary. */
export function coarsenPublicRouteSummary(route) {
  if (!Array.isArray(route)) return route
  if (route.length === 0) return []
  const rest = route.slice(1)
  const start = coarsenPublicPlace(route[0])
  return start ? [start, ...rest] : rest
}

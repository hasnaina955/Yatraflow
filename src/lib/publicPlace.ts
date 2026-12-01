// ============ Public place coarsening (#1015, #1109) ============
// Returns the last non-street place name from a start location.
// Single-part names stay visible only when they match a known place.
// Kept aligned with `public.coarsen_public_place` in
// supabase/migrations/20261201b_public_place_last_segment.sql and api/_publicPlace.js.

import knownPublicPlaces from '../data/knownPublicPlaces.json'

const PIN_RE = /\b\d{6}\b/g
const STREET_PREFIX_RE = /^(?:#|no\.?\s*\d|\d)/i
const STREET_KEYWORD_RE = /\b(?:flat|apt|apartment|house|plot|door|floor|building|bldg|tower|wing|suite|road|rd|street|st|lane|ln|avenue|ave|marg|cross|main|sector|block|phase|colony|enclave|layout|extn|pin|pincode|home)\b/i
const KNOWN_PUBLIC_PLACES = new Set(knownPublicPlaces)

/** Coarsen a start place to its last non-street segment.
 *  Keep a single-part name only if it matches a known state, UT, or airport city. */
export function coarsenPublicPlace(place: string | null | undefined): string {
  if (typeof place !== 'string') return ''
  let realParts = 0
  const segs: string[] = []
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

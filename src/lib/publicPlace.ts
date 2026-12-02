// ============ Public place coarsening (#1015, #1109) ============
// Returns the last non-street place name from a start location only when it
// matches a known Indian state, union territory, or airport city.
// Kept aligned with `public.coarsen_public_place` in
// supabase/migrations/20261201b_public_place_last_segment.sql and api/_publicPlace.js.

import knownPublicPlaces from '../data/knownPublicPlaces.json'

const PIN_RE = /\b\d{6}\b/g
const STREET_PREFIX_RE = /^(?:#|no\.?\s*\d|\d)/i
const STREET_KEYWORD_RE = /\b(?:flat|apt|apartment|house|plot|door|floor|building|bldg|tower|wing|suite|road|rd|street|st|lane|ln|avenue|ave|marg|cross|main|sector|block|phase|colony|enclave|layout|extn|pin|pincode|home)\b/i
const KNOWN_PUBLIC_PLACES = new Set(knownPublicPlaces)

/** Coarsen a start place to its last non-street segment only when it matches
 *  a known state, union territory, or airport city; otherwise return ''. */
export function coarsenPublicPlace(place: string | null | undefined): string {
  if (typeof place !== 'string') return ''
  const segs: string[] = []
  for (const raw of place.split(',')) {
    const cleaned = raw.replace(PIN_RE, '').replace(/\s+/g, ' ').trim()
    if (!cleaned) continue
    if (cleaned.toLowerCase() === 'india') continue
    if (STREET_PREFIX_RE.test(cleaned)) continue
    if (STREET_KEYWORD_RE.test(cleaned)) continue
    segs.push(cleaned)
  }
  if (segs.length === 0) return ''
  const last = segs[segs.length - 1]
  return KNOWN_PUBLIC_PLACES.has(last.toLowerCase()) ? last : ''
}

/** Return non-empty string place names from a stored routeSummary, dropping an
 *  empty start slot or non-string items while preserving destination order. */
export function visibleRoutePlaces(routeSummary: readonly unknown[] | null | undefined): string[] {
  if (!Array.isArray(routeSummary)) return []
  const places: string[] = []
  for (const item of routeSummary) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (trimmed) places.push(trimmed)
  }
  return places
}

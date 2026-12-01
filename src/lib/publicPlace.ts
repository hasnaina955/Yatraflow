// ============ Public place coarsening (#1015, #1109) ============
// Returns only the last non-street place name from a start location, or empty
// when one real part remains after dropping India and 6-digit PIN codes.
// Kept aligned with `public.coarsen_public_place` in
// supabase/migrations/20261201b_public_place_last_segment.sql and api/_publicPlace.js.

const PIN_RE = /\b\d{6}\b/g
const STREET_PREFIX_RE = /^(?:#|no\.?\s*\d|\d)/i
const STREET_KEYWORD_RE = /\b(?:flat|apt|apartment|house|plot|door|floor|building|bldg|tower|wing|suite|road|rd|street|st|lane|ln|avenue|ave|marg|cross|main|sector|block|phase|colony|enclave|layout|extn|pin|pincode|home)\b/i

/** Coarsen a start place to only its last non-street segment.
 *  Return an empty string when one real part remains after dropping India and
 *  PIN codes, because a single part can be a building or POI name. */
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
  if (realParts <= 1 || segs.length === 0) return ''
  return segs[segs.length - 1]
}

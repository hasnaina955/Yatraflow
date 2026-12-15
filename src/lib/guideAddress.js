// Shared trip workspace and public guide address rules (#1125).
// Plain ESM so both client code (src/) and Vercel functions (api/) share one
// source of truth for the two non-overlapping patterns and the slug function.

/** Strict UUID pattern for private trip workspace ids (`trips.id`). */
export const PRIVATE_TRIP_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Strict pattern for minted public guide ids (`published_itineraries.id`). */
export const PUBLIC_GUIDE_ID_RE = /^pub_[A-Za-z0-9]{1,60}$/

/** Strict pattern for public guide route segments (`/trip/<slug>-pub_<alnum>`).
 *  Cannot match a UUID because `-pub_<alnum>` never appears in a hex UUID. */
export const PUBLIC_GUIDE_ADDRESS_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*-(pub_[A-Za-z0-9]{1,60})$/

/** Search-friendly addresses for the ready-made guides that YatraFlow
 *  publishes itself: `/trip/<keyword-address>`, with no id and no year.
 *
 *  Each address names what people search for that trip (place, "itinerary",
 *  day count). The address is fixed here and does not follow the title, so a
 *  title edit never moves an indexed page. Do not edit or remove an entry
 *  after it is live. To retire an address, add the old one to
 *  `RETIRED_GUIDE_ADDRESSES` so it still finds its guide. Every other guide
 *  keeps the `/trip/<slug>-pub_<id>` address.
 *
 *  An address here can never match a private trip id (no hex UUID shape) or
 *  the `-pub_<id>` pattern (the slug alphabet has no underscore).
 *  `tests/guide-address.test.ts` pins both rules and the uniqueness. */
export const GUIDE_KEYWORD_ADDRESSES = Object.freeze({
  pub_aed09cb9e3c5: 'ladakh-itinerary-7-days',
  pub_usoazm90lrp: 'spiti-valley-itinerary-7-days',
  pub_goa2026: 'goa-itinerary-4-days',
  pub_mewar2026: 'jodhpur-kumbhalgarh-itinerary-5-days',
  pub_b7d129c4fa94: 'golden-triangle-itinerary-6-days',
  pub_meghalaya2026: 'meghalaya-itinerary-5-days',
  pub_kashmir2026: 'kashmir-itinerary-6-days',
  pub_kerala2026: 'kerala-itinerary-6-days',
  pub_coorg2026: 'coorg-mysore-itinerary-5-days',
  pub_c3a2c6d33a86: 'ooty-kodaikanal-itinerary-5-days',
  pub_a48e3708b484: 'andaman-itinerary-6-days',
  pub_90e51ae086f2: 'rann-of-kutch-itinerary-5-days',
  pub_ajmer2026: 'ajmer-sharif-itinerary-2-days',
})

/** Keyword addresses that were replaced, mapped to their guide id. A guide
 *  page at one of these addresses redirects to the current address. */
export const RETIRED_GUIDE_ADDRESSES = Object.freeze({})

const KEYWORD_ADDRESS_TO_ID = new Map([
  ...Object.entries(GUIDE_KEYWORD_ADDRESSES).map(([id, address]) => [address, id]),
  ...Object.entries(RETIRED_GUIDE_ADDRESSES),
])

/** The guide id for a keyword address (current or retired), or null. */
export function guideIdForKeywordAddress(segment) {
  if (typeof segment !== 'string') return null
  return KEYWORD_ADDRESS_TO_ID.get(segment) ?? null
}

const DEFAULT_GUIDE_SLUG = 'guide'
const GUIDE_SLUG_MAX_LEN = 60

export const WORKSPACE_TAB_SEGMENTS = [
  'overview', 'board', 'map', 'timeline', 'group', 'budget', 'share', 'settings',
  'suggestions', 'decisions',
]

const WORKSPACE_TABS = new Set(WORKSPACE_TAB_SEGMENTS)

export function isPrivateTripId(value) {
  return typeof value === 'string' && PRIVATE_TRIP_ID_RE.test(value)
}

export function isPublicGuideId(value) {
  return typeof value === 'string' && PUBLIC_GUIDE_ID_RE.test(value)
}

/** True for a `/trip/` segment that names a public guide: a keyword address
 *  or `<slug>-pub_<alnum>`. */
export function isPublicGuideAddress(value) {
  return typeof value === 'string'
    && (PUBLIC_GUIDE_ADDRESS_RE.test(value) || guideIdForKeywordAddress(value) !== null)
}

/** The guide id (`pub_<alnum>`) that a `/trip/` segment names, or null.
 *  Reads a keyword address or a `<slug>-pub_<alnum>` segment. */
export function extractGuideId(segment) {
  if (typeof segment !== 'string') return null
  const keywordId = guideIdForKeywordAddress(segment)
  if (keywordId) return keywordId
  const match = PUBLIC_GUIDE_ADDRESS_RE.exec(segment)
  return match ? match[1] : null
}

/** Build a lowercase ASCII hyphenated slug from a guide title. Falls back to
 *  `'guide'` when the title is empty or has no ASCII letters or digits. */
export function slugifyGuideTitle(title, maxLen = GUIDE_SLUG_MAX_LEN) {
  const normalized = String(title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!normalized) return DEFAULT_GUIDE_SLUG
  const limit = Math.max(1, Math.floor(maxLen))
  if (normalized.length <= limit) return normalized
  const sliced = normalized.slice(0, limit)
  const lastDash = sliced.lastIndexOf('-')
  const trimmed = lastDash >= Math.floor(limit / 2) ? sliced.slice(0, lastDash) : sliced
  return trimmed.replace(/-+$/g, '') || DEFAULT_GUIDE_SLUG
}

const STORED_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** True when a persisted publication slug is safe and canonical for `/trip/<slug>-<id>`. */
export function isValidStoredSlug(storedSlug) {
  if (typeof storedSlug !== 'string') return false
  return storedSlug.length >= 1 && storedSlug.length <= 80 && STORED_SLUG_RE.test(storedSlug)
}

/** The `/trip/` segment for a guide: its keyword address when it has one,
 *  else a title slug (or immutable stored slug) and the id as `<slug>-<pubId>`. */
export function guideSlugSegment(pubId, title, storedSlug) {
  if (typeof pubId === 'string' && Object.hasOwn(GUIDE_KEYWORD_ADDRESSES, pubId)) {
    return GUIDE_KEYWORD_ADDRESSES[pubId]
  }
  const slug = isValidStoredSlug(storedSlug) ? storedSlug : slugifyGuideTitle(title)
  return `${slug}-${pubId}`
}

/** Public route path for a published guide (`/trip/<keyword-address>` or `/trip/<slug>-pub_<alnum>`).
 *  Falls back to `/pub/<id>` only for legacy non-`pub_` test/fixture ids. */
export function guidePath(pubId, title, storedSlug) {
  if (!isPublicGuideId(pubId)) return `/pub/${encodeURIComponent(String(pubId ?? ''))}`
  return `/trip/${guideSlugSegment(pubId, title, storedSlug)}`
}

/** Private workspace route path (`/mytrips/<tripId>` or `/mytrips/<tripId>/<tab>`). */
export function workspacePath(tripId, tab) {
  const encoded = encodeURIComponent(String(tripId ?? ''))
  return tab ? `/mytrips/${encoded}/${tab}` : `/mytrips/${encoded}`
}

/** Redirect target for a legacy `/trip/<uuid>[/<tab>]` URL, or null otherwise. */
export function legacyTripRedirectPath(pathname, search = '') {
  if (typeof pathname !== 'string') return null
  const parts = pathname.split('/').filter(Boolean)
  if (parts[0] !== 'trip' || !parts[1] || !isPrivateTripId(parts[1])) return null
  if (parts.length === 2) return `/mytrips/${parts[1]}${search}`
  // The retired tab names land on Group in one step. TripWorkspace also heals
  // them on mount, but this redirect is computed from the route before that runs.
  const tab = parts[2] === 'suggestions' || parts[2] === 'decisions' ? 'group' : parts[2]
  if (parts.length === 3 && WORKSPACE_TABS.has(parts[2])) return `/mytrips/${parts[1]}/${tab}${search}`
  return null
}

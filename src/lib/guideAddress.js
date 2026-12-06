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

export function isPublicGuideAddress(value) {
  return typeof value === 'string' && PUBLIC_GUIDE_ADDRESS_RE.test(value)
}

/** Extract `pub_<alnum>` from a `/trip/<slug>-pub_<alnum>` segment, or null. */
export function extractGuideId(segment) {
  if (typeof segment !== 'string') return null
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

/** Combine a guide title slug (or immutable stored slug) and publication id into `<slug>-<pubId>`. */
export function guideSlugSegment(pubId, title, storedSlug) {
  const slug = isValidStoredSlug(storedSlug) ? storedSlug : slugifyGuideTitle(title)
  return `${slug}-${pubId}`
}

/** Public route path for a published guide (`/trip/<slug>-pub_<alnum>`).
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

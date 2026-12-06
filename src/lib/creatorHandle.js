// Shared creator handle normalization, validation, reserved-name rules, and
// URL helpers. Plain JS so serverless functions (`api/_c.js`, `api/_sitemap.js`)
// and client modules share one single source of truth.

export const BRAND_CREATOR_ID = '2964a92e-d3cb-41a1-94b6-70459df089b1'

export const CREATOR_HANDLE_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

export const RESERVED_CREATOR_HANDLES = new Set([
  'admin', 'api', 'app', 'about', 'auth', 'blog', 'c', 'creator',
  'creators', 'created', 'dmca', 'explore', 'faq', 'for-creators',
  'guide', 'guides', 'help', 'how-it-works', 'i', 'index', 'invite',
  'itineraries', 'itinerary', 'join', 'login', 'logout', 'mappls', 'me',
  'mytrips', 'new', 'official', 'privacy', 'profile', 'pub', 'purchases',
  'rankings', 'robots', 'root', 'settings', 'share', 'signup', 'sitemap',
  'staff', 'support', 'system', 'terms', 'trip', 'trips', 'updates',
  'user', 'users', 'www', 'yatraflow',
])

/** Normalize a candidate creator handle; returns null if missing or malformed. */
export function normalizeCreatorHandle(raw) {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().replace(/^@+/, '').toLowerCase()
  if (clean.length < 3 || clean.length > 30) return null
  return CREATOR_HANDLE_RE.test(clean) ? clean : null
}

/** True when `raw` is a syntactically valid creator handle. */
export function isValidCreatorHandle(raw) {
  return normalizeCreatorHandle(raw) !== null
}

/** True when a handle is reserved (unless held by the official brand account). */
export function isReservedCreatorHandle(raw, creatorId) {
  const clean = normalizeCreatorHandle(raw)
  if (!clean) return false
  if (clean === 'yatraflow' && creatorId === BRAND_CREATOR_ID) return false
  return RESERVED_CREATOR_HANDLES.has(clean)
}

/** Client-side handle input check aligned with Postgres `set_creator_handle`. */
export function validateCreatorHandleInput(raw, creatorId) {
  const clean = typeof raw === 'string' ? raw.trim().replace(/^@+/, '').toLowerCase() : ''
  if (!clean) return { ok: false, error: 'Enter a handle using 3 to 30 letters, numbers or hyphens.' }
  if (clean.length < 3 || clean.length > 30 || !CREATOR_HANDLE_RE.test(clean)) {
    return { ok: false, error: 'Use 3 to 30 lowercase letters, numbers or single hyphens.' }
  }
  if (isReservedCreatorHandle(clean, creatorId)) {
    return { ok: false, error: 'That handle is reserved.' }
  }
  return { ok: true, handle: clean }
}

/** Canonical in-app path for a creator page: `/creators/<handle>` when set,
 *  falling back to `/creator/<id>` before a handle is claimed or loaded. */
export function creatorPath(userOrId, explicitHandle) {
  const isObj = typeof userOrId === 'object' && userOrId !== null
  const id = isObj ? userOrId.id : userOrId
  const rawHandle = isObj ? (userOrId.profile?.creatorHandle ?? explicitHandle) : explicitHandle
  const handle = normalizeCreatorHandle(rawHandle)
  if (handle) return `/creators/${handle}`
  return `/creator/${encodeURIComponent(String(id ?? ''))}`
}

/** Resolve a creator record from either UUID or case-insensitive `@handle`. */
export function resolveCreatorByParam(users, idOrHandle) {
  if (!Array.isArray(users) || typeof idOrHandle !== 'string' || !idOrHandle) return undefined
  const direct = users.find(u => u && u.id === idOrHandle)
  if (direct) return direct
  const clean = normalizeCreatorHandle(idOrHandle)
  if (!clean) return undefined
  return users.find(u => normalizeCreatorHandle(u?.profile?.creatorHandle) === clean)
}

// ============ POST /api/account — self-serve account deletion (J6, #1142) ============
// The browser sends only the email that the user typed. The user id comes from
// the verified bearer token, never from the body. The database function
// public.delete_my_account decides what is deleted and what is kept.
//
// Env vars (Vercel):
//   SUPABASE_URL, SUPABASE_ANON_KEY — verify the session
//   SUPABASE_SERVICE_ROLE_KEY       — call the RPC and the Auth Admin API
//
// Outcomes of the RPC and the answer of this route:
//   deleted                   200  the auth row is gone, its sessions with it
//   scrubbed                  200  after the auth row is closed (see closeAuthUser)
//   already_deleted           200  a scrubbed record closes the auth row again
//   refused_admin             403  with the privacy contact
//   refused_approved_seller   403  with the privacy contact
//   not_found                 404
//   SQL 23503 or 40P01 twice  409  nothing changed, try again
// Never echo SQL or Auth error text to the user.
import { extractBearerToken, getAuthUser, isUuid } from './_auth.js'
import { supabaseServiceHeaders } from './_supabase-headers.js'

export const PRIVACY_CONTACT = 'privacy@yatraflow.in'
/** About 100 years. GoTrue parses this with Go's time.ParseDuration. */
export const BAN_DURATION = '876000h'
export const RATE_WINDOW_MS = 60_000
/** The wait before the one retry after a deadlock (40P01). */
export const DEADLOCK_RETRY_MS = 250
/** The wait before the one retry of a failed auth close. */
export const CLOSE_RETRY_MS = 500

/** Every `code` this route can answer with. The Profile card has a message for each. */
export const ACCOUNT_ROUTE_CODES = Object.freeze([
  'deleted', 'scrubbed', 'already_deleted',
  'signed_out', 'email_mismatch', 'bad_request', 'method_not_allowed',
  'refused_admin', 'refused_approved_seller', 'not_found',
  'try_again', 'rate_limited', 'unavailable',
])

const RPC_OUTCOMES = new Set(['deleted', 'scrubbed', 'already_deleted', 'refused_admin', 'refused_approved_seller', 'not_found'])

// One call per user per minute. The map lives in one function instance, so it
// is a brake on repeated clicks, not a hard limit. Every step below is safe to
// repeat, so a second call that gets through does no harm.
const recentCalls = new Map()

/** Test hook: forget the rate-limit memory. */
export function resetAccountRateLimit() {
  recentCalls.clear()
}

function rateLimited(userId, now) {
  for (const [id, at] of recentCalls) if (now - at >= RATE_WINDOW_MS) recentCalls.delete(id)
  if (recentCalls.has(userId)) return true
  recentCalls.set(userId, now)
  return false
}

/** The Android app runs its pages at https://localhost, so it calls this route
 *  across origins. The call carries a bearer token, not a cookie, so a page at
 *  another origin gains nothing without the user's token. Only these origins
 *  get the CORS headers. */
export const NATIVE_ORIGINS = Object.freeze(['https://localhost', 'capacitor://localhost'])

function allowNativeOrigin(req, res) {
  const origin = req.headers?.origin
  res.setHeader('vary', 'Origin')
  // Echo the allowlisted constant, never the request's own header value.
  const allowed = NATIVE_ORIGINS.find(known => known === origin)
  if (!allowed) return false
  res.setHeader('access-control-allow-origin', allowed)
  res.setHeader('access-control-allow-methods', 'POST')
  res.setHeader('access-control-allow-headers', 'authorization, content-type')
  res.setHeader('access-control-max-age', '600')
  return true
}

function json(res, status, body) {
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-robots-tag', 'noindex, nofollow, noarchive')
  res.status(status)
  return res.send(JSON.stringify(body))
}

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function deletedEmail(userId) {
  return `deleted-${userId}@deleted.invalid`
}

function config() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
  return { url, anonKey: process.env.SUPABASE_ANON_KEY, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY }
}

/** Fetch options for a service-role call. Every address is built at its call
 *  site from SUPABASE_URL and a fixed path, never from the request. */
function serviceInit(serviceKey, options = {}) {
  return {
    ...options,
    headers: supabaseServiceHeaders(serviceKey, { 'content-type': 'application/json' }),
    signal: AbortSignal.timeout(8000),
  }
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** One RPC call. Returns an outcome, or a failure kind. */
async function callDeleteOnce(url, serviceKey, userId) {
  const response = await fetch(`${url}/rest/v1/rpc/delete_my_account`, serviceInit(serviceKey, {
    method: 'POST',
    body: JSON.stringify({ p_user_id: userId }),
  }))
  if (response.ok) {
    const outcome = await response.json().catch(() => null)
    return RPC_OUTCOMES.has(outcome) ? { outcome } : { failure: 'unavailable' }
  }
  const body = await response.json().catch(() => null)
  const code = typeof body?.code === 'string' ? body.code : ''
  if (code === '40P01') return { failure: 'deadlock' }
  if (code === '23503') return { failure: 'race' }
  return { failure: 'unavailable' }
}

/** The deletion can deadlock against a crew write on a kept trip (40P01).
 *  The transaction rolled back, so one retry is safe. */
export async function callDelete(url, serviceKey, userId, retryMs = DEADLOCK_RETRY_MS) {
  const first = await callDeleteOnce(url, serviceKey, userId)
  if (first.failure !== 'deadlock') return first
  await wait(retryMs)
  const second = await callDeleteOnce(url, serviceKey, userId)
  return second.failure === 'deadlock' ? { failure: 'race' } : second
}

/** The deletion record, or null. Service role may only read it. */
async function readRecord(url, serviceKey, userId) {
  const response = await fetch(
    `${url}/rest/v1/account_deletions?user_id=eq.${encodeURIComponent(userId)}&select=outcome,email&limit=1`,
    serviceInit(serviceKey),
  )
  if (!response.ok) throw new Error('deletion record read failed')
  const rows = await response.json()
  if (!Array.isArray(rows)) throw new Error('deletion record read failed')
  const row = rows[0]
  return row && typeof row.outcome === 'string' ? { outcome: row.outcome, email: typeof row.email === 'string' ? row.email : '' } : null
}

/** Close the auth row of a scrubbed seller. The row must stay, because the
 *  profile and the sold plans point at it. Every step is safe to repeat, and
 *  "user not found" counts as done.
 *    1. Rotate the email to deleted-<id>@deleted.invalid and empty
 *       user_metadata. The Admin API merges metadata, so each key goes as null.
 *    2. Soft delete: Auth hashes the email and phone, blanks identity_data and
 *       the provider id of every identity, removes MFA factors and passkeys,
 *       and signs out every session. A ban alone keeps live sessions.
 *    3. Ban, as a second lock.
 *  The ban comes last on purpose. Until step 2 is done the user's session still
 *  works, so a retry from the same browser can finish the close. After step 2
 *  nobody can sign in, so a failed ban is logged and does not fail the call.
 *  Returns true when steps 1 and 2 are done. */
export async function closeAuthUser(url, serviceKey, userId) {
  const id = encodeURIComponent(userId)
  const current = await fetch(`${url}/auth/v1/admin/users/${id}`, serviceInit(serviceKey))
  if (current.status === 404) return true
  if (!current.ok) return false
  const user = await current.json().catch(() => null)
  if (!user || user.id !== userId) return false
  const metadata = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {}
  const clearedMetadata = Object.fromEntries(Object.keys(metadata).map(key => [key, null]))

  const rotate = await fetch(`${url}/auth/v1/admin/users/${id}`, serviceInit(serviceKey, {
    method: 'PUT',
    body: JSON.stringify({ email: deletedEmail(userId), email_confirm: true, user_metadata: clearedMetadata }),
  }))
  if (rotate.status === 404) return true
  if (!rotate.ok) return false

  const softDelete = await fetch(`${url}/auth/v1/admin/users/${id}`, serviceInit(serviceKey, {
    method: 'DELETE',
    body: JSON.stringify({ should_soft_delete: true }),
  }))
  if (softDelete.status === 404) return true
  if (!softDelete.ok) return false

  const ban = await fetch(`${url}/auth/v1/admin/users/${id}`, serviceInit(serviceKey, {
    method: 'PUT',
    body: JSON.stringify({ ban_duration: BAN_DURATION }),
  })).catch(() => null)
  if (ban && ban.status !== 404 && !ban.ok) console.error('account_ban_pending', userId)
  if (!ban) console.error('account_ban_pending', userId)
  return true
}

/** One retry of the close inside the call, after a short wait. A failure that
 *  stays is logged with the user id only, for a manual close. */
async function closeWithRetry(url, serviceKey, userId, retryMs) {
  for (let round = 0; round < 2; round++) {
    if (round > 0) await wait(retryMs)
    try {
      if (await closeAuthUser(url, serviceKey, userId)) return true
    } catch { /* A timeout counts as a failed try. */ }
  }
  console.error('account_close_pending', userId)
  return false
}

/** The data is gone but the auth row is still open. A second call finds the
 *  record and closes it, so the next click may run at once. */
function closeFailed(res, userId) {
  recentCalls.delete(userId)
  return json(res, 503, { code: 'unavailable' })
}

function refusal(res, code) {
  return json(res, 403, { code, contact: PRIVACY_CONTACT })
}

export default async function handleAccountDelete(req, res, options = {}) {
  const native = allowNativeOrigin(req, res)
  if (req.method === 'OPTIONS') {
    res.setHeader('cache-control', 'no-store')
    if (!native) res.setHeader('allow', 'POST')
    return res.status(native ? 204 : 405).end()
  }
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST')
    return json(res, 405, { code: 'method_not_allowed' })
  }
  const token = extractBearerToken(req)
  if (!token) return json(res, 401, { code: 'signed_out' })
  const typed = normalizeEmail(req.body?.email)
  if (!typed) return json(res, 400, { code: 'bad_request' })

  const { url, anonKey, serviceKey } = config()
  if (!url || !anonKey || !serviceKey) return json(res, 503, { code: 'unavailable' })

  let slotTaken = null
  try {
    const user = await getAuthUser(url, anonKey, token, AbortSignal.timeout(10000))
    if (!user || !isUuid(user.id)) return json(res, 401, { code: 'signed_out' })
    const userId = user.id

    // A wrong email counts too: the card keeps the button off until the email
    // matches, so only a scripted call can send one.
    if (rateLimited(userId, (options.now ?? Date.now)())) return json(res, 429, { code: 'rate_limited' })
    slotTaken = userId

    // The typed email must match the account. A retry after a partial close
    // may find the email already rotated; the record keeps the old one.
    let record
    if (normalizeEmail(user.email) !== typed) {
      record = await readRecord(url, serviceKey, userId)
      if (!record || normalizeEmail(record.email) !== typed) return json(res, 400, { code: 'email_mismatch' })
    }

    const result = await callDelete(url, serviceKey, userId, options.retryMs)
    // Nothing changed, so the next click may run at once.
    if (result.failure) recentCalls.delete(userId)
    if (result.failure === 'race') return json(res, 409, { code: 'try_again' })
    if (result.failure) return json(res, 503, { code: 'unavailable' })

    switch (result.outcome) {
      case 'deleted':
        // The SQL removed the auth row. Its sessions went with it.
        return json(res, 200, { code: 'deleted' })
      case 'scrubbed':
        if (!(await closeWithRetry(url, serviceKey, userId, options.closeRetryMs ?? CLOSE_RETRY_MS))) return closeFailed(res, userId)
        return json(res, 200, { code: 'scrubbed' })
      case 'already_deleted': {
        record ??= await readRecord(url, serviceKey, userId)
        if (record?.outcome === 'scrubbed' && !(await closeWithRetry(url, serviceKey, userId, options.closeRetryMs ?? CLOSE_RETRY_MS))) {
          return closeFailed(res, userId)
        }
        return json(res, 200, { code: 'already_deleted' })
      }
      case 'refused_admin':
      case 'refused_approved_seller':
        return refusal(res, result.outcome)
      default:
        return json(res, 404, { code: 'not_found' })
    }
  } catch {
    // Nothing is known to have changed, so the next click may run at once.
    if (slotTaken) recentCalls.delete(slotTaken)
    return json(res, 503, { code: 'unavailable' })
  }
}

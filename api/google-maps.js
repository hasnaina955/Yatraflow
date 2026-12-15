import { extractBearerToken, getAuthUser } from './_auth.js'
import { supabaseServiceHeaders } from './_supabase-headers.js'

// The launch pilot can opt into 80. All other values use the safe default.
const mapsDailyUserLimit = () => process.env.GOOGLE_MAPS_DAILY_USER_LIMIT === '80' ? 80 : 60
const places = 'https://places.googleapis.com/v1'
const searchFields = 'places.id,places.displayName,places.location,places.formattedAddress,places.primaryTypeDisplayName,places.primaryType,places.types'
const autocompleteFields = 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text,suggestions.placePrediction.types'
const validText = (v, max) => typeof v === 'string' && v.trim().length >= 2 && v.length <= max
const validId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,255}$/.test(v)
const coord = p => p && Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 &&
  Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180
const stop = v => coord(v?.location?.latLng) ? { location: { latLng: {
  latitude: v.location.latLng.latitude, longitude: v.location.latLng.longitude,
} } } : null
const circle = v => coord(v?.circle?.center) && Number.isFinite(v.circle.radius) &&
  v.circle.radius > 0 && v.circle.radius <= 50000 ? { circle: {
    center: { latitude: v.circle.center.latitude, longitude: v.circle.center.longitude }, radius: v.circle.radius,
  } } : null

const MIN_UPSTREAM_RETRY_MS = 250
const MAX_UPSTREAM_RETRY_MS = 5000
const DEFAULT_UPSTREAM_RETRY_MS = 1000
const inFlightCalls = new Map()

function combineSignals(signal, timeoutMs) {
  if (signal?.aborted) return signal
  const timeout = AbortSignal.timeout(timeoutMs)
  if (!signal) return timeout
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout
}

function createDisconnectController(req, res) {
  const controller = new AbortController()
  const abort = () => {
    if (!controller.signal.aborted) controller.abort()
  }
  const alreadyClosed = Boolean(
    req?.signal?.aborted ||
    req?.aborted ||
    (req?.destroyed && req?.complete === false) ||
    (res?.destroyed && !res?.writableEnded) ||
    (res?.closed && !res?.writableEnded),
  )
  if (alreadyClosed) abort()

  const onReqClose = () => {
    if (req?.complete === false || req?.aborted) abort()
  }
  const onResClose = () => {
    if (!res?.writableEnded) abort()
  }

  req?.signal?.addEventListener?.('abort', abort, { once: true })
  req?.on?.('aborted', abort)
  req?.on?.('close', onReqClose)
  res?.on?.('close', onResClose)

  const dispose = () => {
    req?.signal?.removeEventListener?.('abort', abort)
    req?.off?.('aborted', abort)
    req?.off?.('close', onReqClose)
    res?.off?.('close', onResClose)
  }

  return { signal: controller.signal, dispose }
}

function parseUpstreamRetryAfterMs(headerValue) {
  if (typeof headerValue !== 'string' || headerValue.length > 80 || !headerValue.trim()) return DEFAULT_UPSTREAM_RETRY_MS
  const trimmed = headerValue.trim()
  let ms = Number.NaN
  const parts = trimmed.split('.')
  if (parts.length <= 2 && parts.every(part => /^\d+$/.test(part))) {
    ms = Math.round(Number(trimmed) * 1000)
  } else {
    const at = Date.parse(trimmed)
    if (Number.isFinite(at)) ms = Math.max(0, at - Date.now())
  }
  if (!Number.isFinite(ms)) return DEFAULT_UPSTREAM_RETRY_MS
  return Math.min(MAX_UPSTREAM_RETRY_MS, Math.max(MIN_UPSTREAM_RETRY_MS, ms))
}

function dailyLimitResult() {
  const now = new Date()
  const resetAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  return { status: 429, body: { code: 'MAPS_USER_DAILY_LIMIT', error: 'Daily Maps limit reached', resetAt } }
}

// Only the server configuration selects the backend. Reject credentials and
// paths before attaching a bearer token or a service key to any request.
function mapsBackend() {
  const url = new URL(process.env.SUPABASE_URL)
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !local) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid Maps backend')

  // Bind the four endpoints to this request's configured project. Callers
  // provide only JSON and a cancellation signal, never a path or a host.
  const reserve = new URL('/rest/v1/rpc/reserve_google_maps_quota', url).href
  const release = new URL('/rest/v1/rpc/release_google_maps_quota', url).href
  const daily = new URL('/rest/v1/rpc/consume_google_maps_user_quota', url).href
  const shared = new URL('/rest/v1/rpc/consume_provider_quota', url).href
  const headers = supabaseServiceHeaders(process.env.SUPABASE_SERVICE_ROLE_KEY, { 'Content-Type': 'application/json' })
  const post = (args, signal) => ({
    method: 'POST', redirect: 'error', headers, signal, body: JSON.stringify(args),
  })
  return {
    origin: url.origin,
    reserve: (args, signal) => fetch(reserve, post(args, signal)),
    release: (args, signal) => fetch(release, post(args, signal)),
    consumeDaily: (args, signal) => fetch(daily, post(args, signal)),
    consumeShared: (args, signal) => fetch(shared, post(args, signal)),
  }
}

async function releaseQuotaBestEffort(backend, userId, sku, day, month) {
  if (!day && !month) return
  try {
    await backend.release({
      p_user_id: userId,
      p_sku: sku,
      p_day: day ?? null,
      p_month: month ?? null,
      p_release_daily: Boolean(day),
      p_release_shared: Boolean(month),
    }, AbortSignal.timeout(2000))
  } catch { /* Best-effort pre-dispatch compensation. */ }
}

async function reserveQuota(backend, userId, sku, entry) {
  if (entry.controller.signal.aborted || entry.subscribers === 0) {
    return { status: 499, body: { error: 'Request cancelled' }, atomicReserved: false, day: null, month: null }
  }
  // Once sent, the transaction may commit even if this client disconnects.
  // Keep its bounded reply so we can release the exact reserved buckets.
  const atomic = await backend.reserve({
    p_user_id: userId, p_limit: mapsDailyUserLimit(), p_sku: sku,
  }, AbortSignal.timeout(2500))
  if (atomic.ok) {
    const payload = await atomic.json()
    const verdict = typeof payload === 'string' ? payload : payload?.status
    const day = typeof payload?.day === 'string' ? payload.day : null
    const month = typeof payload?.month === 'string' ? payload.month : null
    if (verdict === 'daily_limit') return { ...dailyLimitResult(), atomicReserved: false, day: null, month: null }
    if (verdict === 'shared_limit') {
      return { status: 429, body: { code: 'MAPS_SHARED_QUOTA_LIMIT', error: 'Maps quota reached' }, atomicReserved: false, day: null, month: null }
    }
    if (verdict === 'granted') return { status: 200, body: null, atomicReserved: true, day, month }
    return { status: 503, body: { error: 'Maps quota unavailable' }, atomicReserved: false, day: null, month: null }
  }
  // Compatibility fallback before the atomic quota SQL migration is applied.
  if (atomic.status !== 404) {
    return { status: 503, body: { error: 'Maps quota unavailable' }, atomicReserved: false, day: null, month: null }
  }
  if (entry.controller.signal.aborted || entry.subscribers === 0) {
    return { status: 499, body: { error: 'Request cancelled' }, atomicReserved: false, day: null, month: null }
  }
  const daily = await backend.consumeDaily({
    p_user_id: userId, p_limit: mapsDailyUserLimit(),
  }, combineSignals(entry.controller.signal, 2500))
  if (!daily.ok) return { status: 503, body: { error: 'Maps quota unavailable' }, atomicReserved: false, day: null, month: null }
  if ((await daily.json()) !== true) return { ...dailyLimitResult(), atomicReserved: false, day: null, month: null }
  if (entry.controller.signal.aborted || entry.subscribers === 0) {
    return { status: 499, body: { error: 'Request cancelled' }, atomicReserved: false, day: null, month: null }
  }
  const quota = await backend.consumeShared({
    p_sku: sku,
  }, combineSignals(entry.controller.signal, 2500))
  if (!quota.ok) return { status: 503, body: { error: 'Maps quota unavailable' }, atomicReserved: false, day: null, month: null }
  if ((await quota.json()) !== true) return { status: 429, body: { error: 'Maps quota reached' }, atomicReserved: false, day: null, month: null }
  return { status: 200, body: null, atomicReserved: false, day: null, month: null }
}

async function runSharedCall(inflightKey, backend, key, user, call, entry) {
  let atomicReserved = false
  let reservedDay = null
  let reservedMonth = null
  try {
    const reservation = await reserveQuota(backend, user.id, call.sku, entry)
    atomicReserved = reservation.atomicReserved
    reservedDay = reservation.day
    reservedMonth = reservation.month
    if (reservation.status !== 200) {
      return { status: reservation.status, body: reservation.body }
    }
    if (entry.controller.signal.aborted || entry.subscribers === 0) {
      if (atomicReserved) await releaseQuotaBestEffort(backend, user.id, call.sku, reservedDay, reservedMonth)
      return { status: 499, body: { error: 'Request cancelled' } }
    }
    // Do not refund a reservation once upstream dispatch starts. Google might have accepted the call.
    entry.upstreamDispatched = true
    const upstream = await fetch(call.url, {
      method: call.body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': call.mask },
      body: call.body ? JSON.stringify(call.body) : undefined,
      signal: combineSignals(entry.controller.signal, 7000),
      redirect: 'error',
    })
    if (upstream.status === 429) {
      const retryAfterMs = parseUpstreamRetryAfterMs(upstream.headers?.get?.('retry-after'))
      return {
        status: 429,
        headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterMs / 1000))) },
        body: { code: 'MAPS_UPSTREAM_RATE_LIMIT', error: 'Map provider rate limited', retryAfterMs },
      }
    }
    if (!upstream.ok) return { status: upstream.status === 400 ? 400 : 502, body: { error: 'Map provider unavailable' } }
    return { status: 200, body: await upstream.json() }
  } catch (error) {
    if (atomicReserved && !entry.upstreamDispatched) {
      await releaseQuotaBestEffort(backend, user.id, call.sku, reservedDay, reservedMonth)
    }
    if (entry.controller.signal.aborted) return { status: 499, body: { error: 'Request cancelled' } }
    if (error?.name === 'TimeoutError') return { status: 504, body: { error: 'Maps timed out' } }
    if (entry.upstreamDispatched) return { status: 502, body: { error: 'Map provider unavailable' } }
    return { status: 503, body: { error: 'Maps unavailable' } }
  } finally {
    if (inFlightCalls.get(inflightKey) === entry) inFlightCalls.delete(inflightKey)
  }
}

// The client cannot select the host, field mask, billing bucket or advanced features.
export function buildRequest(op, request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) return null
  if (op === 'autocomplete' && validText(request.input, 200)) {
    return { sku: 'maps_autocomplete', url: places + '/places:autocomplete', mask: autocompleteFields, body: {
      input: request.input.trim(), languageCode: 'en',
      ...(request.includedRegionCodes ? { includedRegionCodes: ['in'] } : {}),
    } }
  }
  if (op === 'detail' && validId(request.placeId)) {
    return { sku: 'maps_details_essentials', url: places + '/places/' + request.placeId + '?languageCode=en', mask: 'id,location,formattedAddress' }
  }
  if (op === 'text' && validText(request.textQuery, 200)) {
    const polyline = request.searchAlongRouteParameters?.polyline?.encodedPolyline
    const bias = circle(request.locationBias)
    if (polyline !== undefined && (typeof polyline !== 'string' || polyline.length < 2 || polyline.length > 48000 || /[^?-~]/.test(polyline))) return null
    if (request.locationBias !== undefined && !bias) return null
    if (polyline && bias) return null
    return { sku: 'maps_text_pro', url: places + '/places:searchText', mask: searchFields, body: {
      textQuery: request.textQuery.trim(), languageCode: 'en', regionCode: 'IN',
      maxResultCount: Number.isInteger(request.maxResultCount) ? Math.min(10, Math.max(1, request.maxResultCount)) : 8,
      ...(validId(request.includedType) ? { includedType: request.includedType } : {}),
      ...(polyline ? { searchAlongRouteParameters: { polyline: { encodedPolyline: polyline } } } : {}),
      ...(bias ? { locationBias: bias } : {}),
    } }
  }
  if (op === 'nearby') {
    const area = circle(request.locationRestriction)
    if (!area) return null
    return { sku: 'maps_nearby_pro', url: places + '/places:searchNearby',
      mask: 'places.id,places.displayName,places.location,places.primaryType,places.types',
      body: { locationRestriction: area, includedTypes: ['locality'], maxResultCount: 8, languageCode: 'en', regionCode: 'IN' } }
  }
  if (op === 'route') {
    const origin = stop(request.origin)
    const destination = stop(request.destination)
    const raw = request.intermediates ?? []
    if (!origin || !destination || !Array.isArray(raw) || raw.length > 10) return null
    const intermediates = raw.map(stop)
    if (intermediates.some(v => !v)) return null
    return { sku: 'maps_routes', url: 'https://routes.googleapis.com/directions/v2:computeRoutes',
      mask: 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs',
      body: { origin, destination, intermediates, travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE', units: 'METRIC' } }
  }
  return null
}

export default async function handler(req, res) {
  const send = (status, payload, headers) => {
    if (res.writableEnded || res.destroyed) return
    if (headers) {
      for (const [headerName, headerValue] of Object.entries(headers)) {
        res.setHeader(headerName, headerValue)
      }
    }
    res.status(status).json(payload)
  }
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'POST') return send(405, { error: 'Method not allowed' })
  const token = extractBearerToken(req)
  if (!token) return send(401, { error: 'Sign-in required' })
  const { GOOGLE_MAPS_SERVER_KEY: key, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env
  if (!key || !SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return send(503, { error: 'Maps unavailable' })
  let input = req.body
  if (typeof input === 'string') {
    if (input.length > 60000) return send(400, { error: 'Invalid request' })
    try { input = JSON.parse(input) } catch { return send(400, { error: 'Invalid request' }) }
  }
  const call = buildRequest(input?.op, input?.request)
  if (!call) return send(400, { error: 'Invalid request' })
  const disconnect = createDisconnectController(req, res)
  try {
    if (disconnect.signal.aborted) return send(499, { error: 'Request cancelled' })
    const backend = mapsBackend()
    const user = await getAuthUser(backend.origin, SUPABASE_ANON_KEY, token, combineSignals(disconnect.signal, 2500))
    if (disconnect.signal.aborted) return send(499, { error: 'Request cancelled' })
    if (!user) return send(401, { error: 'Sign-in required' })
    if (user.is_anonymous === true || (!user.email_confirmed_at && !user.phone_confirmed_at)) {
      return send(403, { code: 'MAPS_ACCOUNT_UNVERIFIED', error: 'Confirm your account to use Google Maps' })
    }

    const inflightKey = JSON.stringify([user.id, call.sku, call.url, call.mask, call.body ?? null])
    let entry = inFlightCalls.get(inflightKey)
    if (!entry) {
      entry = { subscribers: 0, controller: new AbortController(), upstreamDispatched: false, promise: null }
      inFlightCalls.set(inflightKey, entry)
    }
    entry.subscribers++
    let detached = false
    const detach = () => {
      if (detached) return
      detached = true
      entry.subscribers = Math.max(0, entry.subscribers - 1)
      if (entry.subscribers === 0) {
        if (inFlightCalls.get(inflightKey) === entry) inFlightCalls.delete(inflightKey)
        if (!entry.controller.signal.aborted) entry.controller.abort()
      }
    }
    disconnect.signal.addEventListener('abort', detach, { once: true })
    if (!entry.promise) {
      entry.promise = runSharedCall(inflightKey, backend, key, user, call, entry)
    }

    try {
      const result = await Promise.race([
        entry.promise,
        new Promise(resolve => {
          if (disconnect.signal.aborted) {
            resolve({ status: 499, body: { error: 'Request cancelled' } })
            return
          }
          disconnect.signal.addEventListener('abort', () => resolve({ status: 499, body: { error: 'Request cancelled' } }), { once: true })
        }),
      ])
      if (disconnect.signal.aborted) {
        // Keep the final handler alive until any pre-dispatch refund settles.
        if (entry.subscribers === 0 && !entry.upstreamDispatched) await entry.promise
        return send(499, { error: 'Request cancelled' })
      }
      return send(result.status, result.body, result.headers)
    } finally {
      disconnect.signal.removeEventListener('abort', detach)
      detach()
    }
  } catch {
    if (disconnect.signal.aborted) return send(499, { error: 'Request cancelled' })
    return send(503, { error: 'Maps unavailable' })
  } finally {
    disconnect.dispose()
  }
}

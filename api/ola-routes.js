import { extractBearerToken, getAuthUser } from './_auth.js'
import { supabaseServiceHeaders } from './_supabase-headers.js'

// Match the Google proxy's daily per-account limit so both proxies share one cap.
const mapsDailyUserLimit = () => process.env.GOOGLE_MAPS_DAILY_USER_LIMIT === '80' ? 80 : 60
const OLA_SKU = 'ola_routes'
const OLA_DIRECTIONS_URL = 'https://api.olamaps.io/routing/v1/directions'
const MAX_WAYPOINTS = 10
const MAX_BODY_BYTES = 60_000
const MIN_UPSTREAM_RETRY_MS = 250
const MAX_UPSTREAM_RETRY_MS = 5000
const DEFAULT_UPSTREAM_RETRY_MS = 1000
const MAX_SNAP_M = 150

const inFlightCalls = new Map()

function validPoint(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null
  if (Object.keys(p).length !== 2 || !Object.hasOwn(p, 'lat') || !Object.hasOwn(p, 'lng')) return null
  if (typeof p.lat !== 'number' || typeof p.lng !== 'number') return null
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null
  if (Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return null
  if (p.lat === 0 && p.lng === 0) return null
  return { lat: p.lat, lng: p.lng }
}

function formatPoint(p) {
  return `${p.lat},${p.lng}`
}

/** Check client input and build the Ola /routing/v1/directions POST target. */
export function buildOlaRequest(input, apiKey) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  if (Object.keys(input).some(k => !['origin', 'destination', 'waypoints'].includes(k))) return null
  const origin = validPoint(input.origin)
  const destination = validPoint(input.destination)
  const { waypoints: rawWaypoints = [] } = input
  if (!origin || !destination || !Array.isArray(rawWaypoints) || rawWaypoints.length > MAX_WAYPOINTS) return null
  const waypoints = rawWaypoints.map(validPoint)
  if (waypoints.some(p => !p)) return null

  const url = new URL(OLA_DIRECTIONS_URL)
  url.searchParams.set('origin', formatPoint(origin))
  url.searchParams.set('destination', formatPoint(destination))
  if (waypoints.length > 0) {
    url.searchParams.set('waypoints', waypoints.map(formatPoint).join('|'))
  }
  url.searchParams.set('overview', 'full')
  url.searchParams.set('api_key', apiKey)

  const dedupTarget = JSON.stringify([origin, destination, waypoints])
  return {
    sku: OLA_SKU,
    url: url.toString(),
    expectedLegs: waypoints.length + 1,
    dedupTarget,
  }
}

function readEncodedValue(str, start) {
  let result = 0
  let shift = 0
  let idx = start
  let b = 0
  do {
    if (idx >= str.length) return null
    b = str.charCodeAt(idx++) - 63
    result |= (b & 0x1f) << shift
    shift += 5
  } while (b >= 0x20)
  return { value: result & 1 ? ~(result >> 1) : result >> 1, next: idx }
}

/** Decode a standard 1e5 encoded polyline into [lng, lat][] pairs. */
export function decodePolyline(str) {
  if (typeof str !== 'string' || !str) return []
  const out = []
  let at = 0
  let lat = 0
  let lng = 0
  while (at < str.length) {
    const dLat = readEncodedValue(str, at)
    if (dLat === null) break
    const dLng = readEncodedValue(str, dLat.next)
    if (dLng === null) break
    lat += dLat.value
    lng += dLng.value
    out.push([lng / 1e5, lat / 1e5])
    at = dLng.next
  }
  return out
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6_371_000
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

// The first equally close vertex wins on a repeated visit. Prefer an exact
// vertex over a nearby crossing. For sparse sections also check the segment.
function waypointCut(line, cursor, end) {
  const scale = Math.cos(end.lat * Math.PI / 180)
  let best = null
  let gap = MAX_SNAP_M
  for (let j = cursor + 1; j < line.length - 1; j++) {
    const [lng, lat] = line[j]
    const distance = haversineMeters(lat, lng, end.lat, end.lng)
    if (distance < gap || (!best && distance === gap)) {
      best = { index: j }
      gap = distance
      if (gap === 0) return best
    }
  }
  // The overview rounds each axis to five decimal places.
  if (gap < 1) return best
  for (let j = cursor + 1; j < line.length; j++) {
    const [x, y] = line[j - 1]
    const dx = line[j][0] - x
    const dy = line[j][1] - y
    const t = ((end.lng - x) * dx * scale ** 2 + (end.lat - y) * dy) / ((dx * scale) ** 2 + dy ** 2)
    if (!(t > 0 && t < 1)) continue
    const point = [x + dx * t, y + dy * t]
    const distance = haversineMeters(point[1], point[0], end.lat, end.lng)
    if (distance < gap) {
      best = { index: j, point }
      gap = distance
    }
  }
  return best
}

/** Split in travel order. Every successful split consumes the full overview. */
export function splitOlaOverviewPolyline(coords, legs) {
  if (!Array.isArray(coords) || coords.length < 2 || !Array.isArray(legs) || !legs.length) return null
  if (coords.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) ||
      Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)) return null
  const line = coords.slice()
  const slices = []
  let cursor = 0
  for (let i = 0; i < legs.length; i++) {
    const end = legs[i]?.end_location
    if (!Number.isFinite(end?.lat) || !Number.isFinite(end?.lng) ||
        Math.abs(end.lat) > 90 || Math.abs(end.lng) > 180) return null
    const last = line.length - 1
    let next = last
    if (i === legs.length - 1) {
      if (haversineMeters(line[last][1], line[last][0], end.lat, end.lng) > MAX_SNAP_M) return null
    } else {
      const cut = waypointCut(line, cursor, end)
      if (!cut) return null
      next = cut.index
      if (cut.point) line.splice(next, 0, cut.point)
    }
    const slice = line.slice(cursor, next + 1)
    if (slice.length < 2 || (legs[i].distance > 0 &&
        slice.every(([x, y]) => x === slice[0][0] && y === slice[0][1]))) return null
    slices.push(slice)
    cursor = next
  }
  return slices
}

function parseOlaResponse(data, expectedLegs) {
  if (!data || typeof data !== 'object' || data.status !== 'SUCCESS') return null
  const route = data.routes?.[0]
  if (!route || typeof route !== 'object') return null
  const legs = route.legs
  if (!Array.isArray(legs) || legs.length !== expectedLegs) return null
  const coords = decodePolyline(route.overview_polyline)
  const slices = splitOlaOverviewPolyline(coords, legs)
  if (!slices) return null

  const out = []
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i]
    if (typeof leg.distance !== 'number' || !Number.isFinite(leg.distance) || leg.distance < 0) return null
    if (typeof leg.duration !== 'number' || !Number.isFinite(leg.duration) || leg.duration < 0) return null
    out.push({
      km: leg.distance / 1000,
      min: leg.duration / 60,
      coords: slices[i],
    })
  }
  return { legs: out }
}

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

function mapsBackend() {
  const url = new URL(process.env.SUPABASE_URL)
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !local) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid Maps backend')

  const reserve = new URL('/rest/v1/rpc/reserve_google_maps_quota', url).href
  const release = new URL('/rest/v1/rpc/release_google_maps_quota', url).href
  const headers = supabaseServiceHeaders(process.env.SUPABASE_SERVICE_ROLE_KEY, { 'Content-Type': 'application/json' })
  const post = (args, signal) => ({
    method: 'POST', redirect: 'error', headers, signal, body: JSON.stringify(args),
  })
  return {
    origin: url.origin,
    reserve: (args, signal) => fetch(reserve, post(args, signal)),
    release: (args, signal) => fetch(release, post(args, signal)),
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
    if (verdict === 'granted' && day && month) return { status: 200, body: null, atomicReserved: true, day, month }
    return { status: 503, body: { error: 'Maps quota unavailable' }, atomicReserved: false, day: null, month: null }
  }
  // Only the atomic RPC can return the exact buckets for a pre-dispatch refund.
  return { status: 503, body: { error: 'Maps quota unavailable' }, atomicReserved: false }
}

async function runSharedCall(inflightKey, backend, user, call, entry) {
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
    // Do not refund a reservation once upstream dispatch starts.
    entry.upstreamDispatched = true
    const upstream = await fetch(call.url, {
      method: 'POST',
      signal: combineSignals(entry.controller.signal, 7000),
      redirect: 'error',
    })
    if (upstream.status === 429) {
      const retryAfterMs = parseUpstreamRetryAfterMs(upstream.headers?.get?.('retry-after'))
      return {
        status: 429,
        headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterMs / 1000))) },
        body: { code: 'MAPS_UPSTREAM_RATE_LIMIT', error: 'Route provider rate limited', retryAfterMs },
      }
    }
    if (!upstream.ok) return { status: upstream.status === 400 ? 400 : 502, body: { error: 'Route provider unavailable' } }
    const data = await upstream.json().catch(() => null)
    const parsed = parseOlaResponse(data, call.expectedLegs)
    if (!parsed) return { status: 502, body: { error: 'Route provider unavailable' } }
    return { status: 200, body: parsed }
  } catch (error) {
    if (atomicReserved && !entry.upstreamDispatched) {
      await releaseQuotaBestEffort(backend, user.id, call.sku, reservedDay, reservedMonth)
    }
    if (entry.controller.signal.aborted) return { status: 499, body: { error: 'Request cancelled' } }
    if (error?.name === 'TimeoutError') return { status: 504, body: { error: 'Routes timed out' } }
    if (entry.upstreamDispatched) return { status: 502, body: { error: 'Route provider unavailable' } }
    return { status: 503, body: { error: 'Routes unavailable' } }
  } finally {
    if (inFlightCalls.get(inflightKey) === entry) inFlightCalls.delete(inflightKey)
  }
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
  const { OLA_MAPS_API_KEY: key, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env
  if (!key || !SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return send(503, { error: 'Routes unavailable' })
  let input
  try {
    // Parsing can discard padding. Check the original byte count from the HTTP runtime.
    const length = req.headers?.['content-length']
    if (typeof length !== 'string' || !/^[1-9]\d*$/.test(length) || Number(length) > MAX_BODY_BYTES) {
      return send(400, { error: 'Invalid request' })
    }
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body)
    if (!raw || Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return send(400, { error: 'Invalid request' })
    input = typeof req.body === 'string' ? JSON.parse(raw) : req.body
  } catch { return send(400, { error: 'Invalid request' }) }
  const call = buildOlaRequest(input, key)
  if (!call) return send(400, { error: 'Invalid request' })
  const disconnect = createDisconnectController(req, res)
  try {
    if (disconnect.signal.aborted) return send(499, { error: 'Request cancelled' })
    const backend = mapsBackend()
    const user = await getAuthUser(backend.origin, SUPABASE_ANON_KEY, token, combineSignals(disconnect.signal, 2500))
    if (disconnect.signal.aborted) return send(499, { error: 'Request cancelled' })
    if (!user) return send(401, { error: 'Sign-in required' })
    if (user.is_anonymous === true || (!user.email_confirmed_at && !user.phone_confirmed_at)) {
      return send(403, { code: 'MAPS_ACCOUNT_UNVERIFIED', error: 'Confirm your account to use route measurements' })
    }

    const inflightKey = JSON.stringify([user.id, call.sku, call.dedupTarget])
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
      entry.promise = runSharedCall(inflightKey, backend, user, call, entry)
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
    return send(503, { error: 'Routes unavailable' })
  } finally {
    disconnect.dispose()
  }
}

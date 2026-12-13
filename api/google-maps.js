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
  const send = (status, payload) => res.status(status).json(payload)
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
  const backend = SUPABASE_URL.replace(/\/+$/, '')
  try {
    const user = await getAuthUser(backend, SUPABASE_ANON_KEY, token, AbortSignal.timeout(2500))
    if (!user) return send(401, { error: 'Sign-in required' })
    if (user.is_anonymous === true || (!user.email_confirmed_at && !user.phone_confirmed_at)) {
      return send(403, { code: 'MAPS_ACCOUNT_UNVERIFIED', error: 'Confirm your account to use Google Maps' })
    }
    const daily = await fetch(backend + '/rest/v1/rpc/consume_google_maps_user_quota', {
      method: 'POST',
      headers: supabaseServiceHeaders(SUPABASE_SERVICE_ROLE_KEY, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ p_user_id: user.id, p_limit: mapsDailyUserLimit() }),
      signal: AbortSignal.timeout(2500),
    })
    if (!daily.ok) return send(503, { error: 'Maps quota unavailable' })
    if ((await daily.json()) !== true) {
      const now = new Date()
      const resetAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
      return send(429, { code: 'MAPS_USER_DAILY_LIMIT', error: 'Daily Maps limit reached', resetAt })
    }
    const quota = await fetch(backend + '/rest/v1/rpc/consume_provider_quota', {
      method: 'POST',
      headers: supabaseServiceHeaders(SUPABASE_SERVICE_ROLE_KEY, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ p_sku: call.sku }),
      signal: AbortSignal.timeout(2500),
    })
    if (!quota.ok) return send(503, { error: 'Maps quota unavailable' })
    if ((await quota.json()) !== true) return send(429, { error: 'Maps quota reached' })
    // Do not refund a reservation on failure. Google might have accepted the call.
    const upstream = await fetch(call.url, {
      method: call.body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': call.mask },
      body: call.body ? JSON.stringify(call.body) : undefined,
      signal: AbortSignal.timeout(7000),
      redirect: 'error',
    })
    if (!upstream.ok) return send(upstream.status === 400 ? 400 : 502, { error: 'Map provider unavailable' })
    return send(200, await upstream.json())
  } catch {
    return send(503, { error: 'Maps unavailable' })
  }
}

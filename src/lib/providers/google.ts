// ============ Google Places provider — data-only usage (report §3) ============
// App requests use a quota-guarded server endpoint with fixed billing tiers.
// Text Search requests Pro fields only. The app measures detours from its route.
import { normWords, hasCoords, spurKm, projectOntoPolyline, placeTypeFromGoogleTypes, type PlaceHit, type PlacePhotoRef, type HaltPurpose } from './hits'
import { placeHoursFromPeriods, localISODate, type PlaceHours } from './hours'
import { familyFromType, familyFromName, type PlaceFamily } from './families'
import { reserveLocalQuota, type QuotaSku } from './quota'
import { queriesForPurpose, familyQueryEntries } from '../purposeQueries'
import { encodePolyline } from './polyline'
import { DEFERRED_MAP_RESPONSE, type MapScanBudget } from './mapScanBudget'

import {
  fixtureGoogleKey,
  googleMapsProxyEnabled,
  nextMapsDailyReset,
  parseRetryAfterMs,
  recordUpstreamCooldown,
  requestGoogleMaps,
  UpstreamRateLimitError,
  waitForUpstreamCooldown,
} from './googleMapsTransport'

export { UpstreamRateLimitError }

const PLACES = 'https://places.googleapis.com/v1'
const REGION_CODE = 'IN'

/** Read lazily (not at module load) so tests can stub the env. */
function apiKey(): string {
  return fixtureGoogleKey()
}

export function googleEnabled(): boolean {
  return googleMapsProxyEnabled() || apiKey().length > 0
}

/** Thrown when the Phase-B soft cap says no more events for a SKU this month. */
export class QuotaExhaustedError extends Error {
  constructor(sku: QuotaSku, readonly dailyResetAt: number | null = null) {
    super(`Google Places quota reached for ${sku}. The app will use other providers.`)
    this.name = 'QuotaExhaustedError'
  }
}

async function placesResponse429Error(sku: QuotaSku, res: Response, proxy: boolean) {
  const details = typeof res.clone === 'function'
    ? await res.clone().json().catch(() => null)
    : await res.json().catch(() => null)
  if (details?.code === 'MAPS_UPSTREAM_RATE_LIMIT') {
    const retryAfterMs = parseRetryAfterMs(details.retryAfterMs, res.headers?.get?.('retry-after'))
    return new UpstreamRateLimitError(sku, retryAfterMs)
  }
  const resetAt = !proxy || details?.code !== 'MAPS_USER_DAILY_LIMIT' ? null
    : typeof details.resetAt === 'number' ? details.resetAt : nextMapsDailyReset()
  return new QuotaExhaustedError(sku, resetAt)
}

function requestSignal(signal: AbortSignal | undefined): AbortSignal {
  if (signal?.aborted) return AbortSignal.abort()
  const timeout = AbortSignal.timeout(8000)
  if (!signal) return timeout
  const Any = AbortSignal as unknown as { any?: (sigs: AbortSignal[]) => AbortSignal }
  return Any.any ? Any.any([signal, timeout]) : timeout
}

// Keep the billing SKU, proxy operation and direct endpoint together.
// Direct Google requests are only enabled by the test transport.
const placeSearch = {
  autocomplete: {
    sku: 'autocomplete', op: 'autocomplete',
    send: (init: RequestInit) => fetch('https://places.googleapis.com/v1/places:autocomplete', init),
  },
  nearbySearch: {
    sku: 'nearbySearch', op: 'nearby',
    send: (init: RequestInit) => fetch('https://places.googleapis.com/v1/places:searchNearby', init),
  },
  textSearchPro: {
    sku: 'textSearchPro', op: 'text',
    send: (init: RequestInit) => fetch('https://places.googleapis.com/v1/places:searchText', init),
  },
} as const

type PlaceSearch = (typeof placeSearch)[keyof typeof placeSearch]

async function placesPost(search: PlaceSearch, body: unknown, fieldMask: string, signal?: AbortSignal, budget?: MapScanBudget): Promise<Record<string, unknown>> {
  const { sku, op, send } = search
  if (budget) {
    const scanSignal = budget.signal ?? signal
    return budget.request(JSON.stringify([sku, body, fieldMask]),
      () => placesPost(search, body, fieldMask, scanSignal), scanSignal)
  }
  signal?.throwIfAborted()
  const proxy = googleMapsProxyEnabled()
  if (!proxy && !apiKey()) throw new Error('places: no Maps transport configured')
  const reservation = proxy ? null : reserveLocalQuota(sku)
  if (!proxy && !reservation) throw new QuotaExhaustedError(sku)
  try {
    const cooldown = !proxy && waitForUpstreamCooldown(signal)
    if (cooldown) await cooldown
    const res = proxy
      ? await requestGoogleMaps(op, body, signal)
      : await send({
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey(),
          'X-Goog-FieldMask': fieldMask,
        },
        body: JSON.stringify(body),
        signal: requestSignal(signal),
      })
    if (!proxy && res.status === 429 && res.headers?.has?.('retry-after')) {
      const retryAfterMs = parseRetryAfterMs(undefined, res.headers.get('retry-after'))
      recordUpstreamCooldown(retryAfterMs)
      throw new UpstreamRateLimitError(sku, retryAfterMs)
    }
    if (res.status === 429) throw await placesResponse429Error(sku, res, proxy)
    if (!res.ok) throw new Error(`places ${op} → HTTP ${res.status}`)
    if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError')
    const data = (await res.json()) as Record<string, unknown>
    if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError')
    reservation?.commit() // count the event only once a non-aborted request completed
    return data
  } finally {
    reservation?.release()
  }
}

// ============ Google encoded polyline ============
// The codec lives in ./polyline. It re-exports encodePolyline, so existing imports keep working.
export { encodePolyline }

// ============ 1. Autocomplete (location picking) ============

const AUTOCOMPLETE_MASK = [
  'suggestions.placePrediction.placeId',
  'suggestions.placePrediction.text.text',
  'suggestions.placePrediction.structuredFormat.mainText.text',
  'suggestions.placePrediction.structuredFormat.secondaryText.text',
  'suggestions.placePrediction.types',
].join(',')

interface PlacePrediction {
  placeId?: string
  text?: { text?: string }
  structuredFormat?: {
    mainText?: { text?: string }
    secondaryText?: { text?: string }
  }
  types?: string[]
}

/**
 * Type-ahead place suggestions. Returns PlaceHits WITHOUT coordinates (the
 * Autocomplete API never returns them) — the facade resolves the picked one
 * via Place Details. Sessionless by design: India pricing bills per-request
 * (70k free/month) and session usage is unlimited-free, so no session tokens.
 */
export async function googleAutocomplete(q: string, indiaOnly = true, signal?: AbortSignal): Promise<PlaceHit[]> {
  const input = q.trim()
  if (input.length < 2) return []
  const data = await placesPost(placeSearch.autocomplete, {
    input,
    languageCode: 'en',
    ...(indiaOnly ? { includedRegionCodes: [REGION_CODE] } : {}),
  }, AUTOCOMPLETE_MASK, signal)
  const preds = ((data.suggestions ?? []) as { placePrediction?: PlacePrediction }[])
    .map(s => s.placePrediction)
    .filter((p): p is PlacePrediction => !!p?.placeId?.trim() && !!(p.structuredFormat?.mainText?.text?.trim() || p.text?.text?.trim()))
  return preds.slice(0, 5).map(p => {
    const secondary = p.structuredFormat?.secondaryText?.text ?? ''
    const segs = secondary.split(',').map(s => s.trim()).filter(Boolean)
    const types = p.types ?? []
    const placeType = placeTypeFromGoogleTypes(types)
    const isPoi = !placeType && types.some(t => t === 'point_of_interest' || t === 'establishment' || t === 'tourist_attraction')
    return {
      id: `gpred_${p.placeId}`,
      name: p.structuredFormat?.mainText?.text?.trim() || p.text?.text?.trim() || '',
      latitude: 0, longitude: 0,  // resolved on pick via googleResolveHitCoords
      admin1: segs[segs.length - 1],
      kind: (isPoi ? 'poi' : 'place') as PlaceHit['kind'],
      placeType,
      description: secondary || undefined,
      placeId: p.placeId,
      source: 'google' as const,
    }
  })
}

// ============ Pick resolution — Place Details (Essentials) ============
// Autocomplete never returns coordinates, so a picked Google suggestion gets
// exactly ONE Place Details call (Essentials SKU — 70k free/month in India;
// one per pick ≈ 1,500/month at the report's 100-user scale ≈ 2%).

export async function googleResolveHitCoords(hit: PlaceHit, signal?: AbortSignal): Promise<PlaceHit> {
  const { placeId } = hit
  if (hasCoords(hit) || !placeId || !/^[A-Za-z0-9_-]{1,255}$/.test(placeId)) return hit
  signal?.throwIfAborted()
  const proxy = googleMapsProxyEnabled()
  if (!proxy && !apiKey()) return hit
  const reservation = proxy ? null : reserveLocalQuota('placeDetails')
  if (!proxy && !reservation) throw new QuotaExhaustedError('placeDetails')
  try {
    const cooldown = !proxy && waitForUpstreamCooldown(signal)
    if (cooldown) await cooldown
    const detail = new URL('https://places.googleapis.com/v1/places/')
    detail.pathname += placeId
    detail.searchParams.set('languageCode', 'en')
    const res = proxy
      ? await requestGoogleMaps('detail', { placeId }, signal)
      : await fetch(detail.href, {
        redirect: 'error',
        headers: {
          'X-Goog-Api-Key': apiKey(),
          // Place Details masks are root-level paths (no 'places.' prefix).
          'X-Goog-FieldMask': 'id,location,formattedAddress',
        },
        signal: requestSignal(signal),
      })
    if (!proxy && res.status === 429 && res.headers?.has?.('retry-after')) {
      const retryAfterMs = parseRetryAfterMs(undefined, res.headers.get('retry-after'))
      recordUpstreamCooldown(retryAfterMs)
      throw new UpstreamRateLimitError('placeDetails', retryAfterMs)
    }
    if (res.status === 429) throw await placesResponse429Error('placeDetails', res, proxy)
    if (!res.ok) throw new Error(`places details → HTTP ${res.status}`)
    if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError')
    const p = (await res.json()) as { location?: { latitude?: number; longitude?: number } }
    if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError')
    reservation?.commit()
    const lat = p.location?.latitude
    const lng = p.location?.longitude
    if (lat == null || lng == null) return hit
    return { ...hit, latitude: lat, longitude: lng }
  } finally {
    reservation?.release()
  }
}

// ============ 2+3. Search-Along-Route POIs ============
// Each text query costs one Pro event. The Pro field mask excludes hours,
// ratings and routing summaries. The mapper can read richer fixtures.

interface GooglePlace {
  id?: string
  displayName?: { text?: string }
  location?: { latitude?: number; longitude?: number }
  formattedAddress?: string
  primaryTypeDisplayName?: { text?: string }
  /** machine place type, e.g. "tourist_attraction" — used for the sight gate */
  primaryType?: string
  types?: string[]
  regularOpeningHours?: { periods?: GooglePeriod[] }
  currentOpeningHours?: { periods?: GooglePeriod[] }
  rating?: number
  userRatingCount?: number
  photos?: GooglePhoto[]
}

interface GooglePhoto {
  /** resource name: "places/ID/photos/REF" */
  name?: string
  widthPx?: number
  heightPx?: number
  authorAttributions?: { displayName?: string; uri?: string }[]
}

/** At most this many photo references ride one place. */
const MAX_PHOTO_REFS = 3

/**
 * Photo references with attribution. A photo with no author text is dropped,
 * because Google rules say the text must show with the image.
 */
function photoRefsFrom(p: GooglePlace): PlacePhotoRef[] {
  const out: PlacePhotoRef[] = []
  for (const photo of p.photos ?? []) {
    if (out.length >= MAX_PHOTO_REFS) break
    const name = photo.name?.trim()
    const author = photo.authorAttributions?.find(a => a.displayName?.trim())
    if (!name || !author?.displayName) continue
    out.push({
      name,
      widthPx: Number.isFinite(photo.widthPx) ? photo.widthPx ?? null : null,
      heightPx: Number.isFinite(photo.heightPx) ? photo.heightPx ?? null : null,
      attribution: { text: author.displayName.trim(), authorUri: author.uri?.trim() || null },
    })
  }
  return out
}

/**
 * The photo URL for one reference. Call it only when a card shows the photo.
 * A scan never calls it. Returns null without a Google key.
 */
export function placePhotoUrl(photo: Pick<PlacePhotoRef, 'name'>, maxWidthPx: number): string | null {
  const key = apiKey()
  if (!key || !photo.name.startsWith('places/')) return null
  return `${PLACES}/${photo.name}/media?maxWidthPx=${Math.max(1, Math.round(maxWidthPx))}&key=${encodeURIComponent(key)}`
}

/**
 * The references a card may show. Without a Google key the list is empty.
 * It never reads the Wikipedia thumbnail, so no other source fills the gap.
 */
export function cardPhotoRefs(hit: Pick<PlaceHit, 'photos'>): PlacePhotoRef[] {
  return apiKey() ? hit.photos ?? [] : []
}

interface GooglePeriod {
  /**
   * day: 0 = Sunday (Google convention), local clock. date: the calendar day a
   * currentOpeningHours period covers (next ~7 days, closures and holidays).
   * Both are optional here because the parser must survive their absence
   * honestly — unattributable periods are dropped, never guessed (ticket 02).
   */
  open?: {
    day?: number
    hour?: number
    minute?: number
    date?: { year?: number; month?: number; day?: number }
  }
  close?: { day?: number; hour?: number; minute?: number }
}

interface RoutingSummary {
  /**
   * Search-Along-Route legs: [0] = route origin → place, [1] = place → route
   * destination (live-verified 2026-08-29). leg[0] is the hit's POSITION along
   * the corridor (alongRouteKm). The legs are NOT used for detours: Google
   * routes start→place→end independently of the polyline, so (leg0 + leg1) −
   * <foreign route total> inflates by the two engines' route-variant
   * difference — measured live at +47 km on a 1,400 km corridor (every
   * on-road petrol pump read "50 km off"). Detours are measured geometrically
   * against the same polyline instead (spurKm).
   */
  legs?: { distanceMeters?: number }[]
}

// Text Search Pro fields only. Match the server mask. Hours and ratings
// upgrade to Enterprise; routing summaries upgrade to Enterprise + Atmosphere.
export const NEARBY_FIELD_MASK = [
  'places.id', 'places.displayName', 'places.location', 'places.formattedAddress',
  'places.primaryTypeDisplayName', 'places.primaryType', 'places.types',
].join(',')

const ALONG_ROUTE_QUERIES: { textQuery: string; cat: string; includedType?: string }[] = [
  { textQuery: 'tourist attractions', cat: 'sightseeing', includedType: 'tourist_attraction' },
  { textQuery: 'restaurants and cafes', cat: 'food' },
  { textQuery: 'hotels', cat: 'hotel' },
]
// appended only for self-drive trips (includeFuel), capped by rankAndCap
const FUEL_QUERY: { textQuery: string; cat: string; includedType?: string } = { textQuery: 'petrol pumps', cat: 'transport-hub' }

/** "HH:MM" strings from the first Google period; open-ended → 23:59. */
function hoursFrom(p: GooglePlace): { openTime?: string; closeTime?: string } {
  // currentOpeningHours reflects the next 7 days (closures, holidays) —
  // prefer it when present, else fall back to the regular weekly pattern
  const oh = p.currentOpeningHours?.periods?.length ? p.currentOpeningHours : p.regularOpeningHours
  const first = oh?.periods?.[0]
  if (!first?.open) return {}
  const hm = (t?: { hour?: number; minute?: number }) =>
    t ? `${String(t.hour ?? 0).padStart(2, '0')}:${String(t.minute ?? 0).padStart(2, '0')}` : undefined
  return { openTime: hm(first.open) ?? '00:00', closeTime: hm(first.close) ?? '23:59' }
}

/**
 * Structured hours facts (ticket 02): weekday-attributed intervals from both
 * the weekly pattern and the dated currentOpeningHours observations, stamped
 * with the local fetch date. Undefined when no period is weekday-attributable —
 * the legacy open/closeTime pair still rides the hit, but no verdict is ever
 * invented from it (ambiguous hours stay unknown, not fabricated intervals).
 */
function placeHoursFrom(p: GooglePlace): PlaceHours | undefined {
  return placeHoursFromPeriods(p.regularOpeningHours?.periods, p.currentOpeningHours?.periods, localISODate())
}

export interface AlongRouteArgs {
  /** OSRM road geometry of the whole route, [lng, lat][] */
  routeCoords: [number, number][]
  count: number
  includeFuel?: boolean
  /** When provided, searches use purpose-specific queries instead of the static tourist set. */
  purposes?: HaltPurpose[]
  /**
   * Ticket 09: family query sets appended to the scan — one Text Search event
   * per family query, results classified into the family's category. Family
   * SELECTION per day and operating limits need coordinator agreement
   * before any live expansion (ticket 10 owns the day-context selection).
   */
  families?: readonly PlaceFamily[]
  signal?: AbortSignal
  budget?: MapScanBudget
  queryLimit?: number
}

/**
 * Map Google's machine place type → the app's category taxonomy. The category
 * must describe WHAT THE PLACE IS, not the query that found it — queries are
 * purpose-driven ("highway dhabas"), so a dhaba's category must be 'food',
 * never the purpose string 'meal'. PURPOSE_FIT scores categories; a 'meal'
 * category scores 0 and gets rejected by the purpose-fit gate from its own
 * segment, dumping real restaurants into the leftover sight pass.
 */
const GOOGLE_TYPE_TO_CATEGORY: Record<string, string> = {
  tourist_attraction: 'sightseeing',
  aquarium: 'sightseeing',
  museum: 'museum', art_gallery: 'museum', cultural_center: 'museum',
  hindu_temple: 'temple', mosque: 'temple', church: 'temple', synagogue: 'temple',
  place_of_worship: 'temple', gurudwara: 'temple',
  park: 'nature', botanical_garden: 'nature',
  beach: 'beach',
  campground: 'adventure',
  restaurant: 'food', cafe: 'cafe', coffee_shop: 'cafe', bar: 'food',
  bakery: 'food', meal_takeaway: 'food', food: 'food',
  hotel: 'hotel', motel: 'hotel', lodge: 'hotel', guest_house: 'hotel',
  hostel: 'hotel', bed_and_breakfast: 'hotel', resort: 'hotel', lodging: 'hotel',
  gas_station: 'transport-hub', fuel: 'transport-hub',
  ev_charging_station: 'transport-hub', charging_station: 'transport-hub',
  shopping_mall: 'shopping', store: 'shopping',
  train_station: 'travel', transit_station: 'travel', airport: 'travel',
  // Ticket 09: natural_feature, zoo, market, amusement_park and hiking_area
  // moved out of this table into providers/families.ts — the source's
  // family rows classify them (with subtype facts) and the family table is
  // checked right after this one.
}

/**
 * Category + family facts from provider type, then evidenced name, then the
 * query's own category hint (ticket 09 AC 1). Name evidence refines ONLY
 * sight-land contexts — the query asked for sights, or the hit's own machine
 * type is the generic attraction type; a name word never re-classifies a
 * food, fuel or hotel hit. A mapping to the GENERIC 'sightseeing' category
 * is not a specific classification: the chain continues to the family and
 * name steps before falling back (B1 — real waterfall/fort/viewpoint hits
 * usually carry `primaryType: tourist_attraction`). Exported for the
 * classification test seam; hit assembly is its only production caller.
 */
export function classifyGooglePlace(
  p: GooglePlace,
  fallback: string,
): { category: string; family?: PlaceFamily; subtype?: string | null } {
  // 1. a SPECIFIC provider type wins immediately
  const primaryCat = p.primaryType ? GOOGLE_TYPE_TO_CATEGORY[p.primaryType] : undefined
  if (primaryCat && primaryCat !== 'sightseeing') return { category: primaryCat }
  for (const t of p.types ?? []) {
    const mapped = GOOGLE_TYPE_TO_CATEGORY[t]
    if (mapped && mapped !== 'sightseeing') return { category: mapped }
  }
  // 2. family types (the source's rows) refine
  const byType = familyFromType(p.primaryType)
    ?? (p.types ?? []).map(t => familyFromType(t)).find(m => m != null)
    ?? null
  if (byType) return { category: byType.category, family: byType.family, subtype: byType.subtype }
  // 3. evidenced name, sight-land contexts only
  if (fallback === 'sightseeing' || primaryCat === 'sightseeing') {
    const byName = familyFromName(p.displayName?.text)
    if (byName) return { category: byName.category, family: byName.family, subtype: byName.subtype }
  }
  // 4. generic — the tourist_attraction mapping still beats the query hint
  return { category: primaryCat ?? fallback }
}

/** Group results across queries. A route supplies the local distance and
 * detour calculation. Point searches leave those values to the caller. */
function hitsFromResponses(
  responses: { places?: GooglePlace[]; routingSummaries?: RoutingSummary[] }[],
  queries: { textQuery: string; cat: string; includedType?: string }[],
  routePolyline: { lat: number; lng: number }[] | null,
): PlaceHit[] {
  const seen = new Set<string>()
  const out: PlaceHit[] = []
  for (let qi = 0; qi < responses.length; qi++) {
    const { places = [], routingSummaries = [] } = responses[qi]
    for (let i = 0; i < places.length; i++) {
      const p = places[i]
      if (!p.id || !p.displayName?.text) continue
      // type gate: when the query demanded a single place type (sightseeing →
      // tourist_attraction), a hit whose primaryType AND types both miss it is
      // a stray locality/neighborhood the text match dragged in — drop it.
      const gate = queries[qi].includedType
      if (gate && p.primaryType !== gate && !(p.types ?? []).includes(gate)) continue
      const lat = p.location?.latitude
      const lng = p.location?.longitude
      if (lat == null || lng == null) continue
      const key = normWords(p.displayName.text).join(' ')
      if (!key || seen.has(key)) continue
      seen.add(key)
      const summary = routingSummaries[i]
      // legs[0] = route origin → place: the hit's road POSITION along the
      // corridor (card labels + segment assignment). The legs are NOT a
      // detour source — see the RoutingSummary note above.
      const legs = summary?.legs ?? []
      const l0 = legs[0]?.distanceMeters
      const snap = routePolyline ? projectOntoPolyline({ latitude: lat, longitude: lng }, routePolyline) : null
      // Detour = the hit's perpendicular spur against the same polyline the
      // search ran along — engine-free, so an on-road petrol pump reads ~0
      // regardless of which provider measured the polyline.
      const spur = routePolyline ? spurKm({ latitude: lat, longitude: lng }, routePolyline) : null
      const hours = placeHoursFrom(p)
      const classified = classifyGooglePlace(p, queries[qi].cat)
      const photos = photoRefsFrom(p)
      out.push({
        id: `google_${p.id}`,
        name: p.displayName.text,
        latitude: lat,
        longitude: lng,
        kind: 'poi',
        description: p.primaryTypeDisplayName?.text ?? p.formattedAddress ?? undefined,
        placeId: p.id,
        source: 'google',
        fromGoogleAlongRoute: routePolyline != null,
        // real category from the place's machine type — NEVER the purpose
        // string that built the query ('meal'/'fuel'/'overnight' are purposes,
        // not categories; they score 0 in PURPOSE_FIT)
        category: classified.category,
        ...(classified.family ? { family: classified.family, subtype: classified.subtype ?? undefined } : {}),
        ...hoursFrom(p),
        ...(hours ? { hours } : {}),
        ...(p.rating != null && Number.isFinite(p.rating) ? { rating: p.rating } : {}),
        ...(p.userRatingCount != null && Number.isFinite(p.userRatingCount) ? { ratingCount: p.userRatingCount } : {}),
        ...(photos.length > 0 ? { photos } : {}),
        // leg0 = road km from the route origin to this place — its position
        // along the journey (ride-plan segment assignment + card labels)
        ...(l0 != null && Number.isFinite(l0) ? { alongRouteKm: Math.max(0, l0) / 1000 } : snap ? { alongRouteKm: snap.km } : {}),
        ...(spur != null ? { offRouteKm: spur } : {}),
      })
    }
  }
  return out
}

export async function googleNearbyAlongRoute(args: AlongRouteArgs): Promise<PlaceHit[]> {
  const encoded = encodePolyline(args.routeCoords)
  if (!encoded) return []
  // Build query list: static tourist set (backward compat) OR purpose-specific dynamic set
  const staticQueries = args.includeFuel ? [...ALONG_ROUTE_QUERIES, FUEL_QUERY] : ALONG_ROUTE_QUERIES
  const purposeQueries = args.purposes && args.purposes.length > 0
    ? args.purposes.flatMap(p => queriesForPurpose(p).googleQueries.map(textQuery => ({ textQuery, cat: p, includedType: queriesForPurpose(p).includedType })))
    : staticQueries
  // Ticket 09: family scans ride the same event structure — one Text Search
  // event per family query, results classified into the family's category.
  const uniqueQueries = [...new Map([...purposeQueries, ...familyQueryEntries(args.families ?? [])]
    .map(query => [`${query.textQuery}\u0000${query.includedType ?? ''}`, query])).values()]
  // Select one query per category before using remaining budget for synonyms.
  const primary = uniqueQueries.filter((q, i) => uniqueQueries.findIndex(first => first.cat === q.cat) === i)
  const queries = args.queryLimit == null ? uniqueQueries
    : [...primary, ...uniqueQueries.filter(q => !primary.includes(q))].slice(0, args.queryLimit)
  const responses = await Promise.all(queries.map(qv =>
    placesPost(placeSearch.textSearchPro, {
      textQuery: qv.textQuery,
      ...(qv.includedType ? { includedType: qv.includedType } : {}),
      searchAlongRouteParameters: { polyline: { encodedPolyline: encoded } },
      maxResultCount: 10,
      languageCode: 'en',
      regionCode: REGION_CODE,
    }, NEARBY_FIELD_MASK, args.signal, args.budget) as Promise<{ places?: GooglePlace[]; routingSummaries?: RoutingSummary[] }>,
  ))
  // {lat,lng} form of the same polyline the search ran along — the detour
  // reference for every hit (spurKm). Engine-free: the polyline may have been
  // measured by Google Routes OR the OSRM fallback; the spur is honest either way.
  const polyline = args.routeCoords
    .filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1]))
    .map(c => ({ lat: c[1], lng: c[0] }))
  return hitsFromResponses(responses, queries, polyline.length >= 2 ? polyline : null)
}

// Point and corridor searches use the same Pro field list.
const POINT_FIELD_MASK = NEARBY_FIELD_MASK

// Nearby Search has no Essentials SKU. This mask selects Nearby Search Pro.
const NEARBY_SEARCH_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.location',
  'places.primaryType',
  'places.types',
].join(',')

export interface AtPointArgs {
  lat: number
  lng: number
  radiusM: number
  count: number
  includeFuel?: boolean
  purposes?: HaltPurpose[]
  families?: readonly PlaceFamily[]
  signal?: AbortSignal
  budget?: MapScanBudget
  queryLimit?: number
  queryOffset?: number
  onSearched?: () => void
}

/** One Text Search Pro request for each distinct query at this anchor. */
export async function googleNearbyAtPoint(args: AtPointArgs): Promise<PlaceHit[]> {
  const staticQueries = args.includeFuel ? [...ALONG_ROUTE_QUERIES, FUEL_QUERY] : ALONG_ROUTE_QUERIES
  const purposeQueries = args.purposes && args.purposes.length > 0
    ? args.purposes.flatMap(p => queriesForPurpose(p).googleQueries.map(textQuery => ({ textQuery, cat: p, includedType: queriesForPurpose(p).includedType })))
    : staticQueries
  // Ticket 09: family scans ride the same event structure as the along-route
  // scan — one Text Search event per family query.
  const uniqueQueries = [...new Map([...purposeQueries, ...familyQueryEntries(args.families ?? [])]
    .map(query => [`${query.textQuery}\u0000${query.includedType ?? ''}`, query])).values()]
  // Select one query per category before using remaining budget for synonyms.
  const primary = uniqueQueries.filter((q, i) => uniqueQueries.findIndex(first => first.cat === q.cat) === i)
  const offset = primary.length > 0 ? (args.queryOffset ?? 0) % primary.length : 0
  const queries = args.queryLimit == null ? uniqueQueries
    : [...primary.slice(offset), ...primary.slice(0, offset), ...uniqueQueries.filter(q => !primary.includes(q))].slice(0, args.queryLimit)
  const responses = await Promise.all(queries.map(qv =>
    placesPost(placeSearch.textSearchPro, {
      textQuery: qv.textQuery,
      ...(qv.includedType ? { includedType: qv.includedType } : {}),
      locationBias: {
        circle: { center: { latitude: args.lat, longitude: args.lng }, radius: args.radiusM },
      },
      maxResultCount: 10,
      languageCode: 'en',
      regionCode: REGION_CODE,
    }, POINT_FIELD_MASK, args.signal, args.budget) as Promise<{ places?: GooglePlace[] }>,
  ))
  if (responses.some(response => response !== DEFERRED_MAP_RESPONSE)) args.onSearched?.()
  return hitsFromResponses(responses, queries, null)
}

const SMART_QUERIES = {
  sight: { textQuery: 'tourist attractions, natural landmarks and historic sites', cat: 'sightseeing' },
  meal: { textQuery: 'restaurants and cafes', cat: 'food' },
}

function smartPin(lat?: number, lng?: number): boolean {
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)
    && lat !== 0 && lng !== 0 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** Keep both endpoints inside the proxy's polyline limit. Only the search
 * bias uses this sample. The detour calculation uses the complete road. */
function smartSearchLine(route: [number, number][]): string {
  let sample = route
  let encoded = encodePolyline(sample)
  while (encoded.length > 48_000) {
    sample = sample.filter((_, i) => i % 2 === 0 || i === sample.length - 1)
    encoded = encodePolyline(sample)
  }
  return encoded
}

/** One missing part of a day costs at most one Text Search Pro request.
 * No category expansion, pagination or automatic point search on a miss. */
export async function googleSmartPlaces(args: {
  query: 'sight' | 'meal'
  routeCoords?: [number, number][] | null
  point?: { lat: number; lng: number }
  radiusM: number
  signal?: AbortSignal
}): Promise<PlaceHit[]> {
  args.signal?.throwIfAborted()
  const { point, routeCoords: route, radiusM } = args
  const query = SMART_QUERIES[args.query]
  const road = route && route.length >= 2 ? route : null
  if (road && !road.every(([lng, lat]) => smartPin(lat, lng))) return []
  const bias = road
    ? { searchAlongRouteParameters: { polyline: { encodedPolyline: smartSearchLine(road) } } }
    : point && smartPin(point.lat, point.lng) && Number.isFinite(radiusM) && radiusM > 0
      ? { locationBias: { circle: { center: { latitude: point.lat, longitude: point.lng }, radius: Math.min(50_000, radiusM) } } }
      : null
  if (!bias) return []
  const response = await placesPost(placeSearch.textSearchPro, {
    textQuery: query.textQuery, ...bias, maxResultCount: 10, languageCode: 'en', regionCode: REGION_CODE,
  }, NEARBY_FIELD_MASK, args.signal) as { places?: GooglePlace[] }
  // A strict tourist_attraction type excludes genuine sights. Check the
  // evidence locally before a town or bad pin can hide a venue of the same name.
  const places = (response.places ?? []).filter(p => {
    if (!smartPin(p.location?.latitude, p.location?.longitude)) return false
    const types = [p.primaryType ?? '', ...(p.types ?? [])]
    if (placeTypeFromGoogleTypes(types) || types.some(t => t === 'political' || t === 'postal_code' || t === 'geocode')) return false
    // A query hint alone cannot establish that a place serves meals or is
    // worth a visit. Check the provider type or a known sight name.
    const { category } = classifyGooglePlace(p, '')
    if (args.query === 'meal') {
      return category === 'food' || category === 'cafe' ||
        (!category && types.some(t => /(?:^|_)restaurant$/.test(t)))
    }
    if (category) return category !== 'hotel' && category !== 'travel' && category !== 'transport-hub' &&
      category !== 'food' && category !== 'cafe' && p.primaryType !== 'store'
    return types.includes('tourist_attraction') || !!familyFromName(p.displayName?.text)
  })
  const line = road?.map(([lng, lat]) => ({ lat, lng })) ?? null
  return hitsFromResponses([{ places }], [query], line)
}

// ============ 5. Free-form Text Search (search-to-add surfaces) ============
// Autocomplete hits are DELIBERATELY coordinate placeholders — resolving one
// picked suggestion via a single Place Details call is the quota economy
// (see section 1). But a surface that RANKS or ANNOTATES by coordinates
// BEFORE any pick cannot use them: projecting a (0,0) placeholder onto the
// route measures Null Island (found live 2026-09-14 — every Map-tab search
// result showed the identical "~1675 km into the trip · 8448 km off-route"
// because all five hits shared the placeholder). Text Search returns real
// locations in the SAME single Text Search Pro event the corridor scan
// already pays — so the search-to-add box ranks on truth.
export interface SearchTextArgs {
  /**
   * The trip's route geometry ([lng, lat][], OSRM format). When present the
   * search runs as Search-Along-Route — results are biased to the actual road
   * the trip drives — instead of the default free-form Text Search, whose
   * only spatial signal is the caller's IP address (a user planning a Kerala
   * trip from Bangalore got 8 Bangalore restaurants for "lunch", found live
   * 2026-09-24). Same Text Search Pro SKU either way.
   */
  routeCoords?: [number, number][] | null
  signal?: AbortSignal
}

export async function googleSearchText(q: string, args?: SearchTextArgs): Promise<PlaceHit[]> {
  const needle = q.trim()
  if (needle.length < 2) return []
  // Route geometry present → Search-Along-Route: one request, biased to the
  // road. Without it the request carries NO spatial constraint and Google
  // applies its implicit IP-based location bias — results land in the
  // searcher's city, not on the trip's corridor.
  const routeCoords = (args?.routeCoords ?? []).filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1]))
  const encoded = routeCoords.length >= 2 ? encodePolyline(routeCoords) : null
  // POINT_FIELD_MASK: no routingSummaries — they exist only for
  // Search-Along-Route, and requesting inapplicable mask paths risks a 400.
  // (The along-route variant below uses NEARBY_FIELD_MASK, which carries them.)
  const responses = [await (placesPost(placeSearch.textSearchPro, {
    textQuery: needle,
    ...(encoded ? { searchAlongRouteParameters: { polyline: { encodedPolyline: encoded } } } : {}),
    maxResultCount: 8,
    languageCode: 'en',
    regionCode: REGION_CODE,
  }, POINT_FIELD_MASK, args?.signal) as Promise<{ places?: GooglePlace[] }>)]
  // No along-route geometry → no road detours; callers annotate with their
  // own route (routeKmOf/detourKm) exactly like the point-search surface.
  return hitsFromResponses(responses, [{ textQuery: needle, cat: 'sightseeing' }], null)
}

// ============ 4. City/town anchor layer (Google mode) ============
// Provider directive (2026-09-07): in Google mode EVERYTHING comes from
// Google — POIs and the populated-place anchor layer. Text Search along the
// route with locality/administrative types, no routingSummaries needed. The
// free-stack searchCitiesAlong (Overpass + Wikipedia) stays as the keyless
// mode only — its Wikipedia filter accepted Indian constituency articles.

/** place types that mean "a real populated place" for the anchor layer */
const CITY_TYPES = ['locality', 'administrative_area_level_3', 'administrative_area_level_2']

export async function googleCitiesAlong(
  anchors: { lat: number; lng: number }[],
  radiusM = 35000,
  count = 8,
  signal?: AbortSignal,
  budget?: MapScanBudget,
): Promise<PlaceHit[]> {
  const valid = anchors.filter(a => Number.isFinite(a.lat) && Number.isFinite(a.lng))
  // In bounded scans, use the overnight anchors before the start anchor.
  const capped = budget && valid.length > 2 ? valid.slice(1).filter((_, i, a) => i === 0 || i === a.length - 1) : valid.slice(0, 6)
  if (capped.length === 0) return []
  // Nearby Search with the locality TYPE — Text Search matches text against
  // POI NAMES ("Top N Town Ice Cream"), so a textQuery like 'towns and
  // cities' returns zero real localities (live-verified 2026-09-14: the
  // app's exact query returned 200 with zero places, and every text variant
  // returned name-matched junk the CITY_TYPES filter then dropped — night
  // halts starved everywhere). searchNearby + includedTypes returns actual
  // populated places. Essentials fields only (id/name/location/type), so the
  // event bills as Nearby Search Pro.
  const responses = await Promise.all(capped.map(a =>
    placesPost(placeSearch.nearbySearch, {
      // `locality` ONLY. searchNearby accepts a narrow type list, and one
      // unsupported member 400s the WHOLE request — `administrative_area_level_3`
      // (valid in Text Search) and `town` both fail here, and because the caller
      // catches, that 400 presented as "no cities anywhere": every night halt
      // silently starved while the layer looked merely empty (live-verified
      // 2026-09-15, halts on a 1,400 km corridor returning 0 localities).
      includedTypes: ['locality'],
      locationRestriction: {
        circle: { center: { latitude: a.lat, longitude: a.lng }, radius: Math.min(radiusM, 50000) },
      },
      maxResultCount: 8,
      languageCode: 'en',
      regionCode: REGION_CODE,
    }, NEARBY_SEARCH_FIELD_MASK, signal, budget) as Promise<{ places?: GooglePlace[] }>,
  ))
  const seen = new Set<string>()
  const out: PlaceHit[] = []
  for (const res of responses) {
    for (const p of res.places ?? []) {
      if (!p.id || !p.displayName?.text) continue
      const key = normWords(p.displayName.text).join(' ')
      if (!key || seen.has(key)) continue
      // keep only real populated places — the anchor layer labels cards with
      // "near <city>"; constituencies/blocks must never appear here
      const t = p.types ?? []
      const isCity = t.some(x => CITY_TYPES.includes(x)) || p.primaryType === 'locality'
      if (!isCity) continue
      const lat = p.location?.latitude
      const lng = p.location?.longitude
      if (lat == null || lng == null) continue
      seen.add(key)
      out.push({
        id: `google_city_${p.id}`,
        name: p.displayName.text,
        latitude: lat,
        longitude: lng,
        kind: 'place',
        description: p.primaryTypeDisplayName?.text ?? p.formattedAddress ?? undefined,
        placeId: p.id,
        source: 'google',
        isPopulatedPlace: true,
        category: 'rest',
      })
    }
  }
  return out.slice(0, count)
}

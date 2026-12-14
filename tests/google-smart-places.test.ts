import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildRequest } from '../api/google-maps.js'
import { googleAutocomplete, googleCitiesAlong, googleResolveHitCoords, googleSearchText, googleSmartPlaces, NEARBY_FIELD_MASK, QuotaExhaustedError } from '../src/lib/providers/google'
import { decodePolyline, encodePolyline } from '../src/lib/providers/polyline'
import { quotaCount, quotaResetForTests, quotaUsed, SOFT_CAPS } from '../src/lib/providers/quota'

vi.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) } },
}))

const routeCoords: [number, number][] = [[76, 10], [76.1, 10.04], [76.2, 10]]
const point = { lat: 10, lng: 76 }
const meal = { query: 'meal', point, radiusM: 5000 } as const
const sight = { query: 'sight', point, routeCoords, radiusM: 5000 } as const
const request = vi.fn<typeof fetch>()

function venue(id: string, primaryType: string, name = id) {
  return { id, primaryType, displayName: { text: name }, location: { latitude: 10.04, longitude: 76.1 } }
}

function sent() {
  expect(request).toHaveBeenCalledOnce()
  const [url, options] = request.mock.calls[0]
  expect(url).toBe('/api/google-maps')
  const payload = JSON.parse(String(options?.body))
  const billable = buildRequest(payload.op, payload.request)
  expect(billable).toMatchObject({ sku: 'maps_text_pro', mask: NEARBY_FIELD_MASK })
  expect(billable?.mask).not.toMatch(/\*|openingHours|rating|routingSummaries|photos/i)
  expect(quotaUsed('textSearchPro')).toBe(1)
  return payload.request
}

describe('Smart day Google search budget', () => {
  beforeEach(() => {
    request.mockReset()
    vi.stubGlobal('fetch', request)
    vi.stubGlobal('location', { protocol: 'https:' })
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'on')
    quotaResetForTests()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    quotaResetForTests()
  })

  it('posts only to the fixed endpoint for each search, even when the query looks like a URL', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'off')
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'fixture')
    request.mockImplementation(async () => Response.json({}))
    const query = 'https://example.invalid/other'
    await googleAutocomplete(query)
    await googleSearchText(query)
    await googleCitiesAlong([point])
    expect(request.mock.calls.map(([target]) => target)).toEqual([
      'https://places.googleapis.com/v1/places:autocomplete',
      'https://places.googleapis.com/v1/places:searchText',
      'https://places.googleapis.com/v1/places:searchNearby',
    ])
    expect(request.mock.calls.every(([, init]) => init?.redirect === 'error')).toBe(true)
    expect(JSON.parse(String(request.mock.calls[0][1]?.body)).input).toBe(query)
    expect(JSON.parse(String(request.mock.calls[1][1]?.body)).textQuery).toBe(query)
    expect([quotaUsed('autocomplete'), quotaUsed('textSearchPro'), quotaUsed('nearbySearch')]).toEqual([1, 1, 1])
  })

  it('rejects invalid place IDs before quota or transport and confines valid IDs to the detail path', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'off')
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'fixture')
    const hit = { kind: 'place', id: 'sample', name: 'Sample', latitude: NaN, longitude: NaN } as const
    for (const placeId of ['.', '..', 'a/b', 'a?query', 'x'.repeat(256)]) {
      const invalid = { ...hit, placeId }
      expect(await googleResolveHitCoords(invalid)).toBe(invalid)
    }
    expect(request).not.toHaveBeenCalled()
    expect(quotaUsed('placeDetails')).toBe(0)
    request.mockResolvedValueOnce(Response.json({ location: { latitude: 10, longitude: 76 } }))
    const result = await googleResolveHitCoords({ ...hit, placeId: 'Goa_123-ABC' })
    expect(result).toMatchObject({ latitude: 10, longitude: 76 })
    expect(request).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledWith('https://places.googleapis.com/v1/places/Goa_123-ABC?languageCode=en',
      expect.objectContaining({ redirect: 'error' }))
    expect(quotaUsed('placeDetails')).toBe(1)
  })

  it('uses one road search for sights across families with valid coordinates and local detours', async () => {
    request.mockResolvedValueOnce(Response.json({ places: [
      venue('town', 'locality', 'Old Fort'),
      venue('area', 'sublocality_level_3', 'Old Fort'), venue('pin', 'postal_code', 'Old Fort'),
      { ...venue('bad', 'tourist_attraction', 'Old Fort'), location: { latitude: 0, longitude: 76 } },
      venue('other', 'cafe', 'Old Fort'), venue('fort', 'tourist_attraction', 'Old Fort'),
      venue('hills', 'national_park'), venue('prayer', 'hindu_temple'), venue('falls', 'natural_feature'),
      venue('airport', 'airport'), venue('hotel', 'hotel'), venue('fuel', 'gas_station'),
    ] }))
    const hits = await googleSmartPlaces(sight)
    const body = sent()
    expect(body.textQuery).toMatch(/attractions/i)
    expect(body.searchAlongRouteParameters.polyline.encodedPolyline).toBe(encodePolyline(routeCoords))
    expect(body).not.toHaveProperty('includedType')
    expect(body).not.toHaveProperty('locationBias')
    expect(hits.map(h => h.placeId)).toEqual(['fort', 'hills', 'prayer', 'falls'])
    expect(hits[0]).toMatchObject({ source: 'google', family: 'heritage', subtype: 'fort', fromGoogleAlongRoute: true })
    expect(hits[0].offRouteKm).toBeCloseTo(0)
    expect(hits[1]).toMatchObject({ category: 'nature', family: 'nature', subtype: 'wildlife' })
    expect(hits[2].category).toBe('temple')
    expect(hits[3].family).toBe('water')
  })

  it('uses one point search for restaurants and cafes and keeps the radius within the provider limit', async () => {
    request.mockResolvedValueOnce(Response.json({ places: [
      venue('one', 'cafe'), venue('two', 'indian_restaurant'), venue('three', 'museum'),
      venue('four', 'political'), venue('five', 'train_station'), venue('six', 'hotel'),
    ] }))
    const hits = await googleSmartPlaces({ ...meal, radiusM: 75_000 })
    const body = sent()
    expect(body.textQuery).toMatch(/restaurants.*cafes/i)
    expect(body.locationBias.circle).toEqual({ center: { latitude: point.lat, longitude: point.lng }, radius: 50_000 })
    expect(body).not.toHaveProperty('searchAlongRouteParameters')
    expect(hits.map(h => h.category)).toEqual(['cafe', 'food'])
    expect(hits[0].fromGoogleAlongRoute).toBe(false)
  })

  it('keeps both ends of a dense route in one accepted proxy request', async () => {
    const dense: [number, number][] = Array.from({ length: 32_001 }, (_, i) => [76 + i / 100_000, 10])
    request.mockResolvedValueOnce(Response.json({ places: [] }))
    await googleSmartPlaces({ ...sight, routeCoords: dense })
    const line = sent().searchAlongRouteParameters.polyline.encodedPolyline
    expect(line.length).toBeLessThanOrEqual(48_000)
    const sample = decodePolyline(line)
    expect(sample[0]).toEqual(dense[0])
    expect(sample.at(-1)).toEqual(dense.at(-1))
  })

  it('never turns an empty route search into point retries, even on a loop', async () => {
    request.mockResolvedValueOnce(Response.json({ places: [], nextPageToken: 'unused' }))
    expect(await googleSmartPlaces({ ...sight, routeCoords: [...routeCoords, routeCoords[0]] })).toEqual([])
    expect(sent()).toHaveProperty('searchAlongRouteParameters')
  })

  it('does not retry after a refusal or exhausted quota', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 429 }))
    await expect(googleSmartPlaces(sight)).rejects.toBeInstanceOf(QuotaExhaustedError)
    expect(request).toHaveBeenCalledOnce()
    const previous = SOFT_CAPS.textSearchPro
    try {
      SOFT_CAPS.textSearchPro = 0
      await expect(googleSmartPlaces(meal)).rejects.toBeInstanceOf(QuotaExhaustedError)
      expect(request).toHaveBeenCalledOnce()
    } finally {
      SOFT_CAPS.textSearchPro = previous
    }
  })

  it('sends nothing without a usable bias or after cancellation', async () => {
    expect(await googleSmartPlaces({ ...meal, point: undefined })).toEqual([])
    expect(await googleSmartPlaces({ ...meal, radiusM: NaN })).toEqual([])
    expect(await googleSmartPlaces({ ...sight, routeCoords: [[76, 10], [0, 0]] })).toEqual([])
    await expect(googleSmartPlaces({ ...meal, signal: AbortSignal.abort() })).rejects.toHaveProperty('name', 'AbortError')
    expect(request).not.toHaveBeenCalled()
  })

  it('enforces the local quota cap under concurrent parallel requests at 27,999', async () => {
    for (let i = 0; i < SOFT_CAPS.textSearchPro - 1; i++) quotaCount('textSearchPro')
    expect(quotaUsed('textSearchPro')).toBe(27_999)
    let release!: (res: Response) => void
    request.mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve }))
    const first = googleSmartPlaces(sight)
    const second = googleSmartPlaces(meal)
    const duplicate = googleSmartPlaces(sight)
    const settled = Promise.allSettled([first, second, duplicate])
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
    release(Response.json({ places: [venue('fort', 'tourist_attraction')] }))
    const [r1, r2, same] = await settled
    expect(same).toEqual(r1)
    expect(r1.status).toBe('fulfilled')
    expect(r2.status).toBe('rejected')
    if (r2.status === 'rejected') expect(r2.reason).toBeInstanceOf(QuotaExhaustedError)
    expect(request).toHaveBeenCalledOnce()
    expect(quotaUsed('textSearchPro')).toBe(SOFT_CAPS.textSearchPro)
  })
})

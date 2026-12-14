import { afterEach, describe, expect, it, vi } from 'vitest'
import { calcDestinationOptions, calcDestHit, calcDestStop } from '../src/lib/calcPrefill'
import { placeDisplayKind, placeTypeLabel } from '../src/lib/providers/hits'
import { pickPlaceDraft } from '../src/lib/placeDraft'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function setup(google = true, mappls = true) {
  vi.resetModules()
  vi.stubEnv('VITE_GOOGLE_MAPS_PROXY', 'off')
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', google ? 'fixture' : '')
  vi.stubEnv('VITE_MAPPLS_KEY', mappls ? 'fixture' : '')
  const calls: string[] = []
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
    const provider = url.includes('places:autocomplete') ? 'google' : url.includes('mappls') ? 'mappls'
      : url.includes('open-meteo') ? 'meteo' : 'wiki'
    calls.push(provider)
    return Response.json({})
  })
  vi.stubGlobal('fetch', fetcher)
  const { searchPlaces, autocompleteFallbackCounts } = await import('../src/lib/geocode')
  return { searchPlaces, calls, fetcher, autocompleteFallbackCounts }
}

describe('LocationInput autocomplete', () => {
  it('waits for Google alone, ignores short text and classifies the actual predictions', async () => {
    const { searchPlaces, fetcher } = await setup()
    expect(await searchPlaces(' a ')).toEqual([])
    expect(fetcher).not.toHaveBeenCalled()
    const types = [['administrative_area_level_4', 'political'], ['sublocality_level_2', 'political'],
      ['unknown'], ['point_of_interest', 'establishment'], ['political']]
    fetcher.mockResolvedValueOnce(Response.json({ suggestions: types.map((values, i) => ({
      placePrediction: { placeId: String(i), text: { text: 'Goa' }, types: values },
    })) }))
    const hits = await searchPlaces(' Goa ', { indiaOnly: false })
    expect(hits.map(placeTypeLabel)).toEqual(['District', 'Locality', 'Place', 'POI', 'Place'])
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ input: 'Goa', languageCode: 'en' })
  })

  it.each(['empty', 'blank', 'network', 'quota'])('starts fallback only after %s', async reason => {
    const { searchPlaces, calls, fetcher, autocompleteFallbackCounts } = await setup()
    let finish!: () => void
    fetcher.mockImplementationOnce(() => new Promise((resolve, reject) => {
      calls.push('google')
      finish = () => {
        if (reason === 'network') return reject(new Error('offline'))
        if (reason === 'quota') return resolve(Response.json({}, { status: 429 }))
        resolve(Response.json({ suggestions: reason === 'empty' ? [] : [
          { placePrediction: { placeId: 'p', text: { text: ' ' } } },
          { placePrediction: { placeId: ' ', text: { text: 'Goa' } } },
        ] }))
      }
    }))
    const pending = searchPlaces('Goa')
    expect(calls).toEqual(['google'])
    finish()
    await pending
    expect(calls).toEqual(['google', 'mappls', 'meteo', 'wiki'])
    const counts = autocompleteFallbackCounts()
    expect(counts[reason === 'network' ? 'failed' : reason === 'quota' ? 'quota' : 'empty']).toBe(1)
    expect(Object.values(counts).reduce((a, b) => a + b)).toBe(1)
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).includedRegionCodes).toEqual(['IN'])
    expect(fetcher.mock.calls[2][0]).toContain('countryCode=IN')
  })

  it.each(['disabled', 'local cap'])('skips Google on %s', async reason => {
    const { searchPlaces, calls, autocompleteFallbackCounts } = await setup(reason !== 'disabled')
    if (reason === 'local cap') {
      const { quotaAllows, quotaMonthKey, SOFT_CAPS } = await import('../src/lib/providers/quota')
      const key = ['yf.gquota', quotaMonthKey(), 'autocomplete'].join('.')
      vi.stubGlobal('localStorage', { getItem: (k: string) => k === key ? String(SOFT_CAPS.autocomplete) : null })
      expect(quotaAllows('autocomplete')).toBe(false)
    }
    await searchPlaces('Goa')
    expect(calls).toEqual(['mappls', 'meteo', 'wiki'])
    expect(autocompleteFallbackCounts()[reason === 'disabled' ? 'disabled' : 'quota']).toBe(1)
  })

  it.each(['Rajas', ' RĀJASth ', 'Rajasthan'])('picks one verified state for %s without either key', async q => {
    const { searchPlaces, calls, fetcher } = await setup(false, false)
    fetcher.mockImplementation(async url => {
      if (url.includes('open-meteo')) {
        calls.push('meteo')
        return Response.json({ results: ['Odisha', 'Rajasthan', 'Kerala', 'Bihar', 'Punjab'].map((admin1, id) =>
          ({ id, name: 'Rajas', admin1, feature_code: 'PPL' })) })
      }
      calls.push('wiki')
      return Response.json({ query: { pages: { 1: { pageid: 1, title: 'Rajasthan' } } } })
    })
    const hits = await searchPlaces(q)
    expect(calls).toEqual(['meteo', 'wiki'])
    expect(hits.map(placeTypeLabel)).toEqual(['State', ...Array(5).fill('Place')])
    expect(pickPlaceDraft(hits[0])).toMatchObject({ kind: 'resolved', text: 'Rajasthan',
      place: { lat: 26.58333, lng: 73.83333, source: 'open-meteo' } })
    expect(await searchPlaces('Rajasar')).not.toContainEqual(expect.objectContaining({ id: 1258899 }))
  })

  it('keeps a Wikipedia state separate from a namesake village and retains its ranking kind', async () => {
    const { searchPlaces, fetcher } = await setup(false, false)
    fetcher.mockResolvedValueOnce(Response.json({ results: [{ name: 'Goa', admin1: 'Karnataka', feature_code: 'PPL' }] }))
      .mockResolvedValueOnce(Response.json({ query: { pages: { 1: {
        pageid: 1, title: 'Goa', description: 'State in India', coordinates: [{ lat: 15.3, lon: 74.1 }],
      } } } }))
    const hits = await searchPlaces('Goa')
    expect(hits.map(placeTypeLabel)).toEqual(['Place', 'State'])
    expect(hits[1].kind).toBe('poi')
    expect(placeDisplayKind(hits[1])).toBe('place')
    expect(calcDestHit('Goa', hits)).toBe(hits[1])
  })
})

function predictions(...rows: [string, string][]) {
  return Response.json({ suggestions: rows.map(([name, type], i) => ({
    placePrediction: { placeId: String(i), structuredFormat: {
      mainText: { text: name }, secondaryText: { text: 'India' },
    }, types: [type] },
  })) })
}

describe('state suggestions and destination pins', () => {
  it.each(['Rajas', 'Rājasth', 'Rajasthan'])('adds a local state after Google for %s with one request', async q => {
    const { searchPlaces, fetcher, autocompleteFallbackCounts } = await setup()
    fetcher.mockResolvedValueOnce(predictions(['Rajas', 'locality'], ['Rajasthan', 'point_of_interest']))
    const hits = await searchPlaces(q)
    expect(hits.map(h => h.source)).toEqual(['google', 'google', 'open-meteo'])
    expect(hits[2]).toMatchObject({ id: 1258899, placeType: 'state' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(Object.values(autocompleteFallbackCounts()).every(n => n === 0)).toBe(true)
  })

  it('keeps one Google state in the ordinary list when the title includes the country', async () => {
    const { searchPlaces, fetcher } = await setup()
    fetcher.mockResolvedValueOnce(predictions(['Rajasthan, India', 'administrative_area_level_1']))
    const hits = await searchPlaces('Rajas')
    expect(hits.map(h => h.source)).toEqual(['google'])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each(['Rajasthan', 'Rajasthan, India'])('prefers Google state %s over an earlier exact city', async name => {
    const { searchPlaces, fetcher } = await setup()
    fetcher.mockResolvedValueOnce(predictions(['Rajasthan', 'locality'], [name, 'administrative_area_level_1']))
    const hits = await searchPlaces('Rajasthan', calcDestinationOptions('Rajasthan'))
    expect(hits.map(placeTypeLabel)).toEqual(['City', 'State'])
    const state = calcDestHit('Rajasthan', hits)
    expect(state).toMatchObject({ placeId: '1', source: 'google' })
    expect(calcDestHit('Rajasthan, India', hits)).toBe(state)
    expect(calcDestinationOptions('Rajasthan').acceptSuggestions([hits[1]])).toBe(true)
    expect(calcDestStop({ ...hits[1], latitude: 26.58333, longitude: 73.83333 })?.name).toBe('Rajasthan, India')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('does not shorten arbitrary country or region suffixes', async () => {
    const { searchPlaces, fetcher } = await setup()
    fetcher.mockResolvedValueOnce(predictions(['Rajasthan, Nepal', 'administrative_area_level_1'], ['Rajasthan, India', 'locality']))
    const hits = await searchPlaces('Rajas')
    expect(hits.map(h => h.source)).toEqual(['google', 'google', 'open-meteo'])
    expect(calcDestHit('Rajasthan', hits.slice(0, 2))).toBeNull()
    expect(calcDestHit('Rajasthan, Nepal', hits)).toBe(hits[0])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('only the calculator rejects a longer name and a same-name POI before fallback', async () => {
    const { searchPlaces, fetcher, autocompleteFallbackCounts } = await setup(true, false)
    const google = () => predictions(['Goa Velha', 'locality'], ['Goa', 'point_of_interest'])
    fetcher.mockResolvedValueOnce(google()).mockResolvedValueOnce(google())
      .mockResolvedValueOnce(Response.json({ results: [
        { id: 1, name: 'Goa', feature_code: 'PPL', admin1: 'Karnataka', latitude: 15.27, longitude: 74.6 },
        { id: 2, name: 'Goa', feature_code: 'ADM1', admin1: 'Goa', latitude: 15.3, longitude: 74.1 },
      ] })).mockResolvedValueOnce(Response.json({}))
    expect((await searchPlaces('Goa')).map(h => h.source)).toEqual(['google', 'google'])
    expect(fetcher).toHaveBeenCalledTimes(1)
    const hits = await searchPlaces('Goa', calcDestinationOptions('Goa'))
    expect(calcDestStop(calcDestHit('Goa', hits))).toEqual({ name: 'Goa', lat: 15.3, lng: 74.1 })
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(autocompleteFallbackCounts().ineligible).toBe(1)
  })

  it('keeps explicit types in one region and only one state with coordinates', async () => {
    const { searchPlaces, fetcher } = await setup(false)
    fetcher.mockResolvedValueOnce(Response.json({ suggestedLocations: ['STATE', 'POI', 'LC', 'TOWN'].map(type => ({
      eLoc: type, placeName: 'Rajasthan', placeAddress: 'Rajasthan, India', type,
    })) })).mockResolvedValueOnce(Response.json({ results: [
      { id: 1, name: 'Rajasthan', feature_code: 'PPL', admin1: 'Rajasthan', latitude: 27, longitude: 75 },
      { id: 2, name: 'Rajasthan', feature_code: 'PPL', admin1: 'Rajasthan', latitude: 27, longitude: 75 },
    ] })).mockResolvedValueOnce(Response.json({ query: { pages: { 1: {
      pageid: 1, title: 'Rajasthan, India', description: 'State in India', coordinates: [{ lat: 26.58, lon: 73.83 }],
    } } } }))
    const hits = await searchPlaces('Rajas')
    expect(hits.map(placeTypeLabel)).toEqual(['POI', 'Locality', 'City', 'State', 'Place'])
    expect(calcDestHit('Rajasthan', hits)?.id).toBe(1258899)
  })

  it('preserves a village, a generic settlement and a Wikipedia state in one region', async () => {
    const { searchPlaces, fetcher } = await setup(false)
    fetcher.mockResolvedValueOnce(Response.json({ suggestedLocations: [
      { eLoc: 'v', placeName: 'Goa', placeAddress: 'Goa, India', type: 'VLG' },
    ] })).mockResolvedValueOnce(Response.json({ results: [
      { id: 1, name: 'Goa', admin1: 'Goa', feature_code: 'PPL', latitude: 15.2, longitude: 74.3 },
      { id: 2, name: 'Goa', admin1: 'Goa', feature_code: 'PPL', latitude: 15.5, longitude: 74.6 },
    ] })).mockResolvedValueOnce(Response.json({ query: { pages: { 1: {
      pageid: 1, title: 'Goa', description: 'State in India', coordinates: [{ lat: 15.3, lon: 74.1 }],
    } } } }))
    const hits = await searchPlaces('Goa')
    expect(hits.map(placeTypeLabel)).toEqual(['Village', 'Place', 'Place', 'State'])
    expect(calcDestHit('Goa', hits)?.source).toBe('wikipedia')
  })
})

describe('free provider identity', () => {
  it('keeps two same-region localities without shared coordinates or identity', async () => {
    const { searchPlaces, fetcher } = await setup(false)
    fetcher.mockResolvedValueOnce(Response.json({ suggestedLocations: [
      { eLoc: 'A', type: 'LC', placeName: 'Civil Lines', placeAddress: 'Ajmer, Rajasthan, India' },
    ] })).mockResolvedValueOnce(Response.json({ results: [
      { id: 1, name: 'Civil Lines', admin1: 'Rajasthan', admin2: 'Jaipur', feature_code: 'PPLX', latitude: 26.91, longitude: 75.79 },
    ] })).mockResolvedValueOnce(Response.json({}))
    const hits = await searchPlaces('Civil Lines')
    expect(hits.map(h => h.id)).toEqual(['mappls_A', 1])
    expect(hits.map(placeTypeLabel)).toEqual(['Locality', 'Locality'])
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it.each(['Capital of Rajasthan, India', 'City in Rajasthan, India', 'Town in Rajasthan, India'])(
    'omits a corroborated Jaipur article (%s) and keeps attractions and other regions', async description => {
      const { searchPlaces, fetcher } = await setup(false)
      fetcher.mockResolvedValueOnce(Response.json({ suggestedLocations: [
        { eLoc: 'J', type: 'CITY', placeName: 'Jaipur', placeAddress: 'Rajasthan, India' },
        { eLoc: 'B', type: 'CITY', placeName: 'Jaipur', placeAddress: 'Odisha, India' },
      ] })).mockResolvedValueOnce(Response.json({ results: [
        { id: 1269034, name: 'Jaipur', admin1: 'Rajasthan', country_code: 'IN', feature_code: 'PPLA', latitude: 26.91, longitude: 75.79 },
      ] })).mockResolvedValueOnce(Response.json({ query: { pages: {
        1: { pageid: 1, title: 'Jaipur', description, coordinates: [{ lat: 26.92, lon: 75.82 }] },
        2: { pageid: 2, title: 'Hawa Mahal', description: 'Palace in Jaipur, Rajasthan, India', coordinates: [{ lat: 26.9239, lon: 75.8267 }] },
        3: { pageid: 3, title: 'Jaipur', description: 'Town in Odisha, India', coordinates: [{ lat: 20.1, lon: 85.9 }] },
        4: { pageid: 4, title: 'Jaipur', description: 'Museum in Rajasthan, India', coordinates: [{ lat: 26.95, lon: 75.81 }] },
      } } }))
      const hits = await searchPlaces('Jaipur')
      expect(hits.map(h => h.id)).toEqual(['mappls_B', 1269034, 'wiki_2', 'wiki_3', 'wiki_4'])
      expect(hits.map(placeTypeLabel)).toEqual(['Place', 'City', 'POI', 'POI', 'POI'])
      expect(fetcher).toHaveBeenCalledTimes(3)
    })
})

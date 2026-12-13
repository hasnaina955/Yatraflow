import { afterEach, describe, expect, it, vi } from 'vitest'
import { placeTypeLabel } from '../src/lib/providers/hits'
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
  const { searchPlaces } = await import('../src/lib/geocode')
  return { searchPlaces, calls, fetcher }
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
    const { searchPlaces, calls, fetcher } = await setup()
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
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).includedRegionCodes).toEqual(['IN'])
    expect(fetcher.mock.calls[2][0]).toContain('countryCode=IN')
  })

  it.each(['disabled', 'local cap'])('skips Google on %s', async reason => {
    const { searchPlaces, calls } = await setup(reason !== 'disabled')
    if (reason === 'local cap') vi.spyOn(await import('../src/lib/providers/quota'), 'quotaAllows').mockReturnValue(false)
    await searchPlaces('Goa')
    expect(calls).toEqual(['mappls', 'meteo', 'wiki'])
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
  })
})

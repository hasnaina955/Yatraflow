// ============ The place list names the type of each hit (#1234) ============
// Node env. The badge used to read "City" for each hit that was not a point of
// interest, a state included. It now reads the type the provider gave, and
// "Place" when no type is known.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  foldPlaceName, placeTypeFromFeatureCode, placeTypeFromGoogleTypes, placeTypeFromMappls,
  placeTypeFromMapplsType, placeTypeFromWikipedia, placeTypeLabel,
} from '../src/lib/providers/hits'

const free = readFileSync(new URL('../src/lib/providers/free.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const locationInput = readFileSync(new URL('../src/components/LocationInput.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('the badge of a hit', () => {
  it('reads POI for a point of interest', () => {
    expect(placeTypeLabel({ kind: 'poi' })).toBe('POI')
    expect(placeTypeLabel({ kind: 'poi', placeType: 'city' })).toBe('POI')
  })

  it('reads State for the page of a state on Wikipedia, which comes as a point of interest', () => {
    expect(placeTypeLabel({ kind: 'poi', placeType: 'state' })).toBe('State')
    expect(placeTypeLabel({ kind: 'poi', placeType: 'country' })).toBe('POI')
  })

  it('reads the name of a known place type', () => {
    expect(placeTypeLabel({ kind: 'place', placeType: 'state' })).toBe('State')
    expect(placeTypeLabel({ kind: 'place', placeType: 'district' })).toBe('District')
    expect(placeTypeLabel({ kind: 'place', placeType: 'city' })).toBe('City')
    expect(placeTypeLabel({ kind: 'place', placeType: 'locality' })).toBe('Locality')
  })

  it('reads Place for a place with no known type, and never City', () => {
    expect(placeTypeLabel({ kind: 'place' })).toBe('Place')
  })
})

describe('Open-Meteo: a GeoNames feature code gives the type', () => {
  it('maps a state, a district, a city and a locality', () => {
    expect(placeTypeFromFeatureCode('ADM1')).toBe('state')
    expect(placeTypeFromFeatureCode('ADM2')).toBe('district')
    expect(placeTypeFromFeatureCode('PPLA')).toBe('city')
    expect(placeTypeFromFeatureCode('PPLA2')).toBe('city')
    expect(placeTypeFromFeatureCode('PPLC')).toBe('city')
    expect(placeTypeFromFeatureCode('PPL')).toBeUndefined()
    expect(placeTypeFromFeatureCode('PPLX')).toBe('locality')
  })

  it('gives no type for a code outside the list', () => {
    for (const code of ['HLL', 'MT', 'AREA', '', undefined, 42]) {
      expect(placeTypeFromFeatureCode(code), String(code)).toBeUndefined()
    }
  })

  it('reads the code without case or spaces', () => {
    expect(placeTypeFromFeatureCode(' adm1 ')).toBe('state')
  })

  it('maps a country: a political entity or a territory', () => {
    for (const code of ['PCLI', 'PCLD', 'PCLIX', 'PCLS', 'TERR', 'pcli']) {
      expect(placeTypeFromFeatureCode(code), String(code)).toBe('country')
    }
  })
})

describe('Wikipedia: the description and the title give the type of a state page', () => {
  it('reads a state that Wikidata describes as a state', () => {
    expect(placeTypeFromWikipedia({ name: 'Rajasthan', description: 'State in northwestern India' })).toBe('state')
    expect(placeTypeFromWikipedia({ name: 'Punjab, India', description: 'State in northern India' })).toBe('state')
    expect(placeTypeFromWikipedia({ name: 'Ladakh', description: 'Union territory of India' })).toBe('state')
  })

  it('reads no state from a page that is not described as one', () => {
    expect(placeTypeFromWikipedia({ name: 'Punjab', description: 'Region in South Asia' })).toBeUndefined()
    expect(placeTypeFromWikipedia({ name: 'Jaipur', description: 'Capital of Rajasthan, India' })).toBeUndefined()
    expect(placeTypeFromWikipedia({ name: 'Rajasthan', description: undefined })).toBeUndefined()
    expect(placeTypeFromWikipedia({})).toBeUndefined()
  })

  it('reads no state from a name that is also a city, or from a page outside India', () => {
    expect(placeTypeFromWikipedia({ name: 'Delhi', description: 'State in India' })).toBeUndefined()
    expect(placeTypeFromWikipedia({ name: 'California', description: 'State in the United States' })).toBeUndefined()
  })
})

describe('Google: the types of a suggestion give the type', () => {
  it('maps a state, a city and a locality', () => {
    expect(placeTypeFromGoogleTypes(['administrative_area_level_1', 'political'])).toBe('state')
    expect(placeTypeFromGoogleTypes(['locality', 'political'])).toBe('city')
    expect(placeTypeFromGoogleTypes(['administrative_area_level_2', 'political'])).toBe('district')
    expect(placeTypeFromGoogleTypes(['neighborhood', 'sublocality_level_2', 'political'])).toBe('locality')
  })

  it('keeps a city a city when it also carries a district type', () => {
    expect(placeTypeFromGoogleTypes(['administrative_area_level_3', 'locality', 'political'])).toBe('city')
  })

  it('gives no type for a point of interest', () => {
    expect(placeTypeFromGoogleTypes(['tourist_attraction', 'point_of_interest', 'establishment'])).toBeUndefined()
  })
})

describe('Mappls: the type code and the name give the type', () => {
  it('requires state evidence and respects explicit types', () => {
    expect(placeTypeFromMappls({ type: 'CITY', name: 'Rajasthan', region: 'Rajasthan' })).toBe('state')
    expect(placeTypeFromMappls({ type: 'CITY', name: 'Goa', region: 'Karnataka' })).toBeUndefined()
    expect(placeTypeFromMappls({ type: 'LC', name: 'Goa', region: 'Goa' })).toBe('locality')
    expect(placeTypeFromMappls({ name: 'goa' })).toBeUndefined()
  })

  it('reads a name that is also a city as no state', () => {
    expect(placeTypeFromMappls({ type: 'CITY', name: 'Delhi' })).toBeUndefined()
    expect(placeTypeFromMappls({ type: 'CITY', name: 'Chandigarh' })).toBeUndefined()
  })

  it('maps the fine codes', () => {
    expect(placeTypeFromMapplsType('STATE')).toBe('state')
    expect(placeTypeFromMapplsType('DIST')).toBe('district')
    expect(placeTypeFromMapplsType('LC')).toBe('locality')
    expect(placeTypeFromMapplsType('SLC')).toBe('locality')
    expect(placeTypeFromMapplsType('VLG')).toBe('village')
    expect(placeTypeFromMapplsType('COUNTRY')).toBe('country')
  })

  it('gives no type for CITY alone, because Mappls uses it for each result that is not a POI', () => {
    expect(placeTypeFromMapplsType('CITY')).toBeUndefined()
    expect(placeTypeFromMapplsType(undefined)).toBeUndefined()
  })

  it('folds a name, so an accented spelling matches the plain one', () => {
    expect(foldPlaceName(' Rājās ')).toBe('rajas')
    expect(foldPlaceName(undefined)).toBe('')
  })
})

// ============ The free search with Mappls on ============
// The provider reads VITE_MAPPLS_KEY once, when its module first evaluates. This
// describe loads its own copy with the key set, as tests/providers.test.ts does.
describe('the free search names the type of each hit (Rajas)', () => {
  let search: typeof import('../src/lib/providers/free')

  beforeEach(async () => {
    vi.resetModules()
    vi.stubEnv('VITE_MAPPLS_KEY', 'test-mappls-key')
    search = await import('../src/lib/providers/free')
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  // The Mappls answers are built from its document: POI, Country or City.
  const MAPPLS = {
    suggestedLocations: [
      { eLoc: 'RAJ_STATE', type: 'CITY', placeName: 'Rajasthan', placeAddress: 'Rajasthan, India' },
      { eLoc: 'RAJ_CAMPUS', type: 'CITY', placeName: 'Rajasthan University Campus', placeAddress: 'Jawaharlal Nehru Marg, Jaipur, Rajasthan' },
      { eLoc: 'JAIPUR', type: 'CITY', placeName: 'Jaipur', placeAddress: 'Jaipur, Rajasthan, India' },
      { eLoc: 'HAWA', type: 'POI', placeName: 'Hawa Mahal', placeAddress: 'Jaipur, Rajasthan' },
    ],
  }
  // The Open-Meteo answers were read from the live keyless API on 13 Dec 2026.
  const OPEN_METEO = {
    results: [
      { id: 1269034, name: 'Jaipur', latitude: 26.91, longitude: 75.79, feature_code: 'PPLA', population: 3046163, admin1: 'Rajasthan' },
      { id: 1258047, name: 'Rājasar', latitude: 28.18, longitude: 73.97, feature_code: 'PPL', admin1: 'Rajasthan' },
    ],
  }

  function routeFetch(mappls: unknown, openMeteo: unknown) {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('mappls')) return new Response(JSON.stringify(mappls), { status: 200 })
      if (url.includes('open-meteo')) return new Response(JSON.stringify(openMeteo), { status: 200 })
      if (url.includes('wikipedia')) return new Response('{}', { status: 200 })
      throw new Error('unexpected fetch: ' + url)
    })
  }

  it('shows Rajasthan as a state, Jaipur as a city, the campus as a place and Hawa Mahal as a POI', async () => {
    vi.stubGlobal('fetch', routeFetch(MAPPLS, OPEN_METEO))
    const hits = await search.searchPlacesFree('rajas')
    const badge = (name: string) => {
      const hit = hits.find(h => h.name === name)
      expect(hit, name).toBeDefined()
      return placeTypeLabel(hit!)
    }
    expect(badge('Rajasthan')).toBe('State')
    expect(badge('Jaipur')).toBe('City')
    expect(badge('Rajasthan University Campus')).toBe('Place')
    expect(badge('Hawa Mahal')).toBe('POI')
  })

  it('keeps a village and a locality distinct from the state and another region', async () => {
    vi.stubGlobal('fetch', routeFetch({ suggestedLocations: [
      { eLoc: 'V', type: 'VLG', placeName: 'Goa', placeAddress: 'Karnataka, India' },
      { eLoc: 'L', type: 'LC', placeName: 'Goa', placeAddress: 'Kerala' },
      { eLoc: 'C', type: 'CITY', placeName: 'Goa', placeAddress: 'Odisha' },
    ] }, { results: [{ name: 'Goa', admin1: 'Goa', feature_code: 'ADM1' }] }))
    expect((await search.searchPlacesFree('Goa')).map(placeTypeLabel)).toEqual(['Village', 'Locality', 'Place', 'State'])
  })

  it('gives an Open-Meteo hit its type from the feature code', async () => {
    vi.stubGlobal('fetch', routeFetch({ suggestedLocations: [] }, OPEN_METEO))
    const hits = await search.searchPlacesFree('rajas')
    expect(hits.find(h => h.name === 'Rājasar')).toMatchObject({ kind: 'place', placeType: undefined })
  })

  it('keeps the type unknown for a Mappls city that Open-Meteo does not list', async () => {
    vi.stubGlobal('fetch', routeFetch(MAPPLS, { results: [] }))
    const hits = await search.searchPlacesFree('rajas')
    const jaipur = hits.find(h => h.name === 'Jaipur')
    expect(jaipur).toMatchObject({ kind: 'place' })
    expect(jaipur?.placeType).toBeUndefined()
  })
})

describe('each source carries the type, and the list reads it', () => {
  it('the Open-Meteo search reads the feature code', () => {
    expect(free).toContain('placeType: placeTypeFromFeatureCode(r.feature_code),')
  })

  it('the Wikipedia name search reads the type of a state page', () => {
    expect(free).toContain('placeType: placeTypeFromWikipedia({ name: p.title, description: p.description }),')
  })

  it('the place list renders the badge from the helper, with no default of City', () => {
    expect(locationInput).toContain("loc-kind ${hit.placeType === 'state' ? 'place' : hit.kind}")
    expect(locationInput).toContain('{placeTypeLabel(hit)}')
    expect(locationInput).not.toContain("? 'POI' : 'City'")
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INDIA_STATES } from '../src/data/indiaStates'
import { INDIAN_AIRPORTS } from '../src/lib/air'
import knownPublicPlaces from '../src/data/knownPublicPlaces.json'
import { coarsenPublicPlace } from '../src/lib/publicPlace'
import { coarsenPublicPlace as coarsenPublicPlaceApi, coarsenPublicRouteSummary } from '../api/_publicPlace.js'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

function extractSqlKnownPlaces(sql: string): string[] {
  const match = sql.match(/v_known_places constant text\[\] := array\[([\s\S]*?)\];/)
  expect(match, 'v_known_places array missing from SQL').not.toBeNull()
  return [...match![1].matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1].replace(/''/g, "'"))
}

describe('coarsenPublicPlace (#1015, #1109)', () => {
  it('keeps the generated known-place list in sync across TS, api JS, and SQL', () => {
    const expected = [...new Set([
      ...INDIA_STATES.map(state => state.name.trim().toLowerCase()),
      ...INDIAN_AIRPORTS.map(airport => airport.city.trim().toLowerCase()),
    ])].sort()

    expect(knownPublicPlaces).toEqual(expected)
    expect(read('../src/lib/publicPlace.ts')).toContain("from '../data/knownPublicPlaces.json'")
    expect(read('../api/_publicPlace.js')).toContain("from '../src/data/knownPublicPlaces.json'")
    expect(extractSqlKnownPlaces(read('../supabase/migrations/20261201b_public_place_last_segment.sql'))).toEqual(knownPublicPlaces)
    expect(extractSqlKnownPlaces(read('../supabase/schema.sql'))).toEqual(knownPublicPlaces)
  })

  it('returns the last non-street place segment for multi-part addresses', () => {
    expect(coarsenPublicPlace('Flat 3B, Palm Grove, Kochi')).toBe('Kochi')
    expect(coarsenPublicPlace('Palm Grove, Kochi, Kerala, India')).toBe('Kerala')
    expect(coarsenPublicPlace('12 MG Road, Bengaluru 560001')).toBe('Bengaluru')
    expect(coarsenPublicPlace('42 MG Road, Indiranagar, Bengaluru, Karnataka, 560038, India')).toBe('Karnataka')
    expect(coarsenPublicPlace('14 Park Lane, Kolkata, West Bengal 700016')).toBe('West Bengal')
    expect(coarsenPublicPlace('House no 4, Sector 17, Chandigarh')).toBe('Chandigarh')
    expect(coarsenPublicPlace('42 MG Road, Bengaluru')).toBe('Bengaluru')
    expect(coarsenPublicPlace('Panaji, Goa')).toBe('Goa')
    expect(coarsenPublicPlace('Mumbai, Maharashtra, India')).toBe('Maharashtra')
  })

  it('keeps known single-part places with user casing and hides unknown ones', () => {
    expect(coarsenPublicPlace('Kochi')).toBe('Kochi')
    expect(coarsenPublicPlace('Kolkata, India')).toBe('Kolkata')
    expect(coarsenPublicPlace('Shimla')).toBe('Shimla')
    expect(coarsenPublicPlace('Kochi, India')).toBe('Kochi')
    expect(coarsenPublicPlace('  kOcHi , India ')).toBe('kOcHi')
    expect(coarsenPublicPlace('Kochi 682001')).toBe('Kochi')
    expect(coarsenPublicPlace('Palm Grove')).toBe('')
    expect(coarsenPublicPlace('123 Secret Home Street')).toBe('')
    expect(coarsenPublicPlace('My Home')).toBe('')
    expect(coarsenPublicPlace('')).toBe('')
    expect(coarsenPublicPlace(null)).toBe('')
    expect(coarsenPublicPlace(undefined)).toBe('')
    expect(coarsenPublicPlace(123 as unknown as string)).toBe('')
  })

  it('matches the api/_publicPlace.js helper and satisfies idempotency across all examples and known places', () => {
    const samples = [
      'Flat 3B, Palm Grove, Kochi',
      'Palm Grove, Kochi, Kerala, India',
      'Palm Grove',
      '12 MG Road, Bengaluru 560001',
      'Kochi, India',
      'Kochi',
      'Kolkata, India',
      'Shimla',
      '  kOcHi , India ',
      'Old Town, Munnar',
      '42 MG Road, Indiranagar, Bengaluru, Karnataka, 560038, India',
      '123 Secret Home Street',
      'India',
      '',
      null,
      undefined,
      123,
    ]
    for (const sample of samples) {
      const tsOut = coarsenPublicPlace(sample as string | null | undefined)
      const jsOut = coarsenPublicPlaceApi(sample)
      expect(jsOut).toBe(tsOut)
      const secondTs = coarsenPublicPlace(tsOut)
      const secondJs = coarsenPublicPlaceApi(jsOut)
      expect(secondTs === tsOut || secondTs === '').toBe(true)
      expect(secondJs === jsOut || secondJs === '').toBe(true)
    }

    for (const place of knownPublicPlaces) {
      const first = coarsenPublicPlace(place)
      expect(first).toBe(place)
      expect(coarsenPublicPlace(first)).toBe(first)
      expect(coarsenPublicPlaceApi(place)).toBe(place)
      expect(coarsenPublicPlaceApi(first)).toBe(first)
    }
  })

  it('coarsenPublicRouteSummary keeps slot 0, coarsens only a raw start, and never removes a destination', () => {
    const cases: Array<[unknown, unknown]> = [
      [['Kochi', 'Munnar', 'Thekkady'], ['Kochi', 'Munnar', 'Thekkady']],
      [['Flat 3B, Palm Grove, Kochi', 'Munnar'], ['Kochi', 'Munnar']],
      [['Hill Road, Munnar', 'Alleppey'], ['Munnar', 'Alleppey']],
      // A start that coarsening already exposed ('Munnar') is not coarsened again.
      [['Munnar', 'Alleppey'], ['Munnar', 'Alleppey']],
      [['', 'Leh, Ladakh'], ['', 'Leh, Ladakh']],
      [['12 MG Road, Bengaluru 560038', 'Munnar'], ['Bengaluru', 'Munnar']],
      [['123 Secret Home Street', 'Munnar'], ['', 'Munnar']],
      [['India', 'Munnar'], ['', 'Munnar']],
      [[560038, 'Kochi'], ['', 'Kochi']],
      [[null, 'Kochi'], ['', 'Kochi']],
      [[], []],
      ['Delhi & Agra', 'Delhi & Agra'],
      [null, null],
    ]
    for (const [input, expected] of cases) {
      const once = coarsenPublicRouteSummary(input)
      expect(once).toEqual(expected)
      expect(coarsenPublicRouteSummary(once)).toEqual(once)
      if (Array.isArray(input)) {
        expect((once as unknown[]).length).toBe(input.length)
        expect((once as unknown[]).slice(1)).toEqual(input.slice(1))
      }
    }
  })
})

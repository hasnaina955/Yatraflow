import { describe, expect, it } from 'vitest'
import { coarsenPublicPlace } from '../src/lib/publicPlace'
import { coarsenPublicPlace as coarsenPublicPlaceApi, coarsenPublicRouteSummary } from '../api/_publicPlace.js'

describe('coarsenPublicPlace (#1015, #1109)', () => {
  it('returns only the last non-street place segment', () => {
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

  it('hides single-part labels, building-only labels, and non-string inputs', () => {
    expect(coarsenPublicPlace('Palm Grove')).toBe('')
    expect(coarsenPublicPlace('Kochi, India')).toBe('')
    expect(coarsenPublicPlace('Kochi')).toBe('')
    expect(coarsenPublicPlace('123 Secret Home Street')).toBe('')
    expect(coarsenPublicPlace('My Home')).toBe('')
    expect(coarsenPublicPlace('')).toBe('')
    expect(coarsenPublicPlace(null)).toBe('')
    expect(coarsenPublicPlace(undefined)).toBe('')
    expect(coarsenPublicPlace(123 as unknown as string)).toBe('')
  })

  it('matches the api/_publicPlace.js helper on every input', () => {
    const samples = [
      'Flat 3B, Palm Grove, Kochi',
      'Palm Grove, Kochi, Kerala, India',
      'Palm Grove',
      '12 MG Road, Bengaluru 560001',
      'Kochi, India',
      'Kochi',
      '42 MG Road, Indiranagar, Bengaluru, Karnataka, 560038, India',
      '123 Secret Home Street',
      '',
      null,
      undefined,
      123,
    ]
    for (const sample of samples) {
      expect(coarsenPublicPlaceApi(sample)).toBe(coarsenPublicPlace(sample as string | null | undefined))
    }
    expect(coarsenPublicRouteSummary(['Flat 3B, Palm Grove, Kochi', 'Munnar'])).toEqual(['Kochi', 'Munnar'])
    expect(coarsenPublicRouteSummary(['Palm Grove', 'Munnar'])).toEqual(['Munnar'])
    expect(coarsenPublicRouteSummary([])).toEqual([])
  })
})

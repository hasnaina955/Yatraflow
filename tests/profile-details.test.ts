import { describe, expect, it } from 'vitest'
import { profileDetails, remainingProfileEdits } from '../src/lib/profileDetails'

const saved = { name: 'Anika', homeCity: 'Kochi', languages: ['en', 'ml'] }
const form = { name: ' Anika ', homeCity: ' Kochi', languages: ' en, , ml, ' }

describe('Profile detail edits', () => {
  it('ignores formatting that does not change the saved values', () => {
    expect(profileDetails(form, saved)).toEqual({ form, values: {}, dirty: false })
  })

  it('sends an explicit clear for the home city and all language codes', () => {
    const draft = { ...form, homeCity: ' ', languages: ', ' }
    const cleared = profileDetails(draft, saved)
    expect(cleared.dirty).toBe(true)
    expect(cleared.values).toStrictEqual({ homeCity: '', languages: [] })
    expect(JSON.parse(JSON.stringify(cleared.values))).toEqual({ homeCity: '', languages: [] })
    expect(profileDetails(draft, { ...saved, ...cleared.values }).dirty).toBe(false)
    expect(profileDetails(draft, { ...saved, homeCity: undefined, languages: [] }).dirty).toBe(false)
  })

  it.each([{ name: 'Ani' }, { homeCity: 'Mumbai' }, { languages: 'ml, en' }, { languages: 'en' }])(
    'marks a change to %o', change => {
      expect(profileDetails({ ...form, ...change }, saved).dirty).toBe(true)
    },
  )

  it('reads untouched values from the account and omits them from the write', () => {
    const draft = { name: '  Ani ' }
    const refreshed = { ...saved, homeCity: 'Jaipur' }
    expect(profileDetails(draft, refreshed)).toEqual({
      form: { name: '  Ani ', homeCity: 'Jaipur', languages: 'en, ml' },
      values: { name: 'Ani' },
      dirty: true,
    })
  })

  it('releases accepted fields but keeps newer edits to the same or another field', () => {
    const sent = { name: 'Ani', homeCity: 'Goa' }
    const later = { ...sent, name: 'Anika R', languages: ' en, hi, ' }
    expect(remainingProfileEdits(sent, sent)).toEqual({})
    const next = remainingProfileEdits(later, sent)
    expect(next).toEqual({ name: 'Anika R', languages: ' en, hi, ' })
    const accepted = { ...saved, ...sent, homeCity: 'Mumbai' }
    expect(profileDetails(next, accepted).values).toEqual({ name: 'Anika R', languages: ['en', 'hi'] })
    expect(profileDetails(next, accepted).form.homeCity).toBe('Mumbai')
  })

  it('can retry the latest edits after an optimistic write rolls back', () => {
    const sent = { name: 'Ani' }
    const optimistic = { ...saved, ...sent }
    expect(profileDetails(sent, optimistic).dirty).toBe(false)
    const later = { ...sent, homeCity: 'Goa' }
    expect(profileDetails(later, optimistic).values).toEqual({ homeCity: 'Goa' })
    expect(profileDetails(later, saved).values).toEqual({ name: 'Ani', homeCity: 'Goa' })
    expect(profileDetails({ name: saved.name }, saved).dirty).toBe(false)
  })
})

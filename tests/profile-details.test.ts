import { describe, expect, it } from 'vitest'
import { profileDetails } from '../src/lib/profileDetails'

const saved = { name: 'Anika', homeCity: 'Kochi', languages: ['en', 'ml'] }
const form = { owner: 'u1', name: ' Anika ', homeCity: ' Kochi', languages: ' en, , ml, ' }

describe('Profile detail edits', () => {
  it('ignores formatting that does not change the saved values', () => {
    expect(profileDetails(form, saved)).toEqual({ values: saved, dirty: false })
  })

  it('can clear the home city and all language codes', () => {
    const cleared = profileDetails({ ...form, homeCity: ' ', languages: ', ' }, saved)
    expect(cleared.dirty).toBe(true)
    expect(cleared.values).toStrictEqual({ name: 'Anika', homeCity: undefined, languages: [] })
    expect(profileDetails({ ...form, homeCity: '', languages: '' }, cleared.values).dirty).toBe(false)
  })

  it.each([{ name: 'Ani' }, { homeCity: 'Mumbai' }, { languages: 'ml, en' }, { languages: 'en' }])(
    'marks a change to %o', change => {
      expect(profileDetails({ ...form, ...change }, saved).dirty).toBe(true)
    },
  )
})

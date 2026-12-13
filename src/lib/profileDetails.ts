import type { PrivateUserProfile } from '../data/types'

type Details = Pick<PrivateUserProfile, 'name' | 'homeCity' | 'languages'>

export interface ProfileDraft {
  owner: string
  name: string
  homeCity: string
  languages: string
}

/** Compare the values that Save sends. Ignore spacing and empty language codes. */
export function profileDetails(form: ProfileDraft, saved: Details) {
  const values = {
    name: form.name.trim(),
    homeCity: form.homeCity.trim() || undefined,
    languages: form.languages.split(',').map(code => code.trim()).filter(Boolean),
  }
  const languages = saved.languages ?? []
  const dirty = values.name !== saved.name || values.homeCity !== (saved.homeCity || undefined) ||
    values.languages.length !== languages.length ||
    values.languages.some((code, i) => code !== languages[i])
  return { values, dirty }
}

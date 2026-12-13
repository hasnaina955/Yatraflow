import type { PrivateUserProfile } from '../data/types'

type Details = Pick<PrivateUserProfile, 'name' | 'homeCity' | 'languages'>
export type ProfileDraft = Partial<Record<keyof Details, string>>

/** Untouched fields follow the current account. Only write the fields the
 * person actually changed so a concurrent update can survive the save. */
export function profileDetails(draft: ProfileDraft, saved: Details) {
  const languages = saved.languages ?? []
  const form = {
    name: draft.name ?? saved.name,
    homeCity: draft.homeCity ?? saved.homeCity ?? '',
    languages: draft.languages ?? languages.join(', '),
  }

  const values: Partial<Details> = {}
  if (draft.name !== undefined && form.name.trim() !== saved.name) values.name = form.name.trim()
  // JSON drops undefined. An explicit empty city must reach the server.
  if (draft.homeCity !== undefined && form.homeCity.trim() !== (saved.homeCity ?? '')) {
    values.homeCity = form.homeCity.trim()
  }
  if (draft.languages !== undefined) {
    const codes = form.languages.split(',').map(code => code.trim()).filter(Boolean)
    if (codes.length !== languages.length || codes.some((code, i) => code !== languages[i])) {
      values.languages = codes
    }
  }
  return { form, values, dirty: Object.keys(values).length > 0 }
}

/** After an accepted save, release only fields still at their submitted text.
 * On refusal keep the entire draft, including edits made during the write. */
export function remainingProfileEdits(current: ProfileDraft, submitted: ProfileDraft): ProfileDraft {
  const next = { ...current }
  for (const key of ['name', 'homeCity', 'languages'] as const) {
    if (next[key] === submitted[key]) delete next[key]
  }
  return next
}

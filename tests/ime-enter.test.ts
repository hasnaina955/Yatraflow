// ============ Enter does not submit a field while an IME word is open ============
// A Hindi, Tamil or other IME keyboard sends Enter to finish a word. The
// fields below must ignore that Enter, or they add a half-typed crew name or
// run a search on half a word. The Chrome legacy scan found these 7 fields.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { IME_PROCESS_KEY_CODE, isCommitEnter, isImeComposing } from '../src/lib/imeEnter'

const key = (k: string, keyCode: number, isComposing?: boolean) => ({ key: k, keyCode, nativeEvent: { isComposing } })

describe('isCommitEnter', () => {
  it('accepts a plain Enter', () => {
    expect(isCommitEnter(key('Enter', 13, false))).toBe(true)
    expect(isCommitEnter(key('Enter', 13))).toBe(true)
  })
  it('ignores the Enter that ends an IME word (isComposing)', () => {
    expect(isImeComposing(key('Enter', 13, true))).toBe(true)
    expect(isCommitEnter(key('Enter', 13, true))).toBe(false)
  })
  it('ignores the Enter that ends an IME word (keyCode 229)', () => {
    expect(isCommitEnter(key('Enter', IME_PROCESS_KEY_CODE, false))).toBe(false)
  })
  it('ignores keys other than Enter', () => {
    expect(isCommitEnter(key('a', 65, false))).toBe(false)
    expect(isCommitEnter(key('Escape', 27, false))).toBe(false)
  })
})

describe('IME-safe Enter in text fields', () => {
  const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const fields: Array<[string, number]> = [
    ['src/components/CoverImagePicker.tsx', 1],
    ['src/pages/CreateTrip.tsx', 2],
    ['src/pages/TripCreated.tsx', 1],
    ['src/pages/trip/MapTab.tsx', 1],
    ['src/pages/trip/TripSettingsForm.tsx', 1],
    ['src/pages/trip/timeline/DaySection.tsx', 1],
  ]
  it.each(fields)('%s commits on isCommitEnter', (file, count) => {
    const src = read(file)
    expect(src.match(/isCommitEnter\(e\)/g)?.length ?? 0).toBe(count)
  })
})

// ============ Signup date-of-birth input (D2) ============
// D2 replaces the 3-dropdown selects with one compact native date input while
// keeping the real 'YYYY-MM-DD' DOB check in lib/ageGate.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { DobPicker, minDobForMax } from '../src/components/DobPicker'
import { isAdultSignup } from '../src/lib/ageGate'

const MAX = '2026-10-18'

describe('minDobForMax', () => {
  it('computes the 120-year lower bound from today and clamps leap days', () => {
    expect(minDobForMax('2026-10-18')).toBe('1906-10-18')
    expect(minDobForMax('2020-02-29')).toBe('1900-02-28')
    expect(minDobForMax('2024-02-29')).toBe('1904-02-29')
    expect(minDobForMax('2024-02-31')).toBe('1904-02-29')
    expect(minDobForMax('bad')).toBe('1900-01-01')
  })
})

describe('DobPicker markup (compact date input)', () => {
  it('renders one compact date input with bday autocomplete and bounds', () => {
    const html = renderToStaticMarkup(createElement(DobPicker, { value: '1995-05-12', max: MAX, onChange: () => {} }))
    const low = html.toLowerCase()
    expect(html).toContain('type="date"')
    expect(html).toContain('aria-label="Date of birth"')
    expect(low).toContain('autocomplete="bday"')
    expect(html).toContain(`max="${MAX}"`)
    expect(html).toContain('min="1906-10-18"')
    expect(html).toContain('value="1995-05-12"')
    expect(html).not.toContain('<select')
  })
})

describe('the 18+ gate stays the signup rule (no request is made)', () => {
  const today = new Date(2026, 9, 18) // 2026-10-18, local — matches MAX
  it('blocks an underage date', () => {
    expect(isAdultSignup('2010-01-01', today)).toBe(false)
    expect(isAdultSignup('2008-10-19', today)).toBe(false)
  })
  it('allows an adult date', () => {
    expect(isAdultSignup('2008-10-18', today)).toBe(true)
    expect(isAdultSignup('1990-05-12', today)).toBe(true)
  })
  it('blocks an empty or partial date', () => {
    expect(isAdultSignup('', today)).toBe(false)
    expect(isAdultSignup('1990-05', today)).toBe(false)
  })
})

describe('the signup page wires the compact picker and keeps the gate', () => {
  const auth = readFileSync(new URL('../src/pages/Auth.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  it('renders the DobPicker component', () => {
    expect(auth).toContain('<DobPicker')
  })
  it('keeps the 18+ check on the DOB value', () => {
    expect(auth).toContain('if (!isAdultSignup(dob, new Date())) {')
  })
})

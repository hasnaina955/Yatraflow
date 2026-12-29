// ============ Filter chips: unselected labels sit centred, and width holds on toggle ============
// The hidden check keeps its slot on the left. A same-size spacer on the right balances
// it, so the label centres. The My trips chips use symmetric padding and do not change
// weight when pressed, so the chip keeps one width on every toggle.
// Source-level pins, read with CRLF folded to LF. The measured proof is in the browser
// probe, not here.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')

describe('filter chip centring', () => {
  const EXPLORE = read('src/styles/legacy/10-explore.css')
  const TRIPS = read('src/styles/legacy/09-trips-list.css')

  it('keeps the hidden check slot and balances it with a same-size spacer on the right', () => {
    expect(EXPLORE).toContain(".ex-chip[aria-pressed=false] > .ex-chip-check { opacity: 0; transform: scale(.65); }")
    expect(EXPLORE).toMatch(/\.ex-chip:has\(> \.ex-chip-check\):not\(:has\(> \.ex-chip-count\)\)::after \{[^}]*width: 15px;/)
  })

  it('gives a chip with a count no spacer, so the count keeps its right edge', () => {
    expect(EXPLORE).toMatch(/:not\(:has\(> \.ex-chip-count\)\)::after/)
  })

  it('uses symmetric chip padding on My trips', () => {
    expect(TRIPS).toMatch(/\.mt-chips \.ex-chip \{[^}]*padding: 0 9px;/)
    expect(TRIPS).not.toMatch(/padding: 0 13px 0 9px/)
  })

  it('does not change the label weight when a My trips chip is pressed', () => {
    const pressed = TRIPS.match(/\.mt-chips \.ex-chip\[aria-pressed='true'\] \{[^}]*\}/)?.[0] ?? ''
    expect(pressed).toBeTruthy()
    expect(pressed).not.toMatch(/font-weight/)
  })
})

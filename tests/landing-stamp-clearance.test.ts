// ============ Landing hero: the postmark clears the chat bubbles ============
// The stamp sits between the Nia and Kabir bubbles on the upper front photo. Its size,
// its anchor, its landing overshoot and its fade-out are what keep it off the bubbles.
// A change to any of them can bring the overlap back, so these pins name them. The
// measured proof (bounding boxes at 1280, 768, 390 and 320 px, both themes, through the
// intro and the first scroll) is the browser probe recorded with the change.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DECK = readFileSync(path.join(ROOT, 'src/landingV4/deck.js'), 'utf8').replace(/\r\n/g, '\n')

describe('landing postmark clearance', () => {
  it('sizes the stamp to 0.36 of the stage unit s', () => {
    expect(DECK).toContain("board.style.setProperty('--badge', s * 0.36 + 'px')")
  })

  it('anchors the stamp to the photo centre, between the bubbles', () => {
    expect(DECK).toContain("(cx - s * 0.13 - px * 10) +")
    expect(DECK).toContain("(cy - s * 0.28 - py * 10) +")
  })

  it('lands the stamp from at most 12% larger, so its box stays clear while it settles', () => {
    expect(DECK).toContain('(1 + (1 - stamp) * 0.12)')
    expect(DECK).not.toContain('(1 - stamp) * 0.68')
  })

  it('lifts the stamp before the bubbles fan out (done by progress 0.05)', () => {
    expect(DECK).toContain('(1 - ramp(0, 0.05, current))')
    expect(DECK).not.toContain('(1 - ramp(0.04, 0.27, current))')
  })
})

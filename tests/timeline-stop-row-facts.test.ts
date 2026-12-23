// ============ Timeline stop row facts (simplify pass) ============
// The stop card and the travel rows state a fact only when it differs from the
// norm: no status chip for a confirmed stop, no "Must do" on a day where every
// planned stop is must-do, one duration in one form, and an origin only when
// the reader needs it.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  legGlyphMode, legModeShown, legOriginShown, moveEarlierLaterState, mustDoChipShown, statusChipShown,
  stopMenuNextIndex, stopTimeFact, type DayStopFact,
} from '../src/pages/trip/timeline/stopRowFacts'

const stop = (id: string, priority: string, extra: Partial<DayStopFact> = {}): DayStopFact => ({
  id, priority, status: 'confirmed', ...extra,
})

describe('the status and must-do chips show only what differs (rule 12)', () => {
  it('a confirmed stop carries no status chip; every other status keeps its chip', () => {
    expect(statusChipShown('confirmed')).toBe(false)
    expect(statusChipShown('maybe')).toBe(true)
    expect(statusChipShown('needs-booking')).toBe(true)
    expect(statusChipShown('rejected')).toBe(true)
  })

  it('"Must do" shows when another planned stop on the day is not must-do', () => {
    const day = [stop('a', 'must-do'), stop('b', 'optional')]
    expect(mustDoChipShown(day[0], day)).toBe(true)
  })

  it('"Must do" hides when every planned stop on the day is must-do', () => {
    const day = [stop('a', 'must-do'), stop('b', 'must-do'), stop('c', 'must-do')]
    expect(mustDoChipShown(day[0], day)).toBe(false)
  })

  it('an anchor and a rejected row do not count as the other planned stop', () => {
    const anchor = stop('start', 'nice-to-have', { auto: true })
    const rejected = stop('skip', 'optional', { status: 'rejected' })
    const day = [stop('a', 'must-do'), anchor, rejected]
    expect(mustDoChipShown(day[0], day)).toBe(false)
  })

  it('a rejected must-do stop never shows the chip itself', () => {
    const day = [stop('a', 'must-do', { status: 'rejected' }), stop('b', 'optional')]
    expect(mustDoChipShown(day[0], day)).toBe(false)
  })

  it('a stop that is not must-do never shows the chip', () => {
    const day = [stop('a', 'optional'), stop('b', 'nice-to-have')]
    expect(mustDoChipShown(day[0], day)).toBe(false)
  })
})

describe('the move actions sit at the top of the stop menu (rule 13)', () => {
  it('move earlier is disabled on the first stop, and move later on the last', () => {
    expect(moveEarlierLaterState(0, 3)).toEqual({ earlierDisabled: true, laterDisabled: false })
    expect(moveEarlierLaterState(2, 3)).toEqual({ earlierDisabled: false, laterDisabled: true })
    expect(moveEarlierLaterState(1, 3)).toEqual({ earlierDisabled: false, laterDisabled: false })
  })

  it('a single stop can move neither way', () => {
    expect(moveEarlierLaterState(0, 1)).toEqual({ earlierDisabled: true, laterDisabled: true })
  })

  it('arrow keys skip a disabled item, so focus never stalls on it', () => {
    // [Move earlier (disabled), Move later, Edit, Delete]
    const disabled = [true, false, false, false]
    expect(stopMenuNextIndex(disabled, -1, 'down')).toBe(1)
    expect(stopMenuNextIndex(disabled, 1, 'down')).toBe(2)
    expect(stopMenuNextIndex(disabled, 3, 'down')).toBe(1)
    expect(stopMenuNextIndex(disabled, 1, 'up')).toBe(3)
    expect(stopMenuNextIndex(disabled, -1, 'up')).toBe(3)
  })

  it('Home and End land on the first and last item that can take focus', () => {
    const disabled = [true, false, false, true]
    expect(stopMenuNextIndex(disabled, 2, 'home')).toBe(1)
    expect(stopMenuNextIndex(disabled, 1, 'end')).toBe(2)
  })

  it('returns -1 when every item is disabled', () => {
    expect(stopMenuNextIndex([true, true], -1, 'down')).toBe(-1)
  })
})

describe('a stop states one duration, with its buffer (rule 14)', () => {
  it('shows the visit and the buffer when the buffer is above zero', () => {
    expect(stopTimeFact(45, 15)).toBe('45m + 15m buffer')
  })

  it('shows only the visit when the buffer is zero', () => {
    expect(stopTimeFact(45, 0)).toBe('45m')
  })

  it('reads the buffer the trip actually uses, not a fixed 15 minutes', () => {
    expect(stopTimeFact(90, 30)).toBe('1h 30m + 30m buffer')
  })

  it('a visit of zero shows only the buffer, because the schedule still holds it', () => {
    expect(stopTimeFact(0, 15)).toBe('15m buffer')
  })

  it('shows nothing when there is neither a visit nor a buffer', () => {
    expect(stopTimeFact(0, 0)).toBeNull()
  })
})

describe('a travel row states only the facts the reader does not already have (rule 16)', () => {
  it('the first leg of the day names where it starts', () => {
    expect(legOriginShown({ firstOfDay: true, origin: 'Panaji', rowAbove: null })).toBe(true)
  })

  it('a later leg does not repeat the origin the row above already names', () => {
    expect(legOriginShown({ firstOfDay: false, origin: 'Candolim beach', rowAbove: 'Candolim beach' })).toBe(false)
  })

  it('a later leg names its origin when a rejected row sits above it', () => {
    expect(legOriginShown({ firstOfDay: false, origin: 'Panaji', rowAbove: 'Skipped temple' })).toBe(true)
  })

  it('compares the origin without its start or end suffix', () => {
    expect(legOriginShown({ firstOfDay: false, origin: 'Panaji (start)', rowAbove: 'Panaji' })).toBe(false)
  })

  it('names the mode only when it differs from the trip mode', () => {
    expect(legModeShown('car', 'car')).toBe(false)
    expect(legModeShown('car', 'motorcycle')).toBe(true)
  })
})

describe('the rows keep their layout rules', () => {
  const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')

  it('a rental car draws the car glyph; every other mode keeps its own', () => {
    expect(legGlyphMode('rental')).toBe('car')
    for (const mode of ['car', 'taxi', 'motorcycle', 'rented-motorcycle', 'train', 'bus', 'flight', 'mixed']) {
      expect(legGlyphMode(mode)).toBe(mode)
    }
  })

  // The tags row always holds the category for screen readers, so `:empty` never
  // matches it. Without this rule a card with no chip keeps a blank line.
  it('a tags row with only screen-reader text takes no space', () => {
    expect(read('src/styles/pages/workspace-timeline.css'))
      .toContain('.tl-day-section .stop-tags:not(:has(> :not(.sr-only))) { display: contents; }')
  })

  // Phones hide the Copy button's words, so its name must come from the label.
  it('the Copy button keeps its accessible name when a phone draws only the icon', () => {
    expect(read('src/pages/trip/timeline/DaySection.tsx'))
      .toMatch(/tl-day-copy"\s+aria-label=\{facts\.hasNextDay \? `Copy to Day \$\{day\.index \+ 2\}` : 'Copy'\}/)
  })
})

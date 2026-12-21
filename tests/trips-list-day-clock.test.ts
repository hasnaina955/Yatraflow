import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDayClock, DAY_TICK_LATENESS_MS } from '../src/lib/dayClock'
import { greetingHeadline, pickUpNext, splitByMemory, whenBucket } from '../src/lib/tripsPage'

describe('My Trips day clock (#648)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('uses one day for Up next, trip checks and Memories', () => {
    const page = readFileSync(new URL('../src/pages/TripsList.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(page).toContain("import { useToday } from '../hooks/useToday'")
    expect(page.match(/\buseToday\s*\(\s*\)/g)).toHaveLength(1)
    expect(page).toContain('const today = useToday()')
    expect(page).toContain('pickUpNext(mine, today)')
    expect(page).toContain('whenBucket(t, today)')
    expect(page).toContain('splitByMemory(trips, today)')
    expect(page).toContain('splitByMemory(mine, today)')
    // Undo parses the saved draft timestamp to preserve its age.
    expect(page.replace('new Date(kept.savedAt)', '')).not.toMatch(/\bnew\s+Date\b|\bDate\.now\b/)
  })

  it('keeps the hour for the greeting even though the shared day starts at midnight', () => {
    vi.useFakeTimers({ now: new Date(2026, 9, 6, 18) })
    expect(greetingHeadline('Asha')).toBe('Good evening, Asha')
  })

  it.each(['2026-10-06', '2026-10-31', '2026-12-31'])('moves a trip to Memories after %s', date => {
    const trip = { startDate: date, endDate: date, updatedAt: 1 }
    vi.useFakeTimers({ now: new Date(date + 'T23:59:59') })
    const onChange = vi.fn()
    const clock = createDayClock({ now: () => new Date(), onChange })
    const today = clock.current()
    expect(whenBucket(trip, today)).toBe('upcoming')
    expect(pickUpNext([trip], today)).toBe(trip)
    expect(splitByMemory([trip], today)).toEqual({ comingUp: [trip], past: [] })

    vi.advanceTimersByTime(1000 + DAY_TICK_LATENESS_MS)
    expect(onChange).toHaveBeenCalledExactlyOnceWith(clock.current())
    const tomorrow = clock.current()
    expect(whenBucket(trip, tomorrow)).toBe('past')
    expect(pickUpNext([trip], tomorrow)).toBeNull()
    expect(splitByMemory([trip], tomorrow)).toEqual({ comingUp: [], past: [trip] })
    clock.stop()
  })
})

import { describe, expect, it } from 'vitest'
import { selectTripDay } from '../src/lib/createDateRange'

describe('Guided trip date selection', () => {
  const start = '2026-12-31'
  const end = '2027-01-02'

  it('keeps the first day when the end falls in the next year', () => {
    const first = selectTripDay('', '', start)
    expect(first).toEqual({ startDate: start, endDate: '' })
    expect(selectTripDay(first.startDate, first.endDate, end)).toEqual({ startDate: start, endDate: end })
  })

  it('accepts the same day twice for a day trip', () => {
    expect(selectTripDay(start, '', start)).toEqual({ startDate: start, endDate: start })
  })

  it('restarts on an earlier date or after a completed range', () => {
    expect(selectTripDay(end, '', start)).toEqual({ startDate: start, endDate: '' })
    expect(selectTripDay(start, end, end)).toEqual({ startDate: end, endDate: '' })
  })
})

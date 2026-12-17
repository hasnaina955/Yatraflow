import { describe, expect, it } from 'vitest'
import { resolvePickDay } from '../src/pages/trip/map/useAddModal'

const days = [{ index: 3 }, { index: 7 }]

describe('add-modal day default', () => {
  it('requires a choice for missing distance, unknown distance and stale days', () => {
    expect(resolvePickDay(undefined, undefined, () => 3, days)).toBeNull()
    expect(resolvePickDay(120, undefined, () => null, days)).toBeNull()
    expect(resolvePickDay(120, 2, () => 7, days)).toBeNull()
    expect(resolvePickDay(120, null, () => 9, days)).toBeNull()
  })

  it('uses the focused day before a route estimate, including day zero', () => {
    expect(resolvePickDay(120, 3, () => 7, days)).toBe(3)
    expect(resolvePickDay(undefined, 0, () => null, [{ index: 0 }])).toBe(0)
    expect(resolvePickDay(0, undefined, () => 7, days)).toBe(7)
  })
})

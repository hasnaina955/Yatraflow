import { describe, it, expect } from 'vitest'
import { defaults, money, pullProgress, shouldTear, stops } from '../src/landingV4/model'
import { BENCH_LIMITS, computeBenchBill } from '../src/lib/planBench'

describe('Illustrated landing page', () => {
  it('uses the car estimate for the Kerala itinerary and the museum detour', () => {
    expect(money(computeBenchBill(defaults).perHead)).toBe('₹8,075')
    expect(money(computeBenchBill({ ...defaults, km: 750 }).perHead)).toBe('₹8,513')
  })

  it.each(stops)('opens $name without clamping the distance or nights', ({ km, nights }) => {
    expect(km).toBeGreaterThanOrEqual(BENCH_LIMITS.km[0])
    expect(km).toBeLessThanOrEqual(BENCH_LIMITS.km[1])
    expect(nights).toBeGreaterThanOrEqual(BENCH_LIMITS.nights[0])
    expect(nights).toBeLessThanOrEqual(BENCH_LIMITS.nights[1])
    const bill = computeBenchBill({ ...defaults, km, nights })
    expect(bill.roadKm).toBe(km)
    expect(bill.days).toBe(nights + 1)
  })

  it('follows an inward pull from either edge and ignores an outward pull', () => {
    expect(pullProgress(20, 24, false)).toBe(pullProgress(-20, 24, true))
    expect(pullProgress(100, 0, true)).toBe(0)
    expect(pullProgress(0, -32, true)).toBe(0)
    expect(pullProgress(0, 150, false)).toBeLessThan(1)
  })

  it('accepts taps and deliberate pulls, but rewinds short or cancelled drags', () => {
    expect(shouldTear('pointerup', 3, 0)).toBe(true)
    expect(shouldTear('pointerup', 20, pullProgress(0, 20, false))).toBe(false)
    const pull = pullProgress(0, 58, true)
    expect(shouldTear('pointerup', 58, pull)).toBe(true)
    expect(shouldTear('pointercancel', 58, pull)).toBe(false)
    expect(shouldTear('lostpointercapture', 1, 0)).toBe(false)
  })
})

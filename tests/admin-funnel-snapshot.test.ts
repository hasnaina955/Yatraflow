import { describe, expect, it } from 'vitest'
import { formatAdminFunnelSnapshot } from '../src/lib/adminFunnelSnapshot'

const capturedAt = Date.UTC(2026, 11, 2)
const week = Date.UTC(2026, 10, 30)

describe('Admin funnel snapshot', () => {
  it('prints the displayed counts, labels, date ranges, and caveats', () => {
    const snapshot = formatAdminFunnelSnapshot({
      capturedAt,
      lifetime: { views: 431, forks: 6 },
      growth: [{ week, signups: 0, trips: 2 }],
      attribution: [{ source: 'explore', views: 0, forks: 2, lastAt: null }],
    })
    expect(snapshot).toContain('2026-12-02 UTC')
    expect(snapshot).toContain('431 views · 6 forks · 1.4%')
    expect(snapshot).toContain('include demo and imported trips')
    expect(snapshot).toContain('2026-11-30 · 0 signups · 2 trips')
    expect(snapshot).toContain('Last 90 days')
    expect(snapshot).toContain('Explore · 0 views · 2 forks · Not available')
    expect(snapshot).toContain('does not measure visitor conversion')
  })

  it('distinguishes missing data, empty attribution, and genuine zero counts', () => {
    const partial = formatAdminFunnelSnapshot({
      capturedAt, lifetime: null, growth: null, attribution: [],
    })
    expect(partial.match(/^Unavailable$/gm)).toHaveLength(2)
    expect(partial).toContain('No recorded traffic')

    const zero = formatAdminFunnelSnapshot({
      capturedAt, lifetime: { views: 21, forks: 0 },
      growth: [{ week, signups: 0, trips: 0 }], attribution: null,
    })
    expect(zero).toContain('21 views · 0 forks · 0.0%')
    expect(zero).toContain('0 signups · 0 trips')
    expect(zero).toContain('Last 90 days\nUnavailable')
  })
})

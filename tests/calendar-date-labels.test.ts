import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { TrendChart } from '../src/components/TrendChart'
import { describePreLog } from '../src/lib/pubFunnel'
import { formatCalendarDate } from '../src/lib/visitDate'

afterEach(() => vi.unstubAllEnvs())

it.each([
  ['America/Los_Angeles', 9],
  ['Asia/Kolkata', 10],
] as const)('keeps a recorded day on its calendar date in %s', (zone, localDay) => {
  vi.stubEnv('TZ', zone)
  expect(new Date('2026-03-10T00:00:00Z').getDate()).toBe(localDay)

  const markup = renderToStaticMarkup(createElement(TrendChart, {
    points: [
      { day: '2026-03-10', views: 4, forks: 0, unlocks: 0 },
      { day: '2026-03-11', views: 1, forks: 0, unlocks: 0 },
    ],
    label: '2 days',
  }))

  expect(markup).toContain('Peak 4 route views on 10 Mar')
  expect(markup).toContain('>10 Mar</span>')
  expect(markup).toContain('>11 Mar</span>')
  expect(describePreLog({
    preLogViews: 2, preLogForks: 0, recordingSinceDay: '2026-03-10',
  })).toContain('recording began 10 Mar 2026')
})

it('preserves the date through a year boundary and respects the locale', () => {
  vi.stubEnv('TZ', 'America/Los_Angeles')
  const options = { day: 'numeric', month: 'short', year: 'numeric' } as const
  expect(formatCalendarDate('2027-01-01', options, 'en-US')).toBe('Jan 1, 2027')
  expect(formatCalendarDate('2027-01-01', options, 'en-IN')).toBe('1 Jan 2027')
})

it('rejects missing dates, impossible dates, and timestamps', () => {
  const options = { day: 'numeric', month: 'short' } as const
  for (const value of ['', null, '2026-02-29', '2026-03-10T12:00:00Z']) {
    expect(formatCalendarDate(value, options, 'en-IN')).toBeNull()
  }
})

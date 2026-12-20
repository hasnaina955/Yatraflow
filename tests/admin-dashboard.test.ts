import { describe, expect, it } from 'vitest'
import { seedData } from '../src/data/seed'
import type { ActivityEntry, CachedUser } from '../src/data/types'
import type { AdminAuditEntry } from '../src/store/store'
import {
  dailyActiveFrom,
  feedFrom,
  feedKindForAction,
  funnelFrom,
  healthFrom,
  kpisFrom,
  statesFromTrips,
  topRoutesFrom,
} from '../src/lib/adminDashboard'

const baseTrip = seedData.trips[0]
const basePub = seedData.published[0]

function trip(id: string, destinations: string[]) {
  return { ...baseTrip, id, destinations }
}

function pub(id: string, overrides: Partial<typeof basePub>) {
  return { ...basePub, id, ...overrides }
}

describe('statesFromTrips', () => {
  it('returns an empty list for no trips', () => {
    expect(statesFromTrips([])).toEqual([])
  })

  it('counts each state once per trip and skips unknown states', () => {
    const states = statesFromTrips([
      trip('a', ['Munnar, Kerala', 'Kochi, Kerala']),
      trip('b', ['Leh, Ladakh', 'Manali, Himachal Pradesh']),
      trip('c', ['Kathmandu, Nepal', 'Unknown Place']),
      trip('d', ['goa', 'Munnar, kl']),
      trip('e', ['Kerala']),
    ])
    expect(states).toEqual([
      { code: 'KL', name: 'Kerala', trips: 3 },
      { code: 'GA', name: 'Goa', trips: 1 },
      { code: 'HP', name: 'Himachal Pradesh', trips: 1 },
      { code: 'LA', name: 'Ladakh', trips: 1 },
    ])
  })
})

describe('topRoutesFrom', () => {
  it('returns an empty list for no publications', () => {
    expect(topRoutesFrom([])).toEqual([])
  })

  it('keeps the top three live routes by fork count', () => {
    const routes = topRoutesFrom([
      pub('a', { title: 'Route A', copies: 10, durationDays: 5, stateCodes: ['KL'] }),
      pub('b', { title: 'Route B', copies: 50, durationDays: 9, stateCodes: ['HP', 'LA'] }),
      pub('c', { title: 'Route C', copies: 30, durationDays: 1, stateCodes: ['KA'] }),
      pub('d', { title: 'Route D', copies: 20, durationDays: 0, stateCodes: undefined }),
      pub('gone', { title: 'Route Gone', copies: 99, unpublishedAt: 123 }),
    ])
    expect(routes.map(route => [route.rank, route.title, route.trips])).toEqual([
      [1, 'Route B', 50],
      [2, 'Route C', 30],
      [3, 'Route D', 20],
    ])
    expect(routes[0].region).toBe('Himachal Pradesh, Ladakh')
    expect(routes[0].length).toBe('9 days')
    expect(routes[1].length).toBe('1 day')
    expect(routes[2].region).toBe('Region not tracked')
    expect(routes[2].length).toBe('Length not tracked')
  })

  it('breaks ties by title and ignores unknown state codes', () => {
    const routes = topRoutesFrom([
      pub('b', { title: 'Beta', copies: 5, stateCodes: ['ZZ'] }),
      pub('a', { title: 'Alpha', copies: 5, stateCodes: ['KL'] }),
    ])
    expect(routes.map(route => route.title)).toEqual(['Alpha', 'Beta'])
    expect(routes[0].region).toBe('Kerala')
    expect(routes[1].region).toBe('Region not tracked')
  })
})

describe('funnelFrom', () => {
  it('returns empty steps and no weak step for empty input', () => {
    expect(funnelFrom([])).toEqual({ steps: [], weakestKey: null })
  })

  it('computes one-decimal ratios and names the weakest step', () => {
    const summary = funnelFrom([
      { key: 'views', label: 'Explore views', note: 'Lifetime', count: 1000 },
      { key: 'forks', label: 'Forked a route', note: 'Lifetime', count: 250 },
      { key: 'unlocked', label: 'Unlocked (paid)', note: 'Lifetime', count: 50 },
    ])
    expect(summary.steps.map(step => step.pctOfPrevious)).toEqual([null, 25, 20])
    expect(summary.weakestKey).toBe('unlocked')
    expect(summary.steps[0].count).toBe(1000)
  })

  it('rounds to one decimal place and keeps ratios above 100', () => {
    const summary = funnelFrom([
      { key: 'a', label: 'A', note: '', count: 3 },
      { key: 'b', label: 'B', note: '', count: 1 },
      { key: 'c', label: 'C', note: '', count: 2 },
    ])
    expect(summary.steps[1].pctOfPrevious).toBe(33.3)
    expect(summary.steps[2].pctOfPrevious).toBe(200)
    expect(summary.weakestKey).toBe('b')
  })

  it('returns no weak step when fewer than two steps have counts', () => {
    expect(funnelFrom([
      { key: 'a', label: 'A', note: '', count: 10 },
      { key: 'b', label: 'B', note: '', count: 0 },
    ]).weakestKey).toBeNull()
    expect(funnelFrom([
      { key: 'a', label: 'A', note: '', count: 0 },
      { key: 'b', label: 'B', note: '', count: 10 },
    ])).toEqual({
      steps: [
        { key: 'a', label: 'A', note: '', count: 0, pctOfPrevious: null },
        { key: 'b', label: 'B', note: '', count: 10, pctOfPrevious: null },
      ],
      weakestKey: null,
    })
  })

  it('uses null for a zero previous count and picks the earliest tied weak step', () => {
    const zeroPrev = funnelFrom([
      { key: 'a', label: 'A', note: '', count: 0 },
      { key: 'b', label: 'B', note: '', count: 5 },
      { key: 'c', label: 'C', note: '', count: 5 },
    ])
    expect(zeroPrev.steps[1].pctOfPrevious).toBeNull()
    expect(zeroPrev.steps[2].pctOfPrevious).toBe(100)
    expect(zeroPrev.weakestKey).toBe('c')

    const tied = funnelFrom([
      { key: 'a', label: 'A', note: '', count: 100 },
      { key: 'b', label: 'B', note: '', count: 50 },
      { key: 'c', label: 'C', note: '', count: 25 },
    ])
    expect(tied.weakestKey).toBe('b')
  })
})

describe('feedFrom', () => {
  const users: CachedUser[] = [
    {
      id: 'u1', kind: 'private', email: 'ruchi@example.com', createdAt: 1,
      profile: { name: 'Ruchi K', isCreator: true, creatorAvailable: false, languages: [], travelStyles: [] },
    },
    {
      id: 'u2', kind: 'private', email: 'meera@example.com', createdAt: 1,
      profile: { name: 'Meera S', isCreator: false, creatorAvailable: false, languages: [], travelStyles: [] },
    },
  ]

  it('returns an empty list for empty input', () => {
    expect(feedFrom([], [])).toEqual([])
  })

  it('maps audit actions to feed kinds', () => {
    expect(feedKindForAction('payment.captured')).toBe('money')
    expect(feedKindForAction('sale.refund')).toBe('money')
    expect(feedKindForAction('report.resolve')).toBe('report')
    expect(feedKindForAction('quota.warn')).toBe('system')
    expect(feedKindForAction('system.restart')).toBe('system')
    expect(feedKindForAction('user.disable')).toBe('activity')
  })

  it('merges both sources newest first and resolves actors and targets', () => {
    const audit: AdminAuditEntry[] = [
      { id: 'audit1', actorId: 'u1', action: 'user.disable', targetType: 'user', targetId: 'u2', detail: {}, at: 3000 },
      { id: 'audit2', actorId: 'u1', action: 'sale.captured', targetType: 'publication', targetId: 'pub1', detail: { amount_paid_inr: 299 }, at: 5000 },
      { id: 'audit3', actorId: 'u2', action: 'quota.warn', targetType: 'system', targetId: null, detail: {}, at: 1000 },
    ]
    const activity: ActivityEntry[] = [
      { id: 'act1', tripId: 't1', actorId: 'u2', verb: 'voted in', target: 'Kerala loop', at: 4000 },
      { id: 'act2', tripId: 't1', actorId: 'unknown', verb: 'joined', at: 2000 },
    ]
    const feed = feedFrom(audit, activity, users)
    expect(feed.map(item => item.id)).toEqual(['audit2', 'act1', 'audit1', 'act2', 'audit3'])
    expect(feed[0]).toMatchObject({
      kind: 'money', actor: 'Ruchi K', initials: 'RK', verb: 'sale.captured',
      target: 'pub1', amount: '₹299', at: new Date(5000).toISOString(),
    })
    expect(feed[1]).toMatchObject({
      kind: 'activity', actor: 'Meera S', initials: 'MS', verb: 'voted in',
      target: 'Kerala loop', amount: null,
    })
    expect(feed[2]).toMatchObject({ kind: 'activity', actor: 'Ruchi K', target: 'Meera S' })
    expect(feed[3]).toMatchObject({ actor: 'unknown', initials: 'UN', target: '', amount: null })
    expect(feed[4]).toMatchObject({ kind: 'system', target: 'system' })
  })

  it('caps the feed at 20 rows', () => {
    const activity: ActivityEntry[] = Array.from({ length: 25 }, (_, i) => ({
      id: `a${i}`, tripId: 't1', actorId: 'u1', verb: 'edited', at: 1000 + i,
    }))
    const feed = feedFrom([], activity, users)
    expect(feed).toHaveLength(20)
    expect(feed[0].id).toBe('a24')
    expect(feed[19].id).toBe('a5')
  })
})

describe('healthFrom', () => {
  it('marks every service untracked with no source', () => {
    const items = healthFrom()
    expect(items.length).toBeGreaterThanOrEqual(8)
    for (const item of items) {
      expect(item).toMatchObject({ value: null, note: 'Not tracked yet', status: 'untracked', pct: null })
    }
    expect(items.map(item => item.key)).toEqual([
      'places', 'routes', 'uptime', 'errorRate', 'database', 'osrm', 'mapTiles', 'ai',
    ])
  })

  it('reports Places and Routes quotas and keeps the rest untracked', () => {
    const items = healthFrom({
      places: { used: 18, allowance: 100 },
      routes: { used: 99, allowance: 100 },
      month: 'Dec',
    })
    const byKey = new Map(items.map(item => [item.key, item]))
    expect(byKey.get('places')).toEqual({
      key: 'places', label: 'Google Places', value: '18%',
      note: 'Dec quota · pauses at 80%', status: 'ok', pct: 18,
    })
    expect(byKey.get('routes')).toEqual({
      key: 'routes', label: 'Routes API', value: '99%',
      note: 'Dec quota', status: 'warn', pct: 99,
    })
    expect(byKey.get('uptime')).toMatchObject({ status: 'untracked', note: 'Not tracked yet', value: null })
  })

  it('warns from 60 percent and treats a zero allowance as untracked', () => {
    const items = healthFrom({
      places: { used: 60, allowance: 100 },
      routes: { used: 5, allowance: 0 },
    })
    const byKey = new Map(items.map(item => [item.key, item]))
    expect(byKey.get('places')).toMatchObject({ status: 'warn', pct: 60, value: '60%' })
    expect(byKey.get('routes')).toMatchObject({ status: 'untracked', pct: null, value: null, note: 'Not tracked yet' })
  })
})

describe('kpisFrom', () => {
  it('returns six tiles with null values for no source', () => {
    const tiles = kpisFrom()
    expect(tiles.map(tile => [tile.key, tile.label, tile.value, tile.delta, tile.window])).toEqual([
      ['accounts', 'Accounts', null, null, 'All time'],
      ['trips', 'Trips planned', null, null, 'All time'],
      ['published', 'Published routes', null, null, 'All time'],
      ['views', 'Explore views', null, null, 'All time'],
      ['forks', 'Forks', null, null, 'All time'],
      ['paidCreators', 'Paid to creators', null, null, 'All time'],
    ])
  })

  it('formats values, new deltas and the window label', () => {
    const tiles = kpisFrom({
      accounts: 8412,
      trips: 3106,
      published: 182,
      views: 41200,
      forks: 1930,
      paidToCreatorsInr: 184000,
      newAccounts: 214,
      newTrips: 12,
      newPublished: 9,
      windowDays: 30,
    })
    const byKey = new Map(tiles.map(tile => [tile.key, tile]))
    expect(byKey.get('accounts')).toMatchObject({ value: '8,412', delta: '214 new', window: 'Last 30 days' })
    expect(byKey.get('trips')).toMatchObject({ value: '3,106', delta: '12 new' })
    expect(byKey.get('published')).toMatchObject({ value: '182', delta: '9 new' })
    expect(byKey.get('views')).toMatchObject({ value: '41,200', delta: null })
    expect(byKey.get('forks')).toMatchObject({ value: '1,930', delta: null })
    expect(byKey.get('paidCreators')).toMatchObject({ value: '₹1.8L', delta: null })
  })

  it('leaves missing fields null while keeping present ones', () => {
    const tiles = kpisFrom({ accounts: 10, windowDays: 7 })
    expect(tiles[0]).toMatchObject({ value: '10', delta: null, window: 'Last 7 days' })
    expect(tiles[1].value).toBeNull()
    expect(tiles[5].value).toBeNull()
  })
})

describe('dailyActiveFrom', () => {
  const now = Date.UTC(2026, 11, 21, 12, 0, 0)
  const rows: ActivityEntry[] = [
    { id: 'a1', tripId: 't1', actorId: 'u1', verb: 'edited', at: Date.UTC(2026, 11, 21, 8) },
    { id: 'a2', tripId: 't1', actorId: 'u1', verb: 'voted', at: Date.UTC(2026, 11, 21, 9) },
    { id: 'a3', tripId: 't1', actorId: 'u2', verb: 'joined', at: Date.UTC(2026, 11, 21, 10) },
    { id: 'a4', tripId: 't1', actorId: 'u1', verb: 'edited', at: Date.UTC(2026, 11, 20, 10) },
    { id: 'a5', tripId: 't1', actorId: 'u3', verb: 'edited', at: Date.UTC(2026, 11, 1, 10) },
  ]

  it('returns an empty list when there is no source or no rows', () => {
    expect(dailyActiveFrom(undefined, 7, now)).toEqual([])
    expect(dailyActiveFrom(null, 7, now)).toEqual([])
    expect(dailyActiveFrom([], 7, now)).toEqual([])
  })

  it('counts distinct actors per UTC day and fills a window', () => {
    const days = dailyActiveFrom(rows, 7, now)
    expect(days).toHaveLength(7)
    expect(days[0]).toEqual({ date: '2026-12-15', active: 0 })
    expect(days[5]).toEqual({ date: '2026-12-20', active: 1 })
    expect(days[6]).toEqual({ date: '2026-12-21', active: 2 })
  })

  it('lists only days with activity when the window is all time', () => {
    expect(dailyActiveFrom(rows, 0, now)).toEqual([
      { date: '2026-12-01', active: 1 },
      { date: '2026-12-20', active: 1 },
      { date: '2026-12-21', active: 2 },
    ])
  })
})

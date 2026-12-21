import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { ActivityEntry, PrivateUser } from '../src/data/types'
import { adminUserRecords } from '../src/lib/adminDirectory'
import { recentAccountHistory } from '../src/components/admin/AdminUserDetails'
import {
  accountInitials,
  avatarBucketForId,
  buildAllActivitySeries,
  buildUserActivitySeries,
  computePeopleSegments,
  creatorEarnedTotals,
  filterAndSortPeople,
  formatJoinDate,
  formatRelativeTime,
  maskEmail,
  paginatePeople,
  peopleCsv,
  sparklineGeometry,
} from '../src/components/admin/AdminPeople'

const DAY = 86400000
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0)

function makeUser(overrides: Partial<PrivateUser> & { id: string; name?: string; email?: string; isCreator?: boolean; isDisabled?: boolean }): PrivateUser {
  const { id, name = 'Test User', email = 'test@example.com', isCreator = false, isDisabled = false, ...rest } = overrides
  return {
    id,
    kind: 'private',
    email,
    createdAt: rest.createdAt ?? NOW - 30 * DAY,
    profile: {
      name,
      isCreator,
      isDisabled,
      creatorAvailable: !isDisabled,
      languages: ['en'],
      travelStyles: ['balanced'],
      privacyPolicyVersion: null,
      ...rest.profile,
    },
  }
}

describe('AdminPeople pure helpers', () => {
  it('masks email addresses cleanly for the table', () => {
    expect(maskEmail('ruchi.k@gmail.com')).toBe('ruchi.k@…')
    expect(maskEmail('owner@yatraflow.in')).toBe('owner@…')
    expect(maskEmail('   ')).toBe('Unavailable')
    expect(maskEmail('plain')).toBe('plain')
  })

  it('derives deterministic initials and avatar color buckets', () => {
    expect(accountInitials('Has9')).toBe('HA')
    expect(accountInitials('Ruchi K')).toBe('RK')
    expect(accountInitials('  Priya   Varghese ')).toBe('PV')
    expect(accountInitials('')).toBe('?')
    const bucket = avatarBucketForId('user-1')
    expect(bucket).toBeGreaterThanOrEqual(0)
    expect(bucket).toBeLessThan(6)
    expect(avatarBucketForId('user-1')).toBe(bucket)
  })

  it('formats join dates and relative times honestly', () => {
    expect(formatJoinDate(Date.UTC(2026, 7, 3))).toBe('3 Aug 2026')
    expect(formatJoinDate(0)).toBe('Unavailable')
    expect(formatJoinDate(Number.NaN)).toBe('Unavailable')
    expect(formatRelativeTime(NOW - 20_000, NOW)).toBe('now')
    expect(formatRelativeTime(NOW - 5 * 60_000, NOW)).toBe('5 min')
    expect(formatRelativeTime(NOW - 3 * 3600_000, NOW)).toBe('3 h')
    expect(formatRelativeTime(NOW - 4 * DAY, NOW)).toBe('4 d')
    expect(formatRelativeTime(NOW - 21 * DAY, NOW)).toBe('3 wk')
  })

  it('computes segment counts accurately', () => {
    const accounts = [
      makeUser({ id: '1', name: 'A', isCreator: true, createdAt: NOW - 2 * DAY }),
      makeUser({ id: '2', name: 'B', isDisabled: true, createdAt: NOW - 40 * DAY }),
      makeUser({ id: '3', name: 'C', isCreator: true, isDisabled: true, createdAt: NOW - 1 * DAY }),
      makeUser({ id: '4', name: 'D', createdAt: NOW - 10 * DAY }),
    ]
    expect(computePeopleSegments(accounts, NOW)).toEqual({
      all: 4,
      enabled: 2,
      creator: 2,
      disabled: 2,
      new: 2,
    })
  })

  it('filters by segment and query and sorts by trips/name/date', () => {
    const accounts = [
      makeUser({ id: 'a', name: 'Zara', email: 'zara@ex.com', createdAt: NOW - 2 * DAY }),
      makeUser({ id: 'b', name: 'Anand', email: 'anand@ex.com', isCreator: true, createdAt: NOW - 20 * DAY }),
      makeUser({ id: 'c', name: 'Karan', email: 'karan@ex.com', isDisabled: true, createdAt: NOW - 10 * DAY }),
    ]
    const owned = new Map([['a', 1], ['b', 9], ['c', 3]])

    expect(filterAndSortPeople(accounts, { q: '', segment: 'enabled', sort: 'newest', ownedCounts: owned, tripsReady: true, now: NOW }).map(u => u.id)).toEqual(['a', 'b'])
    expect(filterAndSortPeople(accounts, { q: '', segment: 'creator', sort: 'newest', ownedCounts: owned, tripsReady: true, now: NOW }).map(u => u.id)).toEqual(['b'])
    expect(filterAndSortPeople(accounts, { q: '', segment: 'disabled', sort: 'newest', ownedCounts: owned, tripsReady: true, now: NOW }).map(u => u.id)).toEqual(['c'])
    expect(filterAndSortPeople(accounts, { q: '', segment: 'new', sort: 'newest', ownedCounts: owned, tripsReady: true, now: NOW }).map(u => u.id)).toEqual(['a'])
    expect(filterAndSortPeople(accounts, { q: 'ANAND@', segment: 'all', sort: 'newest', ownedCounts: owned, tripsReady: true, now: NOW }).map(u => u.id)).toEqual(['b'])
    expect(filterAndSortPeople(accounts, { q: '', segment: 'all', sort: 'name', ownedCounts: owned, tripsReady: true, now: NOW }).map(u => u.id)).toEqual(['b', 'c', 'a'])
    expect(filterAndSortPeople(accounts, { q: '', segment: 'all', sort: 'trips', ownedCounts: owned, tripsReady: true, now: NOW }).map(u => u.id)).toEqual(['b', 'c', 'a'])
    expect(filterAndSortPeople(accounts, { q: '', segment: 'all', sort: 'trips', ownedCounts: owned, tripsReady: false, now: NOW }).map(u => u.id)).toEqual(['a', 'c', 'b'])
  })

  it('paginates rows and clamps out-of-range pages', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7]
    expect(paginatePeople(rows, 1, 6)).toEqual({ items: [1, 2, 3, 4, 5, 6], page: 1, pageCount: 2, start: 1, end: 6 })
    expect(paginatePeople(rows, 9, 6)).toEqual({ items: [7], page: 2, pageCount: 2, start: 7, end: 7 })
    expect(paginatePeople([], 1, 6)).toEqual({ items: [], page: 1, pageCount: 1, start: 0, end: 0 })
  })

  it('builds 14-day activity series and sparkline geometry', () => {
    const activity: ActivityEntry[] = [
      { id: '1', tripId: 't1', actorId: 'u1', verb: 'edited', at: NOW },
      { id: '2', tripId: 't1', actorId: 'u1', verb: 'voted', at: NOW - 2 * DAY },
      { id: '3', tripId: 't1', actorId: 'u1', verb: 'old', at: NOW - 20 * DAY },
      { id: '4', tripId: 't1', actorId: 'u2', verb: 'joined', at: NOW - DAY },
    ]
    const s1 = buildUserActivitySeries('u1', activity, 14, NOW)
    expect(s1).toHaveLength(14)
    expect(s1[13]).toBe(1)
    expect(s1[11]).toBe(1)
    expect(s1.reduce((a, b) => a + b, 0)).toBe(2)

    const all = buildAllActivitySeries(activity, 14, NOW)
    expect(all.size).toBe(2)
    const geom = sparklineGeometry(s1, 110, 26, 3)
    expect(geom.line.startsWith('M0.0 ')).toBe(true)
    expect(geom.area).toContain('Z')
    expect(geom.total).toBe(2)
  })

  it('keeps the latest ten events from each source even when all the admin actions are older', () => {
    const activity = Array.from({ length: 13 }, (_, i) => ({
      id: 'act-' + i, tripId: 't1', actorId: 'u1', verb: 'Edited', target: 'a stop', at: NOW + i,
    }))
    const audit = Array.from({ length: 12 }, (_, i) => ({
      id: 'audit-' + i, actorId: i === 11 ? 'u1' : 'admin', targetType: 'user', targetId: 'u1',
      action: 'user.set_creator', detail: {}, at: NOW - DAY + i,
    }))
    const records = adminUserRecords('u1', [], [], activity, audit)
    const recent = recentAccountHistory(records, 'u1')
    expect(recent.activity).toHaveLength(10)
    expect(recent.activity[0]).toMatchObject({ id: 'act-12', text: 'Edited a stop' })
    expect(recent.activity[9].id).toBe('act-3')
    expect(recent.audit).toHaveLength(10)
    expect(recent.audit[0]).toMatchObject({ id: 'audit-11', text: 'Changed creator access · By this account' })
    expect(recent.audit[9]).toMatchObject({ id: 'audit-2', text: 'Changed creator access · On this account' })
    expect(recentAccountHistory({ activity: [], audit }, 'u1').activity).toEqual([])
    expect(recentAccountHistory({ activity, audit: [] }, 'u1').audit).toEqual([])
  })

  it('separates history read states and retries the right source', () => {
    const drawer = readFileSync(new URL('../src/components/admin/AdminUserDetails.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(drawer).toContain('rowsView(read, items.length)')
    expect(drawer).toContain("view === 'kept'")
    expect(drawer).toContain("view === 'empty'")
    expect(drawer).toContain("read === 'reading'")
    expect(drawer).toContain("read === 'failed'")
    expect(drawer).toMatch(/read=\{activityRead\} items=\{recent\.activity\}[\s\S]{0,140}runOperation\('activity', rereadTrips\)/)
    expect(drawer).toMatch(/read=\{auditRead\} items=\{recent\.audit\}[\s\S]{0,140}runOperation\('audit', refreshAdminAuditNow\)/)
  })

  it('exports RFC 4180 CSV with masked emails and neutralized formulas', () => {
    const accounts = [
      makeUser({
        id: 'u1',
        name: '=SUM(A1)',
        email: 'ruchi.k@gmail.com',
        isCreator: true,
        createdAt: Date.UTC(2026, 7, 3),
      }),
    ]
    const csv = peopleCsv(accounts, new Map([['u1', 9]]), true)
    const lines = csv.split('\r\n')
    expect(lines[0]).toBe('id,name,email_masked,status,is_creator,owned_trips,joined_at')
    expect(lines[1]).toContain("'=SUM(A1)")
    expect(lines[1]).toContain('ruchi.k@…')
    expect(lines[1]).not.toContain('gmail.com')
    expect(lines[1]).toContain(',active,true,9,')
  })

  it('computes creator earnings per creator via shared fee ladder', () => {
    const totals = creatorEarnedTotals([
      { grantedAt: NOW - DAY, amountPaidInr: 1000, pubId: 'p1', creatorId: 'c1' },
      { grantedAt: NOW - 2 * DAY, amountPaidInr: 500, pubId: 'p2', creatorId: 'c1' },
      { grantedAt: NOW - DAY, amountPaidInr: 2000, pubId: 'p3', creatorId: 'c2' },
    ])
    expect(totals.get('c1')?.grossInr).toBe(1500)
    expect(totals.get('c1')?.netInr).toBeLessThanOrEqual(1500)
    expect(totals.get('c2')?.salesCount).toBe(1)
  })

  it('seeds search query from initialQuery and exposes the Enabled segment', () => {
    const src = readFileSync(new URL('../src/components/admin/AdminPeople.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/initialQuery\?:\s*string/)
    expect(src).toMatch(/const \[q,\s*setQ\] = useState\(initialQuery\)/)
    expect(src).toMatch(/\['enabled',\s*'Enabled',\s*counts\.enabled\]/)
    expect(src).toMatch(/setPage\(1\)/)
  })
})

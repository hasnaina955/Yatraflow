// ============ Admin People · Accounts table & helpers ============
import '../../styles/pages/admin-people.css'
import { useCallback, useMemo, useState } from 'react'
import {
  ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, MoreHorizontal, Search, Sparkles, Users,
} from 'lucide-react'
import type { ActivityEntry, PrivateUser, Trip } from '../../data/types'
import { compareAdminNames, countOwnedTrips } from '../../lib/adminDirectory'
import { DAY_MS } from '../../lib/dayCount'
import { buildSalesLedger } from '../../lib/earnings'
import { staggerStep } from '../../lib/motion'
import { rowsView, sliceState } from '../../lib/readState'
import { useAdminRevenue } from '../../lib/useAdminRevenue'
import type { PlatformSale } from '../../lib/adminStats'
import { privateUser, resumeSync, useDb, useSessionUserId } from '../../store/store'
import { EmptyState } from '../ui'
import { StateBlock } from '../page/StateBlock'
import { AdminListSelect } from './AdminListSelect'
import { AdminUserDetails, type CreatorEarnedState } from './AdminUserDetails'

const ACTIVITY_DAYS = 14
const OVERVIEW_PAGE_SIZE = 6
const FULL_PAGE_SIZE = 20

export const PEOPLE_SORTS = [
  ['newest', 'Newest accounts'],
  ['oldest', 'Oldest accounts'],
  ['name', 'Name A–Z'],
  ['trips', 'Most owned trips'],
] as const

export type PeopleSort = (typeof PEOPLE_SORTS)[number][0]
export type PeopleSegment = 'all' | 'enabled' | 'creator' | 'disabled' | 'new'

export interface PeopleSegmentCounts {
  all: number
  enabled: number
  creator: number
  disabled: number
  new: number
}

export interface SparklineGeometry {
  line: string
  area: string
  lastX: number
  lastY: number
  max: number
  total: number
}

const JOIN_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** Mask an email address for table display (e.g. "ruchi.k@gmail.com" -> "ruchi.k@…"). */
export function maskEmail(email: string): string {
  const clean = email.trim()
  if (!clean) return 'Unavailable'
  const at = clean.indexOf('@')
  if (at <= 0) return clean.length > 10 ? `${clean.slice(0, 8)}…` : clean
  return `${clean.slice(0, at)}@…`
}

/** Deterministic two-letter initials (handles single-word names like "Has9" -> "HA"). */
export function accountInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

/** Deterministic avatar color bucket (0..5) from an account ID. */
export function avatarBucketForId(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0) % 6
}

/** Format an epoch timestamp as "3 Aug 2026" (UTC). */
export function formatJoinDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Unavailable'
  return JOIN_DATE_FMT.format(new Date(ms))
}

/** Format a compact relative age ("now", "4 m", "3 h", "5 d", "2 wk"). */
export function formatRelativeTime(ms: number, now = Date.now()): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Unavailable'
  const diff = Math.max(0, now - ms)
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.floor(hours / 24)
  if (days < 14) return `${days} d`
  const weeks = Math.floor(days / 7)
  if (weeks < 8) return `${weeks} wk`
  return formatJoinDate(ms)
}

/** Compute real segment counts from private account rows. */
export function computePeopleSegments(
  accounts: readonly PrivateUser[],
  now = Date.now(),
): PeopleSegmentCounts {
  const weekCutoff = now - 7 * DAY_MS
  let enabled = 0
  let creator = 0
  let disabled = 0
  let newCount = 0
  for (const u of accounts) {
    if (!u.profile.isDisabled) enabled += 1
    if (u.profile.isCreator) creator += 1
    if (u.profile.isDisabled) disabled += 1
    if (u.createdAt >= weekCutoff && u.createdAt <= now + DAY_MS) newCount += 1
  }
  return { all: accounts.length, enabled, creator, disabled, new: newCount }
}

/** Filter and sort private account rows for the table. */
export function filterAndSortPeople(
  accounts: readonly PrivateUser[],
  options: {
    q: string
    segment: PeopleSegment
    sort: PeopleSort
    ownedCounts: ReadonlyMap<string, number>
    tripsReady: boolean
    now?: number
  },
): PrivateUser[] {
  const { q, segment, sort, ownedCounts, tripsReady, now = Date.now() } = options
  const needle = q.trim().toLowerCase()
  const weekCutoff = now - 7 * DAY_MS
  return accounts
    .filter(account => {
      if (segment === 'enabled' && account.profile.isDisabled) return false
      if (segment === 'creator' && !account.profile.isCreator) return false
      if (segment === 'disabled' && !account.profile.isDisabled) return false
      if (segment === 'new' && (account.createdAt < weekCutoff || account.createdAt > now + DAY_MS)) return false
      if (!needle) return true
      return `${account.profile.name} ${account.email} ${account.id}`.toLowerCase().includes(needle)
    })
    .sort((a, b) => {
      if (sort === 'name') return compareAdminNames(a.profile.name, b.profile.name) || b.createdAt - a.createdAt
      if (sort === 'oldest') return a.createdAt - b.createdAt
      if (sort === 'trips' && tripsReady) {
        return (ownedCounts.get(b.id) ?? 0) - (ownedCounts.get(a.id) ?? 0) || b.createdAt - a.createdAt
      }
      return b.createdAt - a.createdAt
    })
}

/** Clamp page index and slice rows for display. */
export function paginatePeople<T>(
  rows: readonly T[],
  requestedPage: number,
  pageSize: number,
): { items: T[]; page: number; pageCount: number; start: number; end: number } {
  const safeSize = Math.max(1, Math.floor(pageSize))
  const pageCount = Math.max(1, Math.ceil(rows.length / safeSize))
  const page = Math.min(Math.max(1, Math.floor(requestedPage)), pageCount)
  if (rows.length === 0) {
    return { items: [], page: 1, pageCount: 1, start: 0, end: 0 }
  }
  const offset = (page - 1) * safeSize
  const items = rows.slice(offset, offset + safeSize)
  return { items, page, pageCount, start: offset + 1, end: offset + items.length }
}

function utcDayIndex(ms: number): number {
  return Math.floor(ms / DAY_MS)
}

/** Count only days with activity, then fill missing UTC days for the sparkline. */
function activityDays(activity: readonly ActivityEntry[], count: number, now: number, onlyUser?: string) {
  const firstDay = utcDayIndex(now) - (count - 1)
  const byUser = new Map<string, Map<number, number>>()
  for (const entry of activity) {
    if (!entry.actorId || !Number.isFinite(entry.at)) continue
    if (onlyUser !== undefined && entry.actorId !== onlyUser) continue
    const idx = utcDayIndex(entry.at) - firstDay
    if (idx < 0 || idx >= count) continue
    let buckets = byUser.get(entry.actorId)
    if (!buckets) {
      buckets = new Map<number, number>()
      byUser.set(entry.actorId, buckets)
    }
    buckets.set(idx, (buckets.get(idx) ?? 0) + 1)
  }
  return byUser
}

function dailySeries(buckets: ReadonlyMap<number, number> | undefined, count: number): number[] {
  return Array.from({ length: count }, (_, day) => buckets?.get(day) ?? 0)
}

export function buildUserActivitySeries(
  userId: string,
  activity: readonly ActivityEntry[],
  days: number,
  now = Date.now(),
): number[] {
  const count = Math.max(1, Math.floor(days))
  return dailySeries(activityDays(activity, count, now, userId).get(userId), count)
}

export function buildAllActivitySeries(
  activity: readonly ActivityEntry[],
  days: number,
  now = Date.now(),
): Map<string, number[]> {
  const count = Math.max(1, Math.floor(days))
  const result = new Map<string, number[]>()
  for (const [id, buckets] of activityDays(activity, count, now)) {
    result.set(id, dailySeries(buckets, count))
  }
  return result
}

/** Build normalized SVG path geometry for a sparkline. Path uses pathLength="1" for stroke draw. */
export function sparklineGeometry(
  values: readonly number[],
  width: number,
  height: number,
  padY = 3,
): SparklineGeometry {
  const n = values.length
  const total = values.reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0)
  if (n === 0) {
    return { line: '', area: '', lastX: 0, lastY: height - padY, max: 0, total: 0 }
  }
  const max = Math.max(0, ...values)
  const usableH = Math.max(1, height - padY * 2)
  const coords = values.map((v, i) => {
    const x = n === 1 ? width / 2 : (i / (n - 1)) * width
    const ratio = max > 0 ? Math.max(0, v) / max : 0
    const y = height - padY - ratio * usableH
    return [x, y] as const
  })
  const line = coords
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ')
  const [lastX, lastY] = coords[coords.length - 1]
  const area = `${line} L${width.toFixed(1)} ${height.toFixed(1)} L0.0 ${height.toFixed(1)} Z`
  return { line, area, lastX, lastY, max, total }
}

/** Compute creator earnings per creatorId using the shared per-creator fee ladder. */
export function creatorEarnedTotals(
  sales: readonly PlatformSale[],
): Map<string, { netInr: number; grossInr: number; salesCount: number }> {
  const byCreator = new Map<string, PlatformSale[]>()
  for (const row of sales) {
    const list = byCreator.get(row.creatorId)
    if (list) list.push(row)
    else byCreator.set(row.creatorId, [row])
  }
  const result = new Map<string, { netInr: number; grossInr: number; salesCount: number }>()
  for (const [creatorId, rows] of byCreator) {
    const ledger = buildSalesLedger(rows, id => id)
    result.set(creatorId, {
      netInr: ledger.netInr,
      grossInr: ledger.grossInr,
      salesCount: ledger.rows.length,
    })
  }
  return result
}

function csvField(value: string): string {
  const safe = /^[=+@-]/.test(value) ? `'${value}` : value
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`
  return safe
}

/** RFC 4180 CSV export for the filtered account list (emails masked, formula-safe). */
export function peopleCsv(
  rows: readonly PrivateUser[],
  ownedCounts: ReadonlyMap<string, number>,
  tripsReady: boolean,
): string {
  const header = 'id,name,email_masked,status,is_creator,owned_trips,joined_at'
  const lines = rows.map(row => [
    row.id,
    row.profile.name,
    maskEmail(row.email),
    row.profile.isDisabled ? 'disabled' : 'active',
    row.profile.isCreator ? 'true' : 'false',
    tripsReady ? String(ownedCounts.get(row.id) ?? 0) : '',
    Number.isFinite(row.createdAt) && row.createdAt > 0 ? new Date(row.createdAt).toISOString() : '',
  ].map(csvField).join(','))
  return [header, ...lines].join('\r\n')
}

function downloadCsv(csv: string, filename: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => { URL.revokeObjectURL(url) }, 1000)
}

function ActivitySparkline({ values, step }: { values: readonly number[]; step: number }) {
  const geom = useMemo(() => sparklineGeometry(values, 110, 26, 3), [values])
  const label = `${geom.total} action${geom.total === 1 ? '' : 's'} in the last 14 days`
  return (
    <svg
      className="adm-ppl-spark"
      viewBox="0 0 110 26"
      role="img"
      aria-label={label}
      style={{ '--adm-step': step } as React.CSSProperties}
    >
      {geom.area && <path className="adm-ppl-spark-area" d={geom.area} />}
      {geom.line && <path className="adm-ppl-spark-line" pathLength={1} d={geom.line} />}
    </svg>
  )
}

export function AdminPeopleAvatar({
  user,
  size = 'md',
}: {
  user: Pick<PrivateUser, 'id' | 'profile'>
  size?: 'md' | 'lg'
}) {
  const cls = `adm-ppl-avatar${size === 'lg' ? ' adm-ppl-avatar--lg' : ''} adm-ppl-avatar--${avatarBucketForId(user.id)}`
  if (user.profile.avatarUrl) {
    const px = size === 'lg' ? 64 : 38
    return <img className={cls} src={user.profile.avatarUrl} alt="" width={px} height={px} />
  }
  return <span className={cls} aria-hidden="true">{accountInitials(user.profile.name)}</span>
}

function maxOwnedTrips(ownedCounts: ReadonlyMap<string, number>, accounts: readonly PrivateUser[]): number {
  let max = 0
  for (const u of accounts) {
    const n = ownedCounts.get(u.id) ?? 0
    if (n > max) max = n
  }
  return max
}

export function AdminPeople({ variant, initialQuery = '' }: { variant: 'overview' | 'full'; initialQuery?: string }) {
  const db = useDb()
  const meId = useSessionUserId()
  const [q, setQ] = useState(initialQuery)
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery)
  const [segment, setSegment] = useState<PeopleSegment>('all')
  const [sort, setSort] = useState<PeopleSort>('newest')
  const [page, setPage] = useState(1)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [selectedUserSnapshot, setSelectedUserSnapshot] = useState<PrivateUser | null>(null)
  const [readRetrying, setReadRetrying] = useState(false)
  const revenue = useAdminRevenue(true)

  if (prevInitialQuery !== initialQuery) {
    setPrevInitialQuery(initialQuery)
    setQ(initialQuery)
    setPage(1)
  }

  const revenueTotals = useMemo(
    () => (revenue.status === 'ready' ? creatorEarnedTotals(revenue.rows) : null),
    [revenue],
  )

  const accounts = useMemo(() => db.users.filter(privateUser), [db.users])
  const ownedCounts = useMemo(() => countOwnedTrips(db.trips as readonly Trip[]), [db.trips])
  const tripsRead = sliceState(db.sliceReads, 'trips')
  const tripsReady = tripsRead === 'ready'
  const activityRead = sliceState(db.sliceReads, 'activity')
  const activityByUser = useMemo(
    () => (activityRead === 'ready' ? buildAllActivitySeries(db.activity, ACTIVITY_DAYS) : new Map<string, number[]>()),
    [activityRead, db.activity],
  )
  // Omit the 14-day activity column unless real activity data loaded and has at least one row.
  const showActivityColumn = activityRead === 'ready' && activityByUser.size > 0
  const maxTrips = useMemo(() => maxOwnedTrips(ownedCounts, accounts), [ownedCounts, accounts])

  const counts = useMemo(() => computePeopleSegments(accounts), [accounts])
  const users = useMemo(
    () => filterAndSortPeople(accounts, { q, segment, sort, ownedCounts, tripsReady }),
    [accounts, ownedCounts, q, segment, sort, tripsReady],
  )

  const pageSize = variant === 'overview' ? OVERVIEW_PAGE_SIZE : FULL_PAGE_SIZE
  const paged = useMemo(() => paginatePeople(users, page, pageSize), [users, page, pageSize])
  const currentUser = accounts.find(account => account.id === selectedUserId)
  const selectedUser = currentUser ?? (selectedUserSnapshot?.id === selectedUserId ? selectedUserSnapshot : null)

  const adminProfilesRead = sliceState(db.sliceReads, 'admin profiles')
  const usersView = rowsView(adminProfilesRead, users.length)

  const openDetails = useCallback((account: PrivateUser) => {
    setSelectedUserId(account.id)
    setSelectedUserSnapshot(account)
  }, [])
  const closeDetails = useCallback(() => {
    setSelectedUserId(null)
    setSelectedUserSnapshot(null)
  }, [])
  const handleDeleted = useCallback((deletedId: string) => {
    setSelectedUserId(curr => (curr === deletedId ? null : curr))
    setSelectedUserSnapshot(curr => (curr?.id === deletedId ? null : curr))
  }, [])

  const retryUsers = () => {
    setReadRetrying(true)
    void resumeSync().catch(() => { /* Keep the failed read and its retry visible. */ })
      .finally(() => { setReadRetrying(false) })
  }

  const toggleJoinedSort = () => {
    setSort(prev => (prev === 'newest' ? 'oldest' : 'newest'))
    setPage(1)
  }

  const handleSegment = (next: PeopleSegment) => {
    setSegment(next)
    setPage(1)
  }

  const handleSearch = (value: string) => {
    setQ(value)
    setPage(1)
  }

  const handleSort = (next: PeopleSort) => {
    setSort(next)
    setPage(1)
  }

  const earnedForUser = (userId: string): CreatorEarnedState => {
    if (revenue.status === 'loading') return { status: 'loading' }
    if (revenue.status === 'error') return { status: 'error', reason: revenue.message }
    if (revenue.truncated) {
      return { status: 'error', reason: 'Exceeds 1,000-sale read cap' }
    }
    const row = revenueTotals?.get(userId)
    return {
      status: 'ready',
      netInr: row?.netInr ?? 0,
      grossInr: row?.grossInr ?? 0,
      salesCount: row?.salesCount ?? 0,
    }
  }

  const segmentItems: Array<[PeopleSegment, string, number]> = [
    ['all', 'All accounts', counts.all],
    ['enabled', 'Enabled', counts.enabled],
    ['disabled', 'Disabled', counts.disabled],
    ['creator', 'Creators', counts.creator],
    ['new', 'New this week', counts.new],
  ]

  return (
    <section className="adm-ppl-card" aria-label="Accounts">
      <div className="adm-ppl-head">
        <div className="adm-ppl-heading">
          <span className="adm-ppl-eyebrow">People</span>
          <h2 className="adm-ppl-title">Accounts</h2>
        </div>
        <div className="adm-ppl-toolbar">
          <label className="adm-ppl-search">
            <Search size={15} className="adm-ppl-search-icon" aria-hidden />
            <input
              className="adm-ppl-search-input"
              type="search"
              value={q}
              onChange={e => { handleSearch(e.target.value) }}
              placeholder="Name, email or ID"
              aria-label="Search accounts"
            />
          </label>
          <div className="adm-ppl-sort">
            <AdminListSelect
              label="Sort"
              name="Sort accounts"
              value={sort}
              options={PEOPLE_SORTS}
              onChange={handleSort}
            />
          </div>
          <button
            type="button"
            className="adm-ppl-export"
            disabled={users.length === 0 || adminProfilesRead !== 'ready'}
            onClick={() => { downloadCsv(peopleCsv(users, ownedCounts, tripsReady), 'yatraflow-accounts.csv') }}
          >
            <Download size={15} aria-hidden />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <div className="adm-ppl-segments" role="group" aria-label="Account segments">
        {segmentItems.map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            className={`adm-ppl-seg${segment === key ? ' is-active' : ''}`}
            aria-pressed={segment === key}
            onClick={() => { handleSegment(key) }}
          >
            <span>{label}</span>
            <span className="adm-ppl-seg-count">
              {adminProfilesRead === 'ready' ? count.toLocaleString('en-IN') : '-'}
            </span>
          </button>
        ))}
      </div>

      {accounts.length > 0 && (!tripsReady || activityRead === 'failed') && (
        <div className="adm-ppl-read-note">
          <p className="adm-ppl-hint" role="status">
            {tripsRead === 'reading' && 'Loading trip counts. '}
            {tripsRead === 'failed' && 'Trip counts are unavailable. '}
            {sort === 'trips' && !tripsReady && 'Showing newest accounts first. '}
            {activityRead === 'failed' && 'Trip activity is unavailable.'}
          </p>
          {(tripsRead === 'failed' || activityRead === 'failed') && (
            <button type="button" className="adm-drawer-btn" disabled={readRetrying} onClick={retryUsers}>
              {readRetrying ? 'Trying…' : 'Try again'}
            </button>
          )}
        </div>
      )}

      {usersView === 'kept' && (
        <StateBlock
          kind="kept"
          size="compact"
          title="Could not refresh accounts."
          body="Showing the last loaded rows."
          actions={(
            <button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryUsers}>
              {readRetrying ? 'Trying…' : 'Try again'}
            </button>
          )}
        />
      )}

      {usersView === 'failed' ? (
        <StateBlock
          kind="failed"
          size="compact"
          title="Could not load accounts."
          body="Nothing has been lost."
          actions={(
            <button type="button" className="btn btn-outline btn-sm" disabled={readRetrying} onClick={retryUsers}>
              {readRetrying ? 'Trying…' : 'Try again'}
            </button>
          )}
        />
      ) : usersView === 'reading' ? (
        <StateBlock kind="loading" size="compact" title="Loading accounts…" />
      ) : usersView === 'empty' ? (
        accounts.length === 0 ? (
          <EmptyState
            icon={<Users size={38} aria-hidden />}
            title="No accounts yet"
            body="New accounts appear here after people sign up."
          />
        ) : (
          <EmptyState
            icon={<Users size={38} aria-hidden />}
            title="No accounts match"
            body="Clear the search or pick another segment."
          />
        )
      ) : (
        <>
          <div className={`adm-ppl-cols${showActivityColumn ? '' : ' no-activity'}`}>
            <span className="adm-ppl-col-label">Account</span>
            <button
              type="button"
              className={`adm-ppl-col-sort${sort === 'newest' || sort === 'oldest' ? ' is-active' : ''}`}
              onClick={toggleJoinedSort}
              aria-label={sort === 'newest' ? 'Show oldest accounts first' : 'Show newest accounts first'}
            >
              <span>Joined</span>
              {sort === 'oldest' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
            </button>
            <span className="adm-ppl-col-label">Owned trips</span>
            <span className="adm-ppl-col-label">Flags</span>
            {showActivityColumn && <span className="adm-ppl-col-label">Activity 14 d</span>}
            <span className="adm-ppl-col-label">Status</span>
            <span className="adm-ppl-col-label" />
          </div>

          <div className="adm-ppl-rows" role="list" aria-label="Accounts list">
            {paged.items.map((u, idx) => {
              const owned = ownedCounts.get(u.id) ?? 0
              const pct = maxTrips > 0 ? Math.round((owned / maxTrips) * 100) : 0
              const isSelected = u.id === selectedUserId
              const isMe = u.id === meId
              const isDisabled = Boolean(u.profile.isDisabled)
              const series = activityByUser.get(u.id) ?? new Array<number>(ACTIVITY_DAYS).fill(0)
              const step = staggerStep(idx)

              return (
                <div
                  key={u.id}
                  role="listitem"
                  className={`adm-ppl-row${showActivityColumn ? '' : ' no-activity'}${isSelected ? ' is-selected' : ''}${isDisabled ? ' is-disabled' : ''}`}
                  style={{ '--adm-step': step } as React.CSSProperties}
                >
                  <div className="adm-ppl-cell adm-ppl-cell--account">
                    <button
                      type="button"
                      className="adm-ppl-account-btn"
                      aria-label={`View account details for ${u.profile.name}`}
                      onClick={() => { openDetails(u) }}
                    >
                      <AdminPeopleAvatar user={u} />
                      <span className="adm-ppl-identity">
                        <span className="adm-ppl-name">{u.profile.name}</span>
                        <span className="adm-ppl-email">{maskEmail(u.email)}</span>
                      </span>
                    </button>
                  </div>

                  <div className="adm-ppl-cell adm-ppl-cell--joined">
                    <span className="adm-ppl-cell-label">Joined</span>
                    <span className="adm-ppl-joined">{formatJoinDate(u.createdAt)}</span>
                  </div>

                  <div className="adm-ppl-cell adm-ppl-cell--trips">
                    <span className="adm-ppl-cell-label">Owned trips</span>
                    {tripsReady ? (
                      <div className="adm-ppl-trips">
                        <div className="adm-ppl-bar-track" aria-hidden="true">
                          <div className="adm-ppl-bar-fill" style={{ width: `${pct}%`, '--adm-step': step } as React.CSSProperties} />
                        </div>
                        <span className="adm-ppl-trips-count">{owned}</span>
                      </div>
                    ) : (
                      <span className="adm-ppl-trips-na">{tripsRead === 'reading' ? 'Loading…' : 'Unavailable'}</span>
                    )}
                  </div>

                  <div className="adm-ppl-cell adm-ppl-cell--flags">
                    <span className="adm-ppl-cell-label">Flags</span>
                    <span className="adm-ppl-flags">
                      {isMe && <span className="adm-ppl-pill adm-ppl-pill--admin">Admin · You</span>}
                      {u.profile.isCreator && <span className="adm-ppl-pill adm-ppl-pill--creator"><Sparkles size={12} aria-hidden />Creator</span>}
                    </span>
                  </div>

                  {showActivityColumn && (
                    <div className="adm-ppl-cell adm-ppl-cell--spark">
                      <span className="adm-ppl-cell-label">Activity 14 d</span>
                      <ActivitySparkline values={series} step={step} />
                    </div>
                  )}

                  <div className="adm-ppl-cell adm-ppl-cell--status">
                    <span className="adm-ppl-cell-label">Status</span>
                    <span className={`adm-ppl-pill ${isDisabled ? 'adm-ppl-pill--disabled' : 'adm-ppl-pill--active'}`}>
                      <span className="adm-ppl-dot" aria-hidden="true" />
                      {isDisabled ? 'Disabled' : 'Active'}
                    </span>
                  </div>

                  <div className="adm-ppl-cell adm-ppl-cell--more">
                    <button
                      type="button"
                      className="adm-ppl-more-btn"
                      aria-label={`Open actions for ${u.profile.name}`}
                      onClick={() => { openDetails(u) }}
                    >
                      <MoreHorizontal size={18} aria-hidden />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="adm-ppl-footer">
            <span role="status">
              Showing {paged.start.toLocaleString('en-IN')}–{paged.end.toLocaleString('en-IN')} of {users.length.toLocaleString('en-IN')}
            </span>
            <div className="adm-ppl-pager">
              <button
                type="button"
                className="adm-ppl-page-btn"
                aria-label="Previous page"
                disabled={paged.page <= 1}
                onClick={() => { setPage(p => Math.max(1, p - 1)) }}
              >
                <ChevronLeft size={15} aria-hidden />
              </button>
              <button
                type="button"
                className="adm-ppl-page-btn"
                aria-label="Next page"
                disabled={paged.page >= paged.pageCount}
                onClick={() => { setPage(p => Math.min(paged.pageCount, p + 1)) }}
              >
                <ChevronRight size={15} aria-hidden />
              </button>
            </div>
          </div>
        </>
      )}

      {selectedUser && (
        <AdminUserDetails
          key={selectedUser.id}
          user={selectedUser}
          accountCurrent={Boolean(currentUser) && adminProfilesRead === 'ready'}
          onRetryRevenue={revenue.retry}
          onClose={closeDetails}
          meId={meId}
          earned={earnedForUser(selectedUser.id)}
          onAccountDeleted={handleDeleted}
        />
      )}
    </section>
  )
}

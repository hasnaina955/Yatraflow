// ============ Admin dashboard data derivations ============
// Pure helpers only. No React and no Supabase reads live here.

import type { ActivityEntry, CachedUser, PublishedItinerary, Trip } from '../data/types'
import { INDIA_STATES, indiaStateByCode, type IndiaState } from '../data/indiaStates'
import type { AdminAuditEntry } from '../store/store'
import { formatInr, formatInrShort } from './engine'
import { livePubs } from './livePubs'

export interface StateCount { code: string; name: string; trips: number }
export interface TopRoute { rank: number; title: string; region: string; length: string; trips: number }
export interface FunnelStep { key: string; label: string; note: string; count: number; pctOfPrevious: number | null }
export interface FunnelSummary { steps: FunnelStep[]; weakestKey: string | null }
export type FeedKind = 'money' | 'report' | 'system' | 'activity'
export interface FeedItem { id: string; kind: FeedKind; actor: string; initials: string; verb: string; target: string; amount: string | null; at: string /* ISO */ }
export type HealthStatus = 'ok' | 'warn' | 'slow' | 'untracked'
export interface HealthItem { key: string; label: string; value: string | null; note: string; status: HealthStatus; pct: number | null }
export interface DailyActive { date: string /* YYYY-MM-DD */; active: number }
export interface KpiTile { key: string; label: string; value: string | null; delta: string | null; window: string }

export type Loadable<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

export interface AdminDashboardData {
  daily: Loadable<DailyActive[]>          // 'ready' with [] when untracked
  kpis: Loadable<KpiTile[]>               // value null = "Not tracked yet"
  states: Loadable<StateCount[]>
  topRoutes: Loadable<TopRoute[]>
  funnel: Loadable<FunnelSummary>
  feed: Loadable<FeedItem[]>
  health: Loadable<HealthItem[]>
}

const DAY_MS = 86_400_000
const UNTRACKED_NOTE = 'Not tracked yet'
const FEED_LIMIT = 20
const TOP_ROUTE_LIMIT = 3
const WARN_QUOTA_PCT = 60

const STATE_BY_KEY = new Map<string, IndiaState>()
for (const state of INDIA_STATES) {
  STATE_BY_KEY.set(state.name.toLowerCase(), state)
  STATE_BY_KEY.set(state.code.toLowerCase(), state)
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function cleanCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

function stateForDestination(destination: string): IndiaState | undefined {
  for (const part of destination.split(',')) {
    const key = part.trim().toLowerCase()
    if (!key) continue
    const state = STATE_BY_KEY.get(key)
    if (state) return state
  }
  return undefined
}

/** Count trips by Indian state from destination labels. Unknown states are skipped. */
export function statesFromTrips(trips: readonly Trip[]): StateCount[] {
  const counts = new Map<string, number>()
  for (const trip of trips) {
    const seen = new Set<string>()
    for (const destination of trip.destinations ?? []) {
      if (typeof destination !== 'string') continue
      const state = stateForDestination(destination)
      if (!state || seen.has(state.code)) continue
      seen.add(state.code)
      counts.set(state.code, (counts.get(state.code) ?? 0) + 1)
    }
  }
  return INDIA_STATES.flatMap(state => {
    const trips = counts.get(state.code) ?? 0
    return trips > 0 ? [{ code: state.code, name: state.name, trips }] : []
  }).sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name))
}

/** The top three live routes by fork count. */
export function topRoutesFrom(pubs: readonly PublishedItinerary[]): TopRoute[] {
  return livePubs([...pubs])
    .sort((a, b) => b.copies - a.copies || a.title.localeCompare(b.title))
    .slice(0, TOP_ROUTE_LIMIT)
    .map((pub, index) => {
      const regions = [...new Set(
        (pub.stateCodes ?? [])
          .map(code => indiaStateByCode(code)?.name)
          .filter((name): name is string => Boolean(name)),
      )]
      const days = Math.max(0, Math.round(pub.durationDays))
      const routeTitle = pub.title.trim() || pub.routeSummary.join(' → ') || 'Untitled route'
      return {
        rank: index + 1,
        title: routeTitle,
        region: regions.length > 0 ? regions.join(', ') : 'Region not tracked',
        length: days > 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : 'Length not tracked',
        trips: cleanCount(pub.copies),
      }
    })
}

export interface FunnelCount {
  key: string
  label: string
  note: string
  count: number
}

/** Build funnel ratios and name the weakest step. */
export function funnelFrom(counts: readonly FunnelCount[]): FunnelSummary {
  const steps: FunnelStep[] = counts.map((step, index) => {
    const count = cleanCount(step.count)
    if (index === 0) {
      return { key: step.key, label: step.label, note: step.note, count, pctOfPrevious: null }
    }
    const previous = cleanCount(counts[index - 1].count)
    return {
      key: step.key,
      label: step.label,
      note: step.note,
      count,
      pctOfPrevious: previous > 0 ? round1((count / previous) * 100) : null,
    }
  })
  const counted = steps.filter(step => step.count > 0).length
  let weakestKey: string | null = null
  if (counted >= 2) {
    let lowest: number | null = null
    for (const step of steps) {
      if (step.pctOfPrevious == null) continue
      if (lowest == null || step.pctOfPrevious < lowest) {
        lowest = step.pctOfPrevious
        weakestKey = step.key
      }
    }
  }
  return { steps, weakestKey }
}

/** Map an audit action name to a feed kind. */
export function feedKindForAction(action: string): FeedKind {
  const normalized = action.toLowerCase()
  if (normalized.includes('payment') || normalized.includes('sale')) return 'money'
  if (normalized.includes('report')) return 'report'
  if (normalized.includes('quota') || normalized.includes('system')) return 'system'
  return 'activity'
}

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function auditTarget(row: AdminAuditEntry, names: ReadonlyMap<string, string>): string {
  if (row.targetType === 'user' && row.targetId) return names.get(row.targetId) ?? row.targetId
  const detailName = row.detail?.name
  if (typeof detailName === 'string' && detailName.trim()) return detailName
  if (row.targetId) return row.targetId
  return row.targetType ?? ''
}

function detailAmount(detail: Record<string, unknown>): string | null {
  for (const key of ['amount_paid_inr', 'amount_inr', 'amount']) {
    const value = detail[key]
    if (typeof value === 'number' && Number.isFinite(value)) return formatInr(value)
  }
  return null
}

/** Merge audit and trip activity into one feed. Newest first, capped at 20. */
export function feedFrom(
  auditRows: readonly AdminAuditEntry[],
  activityRows: readonly ActivityEntry[],
  users: readonly CachedUser[] = [],
): FeedItem[] {
  const names = new Map(users.map(user => [user.id, user.profile.name]))
  const items: Array<{ at: number; item: FeedItem }> = []
  for (const row of auditRows) {
    if (!Number.isFinite(row.at)) continue
    const actor = names.get(row.actorId) ?? row.actorId
    const kind = feedKindForAction(row.action)
    items.push({
      at: row.at,
      item: {
        id: row.id,
        kind,
        actor,
        initials: initialsFrom(actor),
        verb: row.action,
        target: auditTarget(row, names),
        amount: kind === 'money' ? detailAmount(row.detail ?? {}) : null,
        at: new Date(row.at).toISOString(),
      },
    })
  }
  for (const row of activityRows) {
    if (!Number.isFinite(row.at)) continue
    const actor = names.get(row.actorId) ?? row.actorId
    items.push({
      at: row.at,
      item: {
        id: row.id,
        kind: 'activity',
        actor,
        initials: initialsFrom(actor),
        verb: row.verb,
        target: row.target ?? '',
        amount: null,
        at: new Date(row.at).toISOString(),
      },
    })
  }
  items.sort((a, b) => b.at - a.at)
  return items.slice(0, FEED_LIMIT).map(entry => entry.item)
}

export interface QuotaSnapshot {
  used: number
  allowance: number
}

export interface HealthSources {
  places?: QuotaSnapshot | null
  routes?: QuotaSnapshot | null
  month?: string | null
}

const UNTRACKED_SERVICES: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'uptime', label: 'Uptime' },
  { key: 'errorRate', label: 'Error rate' },
  { key: 'database', label: 'Supabase database' },
  { key: 'osrm', label: 'OSRM route measure' },
  { key: 'mapTiles', label: 'OpenFreeMap map tiles' },
  { key: 'ai', label: 'AI companion' },
]

function untrackedItem(key: string, label: string): HealthItem {
  return { key, label, value: null, note: UNTRACKED_NOTE, status: 'untracked', pct: null }
}

function quotaItem(key: string, label: string, snapshot: QuotaSnapshot | null | undefined, note: string): HealthItem {
  if (!snapshot || !Number.isFinite(snapshot.used) || !Number.isFinite(snapshot.allowance) || snapshot.allowance <= 0) {
    return untrackedItem(key, label)
  }
  const pct = round1((Math.max(0, snapshot.used) / snapshot.allowance) * 100)
  return {
    key,
    label,
    value: `${pct}%`,
    note,
    status: pct >= WARN_QUOTA_PCT ? 'warn' : 'ok',
    pct,
  }
}

/** Build health rows. Services without a source stay untracked. */
export function healthFrom(sources: HealthSources = {}): HealthItem[] {
  const month = sources.month?.trim()
  const placesNote = month ? `${month} quota · pauses at 80%` : 'Monthly quota · pauses at 80%'
  const routesNote = month ? `${month} quota` : 'Monthly quota'
  return [
    quotaItem('places', 'Google Places', sources.places, placesNote),
    quotaItem('routes', 'Routes API', sources.routes, routesNote),
    ...UNTRACKED_SERVICES.map(service => untrackedItem(service.key, service.label)),
  ]
}

export interface KpiSources {
  accounts?: number | null
  trips?: number | null
  published?: number | null
  views?: number | null
  forks?: number | null
  paidToCreatorsInr?: number | null
  newAccounts?: number | null
  newTrips?: number | null
  newPublished?: number | null
  windowDays?: number
}

const COUNT_FORMAT = new Intl.NumberFormat('en-IN')

function countValue(value: number | null | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return COUNT_FORMAT.format(Math.max(0, value))
}

function newDelta(value: number | null | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return `${COUNT_FORMAT.format(value)} new`
}

/** Build the six KPI tiles. A missing source gives a null value. */
export function kpisFrom(sources: KpiSources = {}): KpiTile[] {
  const windowDays = typeof sources.windowDays === 'number' && sources.windowDays > 0 ? sources.windowDays : 0
  const window = windowDays > 0 ? `Last ${windowDays} days` : 'All time'
  const paid = sources.paidToCreatorsInr
  return [
    { key: 'accounts', label: 'Accounts', value: countValue(sources.accounts), delta: newDelta(sources.newAccounts), window },
    { key: 'trips', label: 'Trips planned', value: countValue(sources.trips), delta: newDelta(sources.newTrips), window },
    { key: 'published', label: 'Published routes', value: countValue(sources.published), delta: newDelta(sources.newPublished), window },
    { key: 'views', label: 'Explore views', value: countValue(sources.views), delta: null, window },
    { key: 'forks', label: 'Forks', value: countValue(sources.forks), delta: null, window },
    {
      key: 'paidCreators',
      label: 'Paid to creators',
      value: typeof paid === 'number' && Number.isFinite(paid) ? formatInrShort(Math.max(0, paid)) : null,
      delta: null,
      window,
    },
  ]
}

/** Daily active accounts from trip activity. No rows means no series. */
export function dailyActiveFrom(
  rows: readonly ActivityEntry[] | null | undefined,
  windowDays = 30,
  now = Date.now(),
): DailyActive[] {
  if (!rows || rows.length === 0) return []
  const byDay = new Map<string, Set<string>>()
  for (const row of rows) {
    if (!Number.isFinite(row.at) || !row.actorId) continue
    const day = new Date(row.at).toISOString().slice(0, 10)
    let actors = byDay.get(day)
    if (!actors) {
      actors = new Set()
      byDay.set(day, actors)
    }
    actors.add(row.actorId)
  }
  const span = Number.isFinite(windowDays) ? Math.floor(windowDays) : 0
  if (span > 0) {
    const base = Number.isFinite(now) ? now : Date.now()
    const today = new Date(base)
    const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
    const days: DailyActive[] = []
    for (let i = span - 1; i >= 0; i--) {
      const date = new Date(todayUtc - i * DAY_MS).toISOString().slice(0, 10)
      days.push({ date, active: byDay.get(date)?.size ?? 0 })
    }
    return days
  }
  return [...byDay.entries()]
    .map(([date, actors]) => ({ date, active: actors.size }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

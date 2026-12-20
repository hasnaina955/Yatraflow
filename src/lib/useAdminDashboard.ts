// ============ Admin dashboard data hook ============
// Joins the hydrated store and the existing admin RPC reads.

import { useEffect, useMemo, useState } from 'react'
import { useDb } from '../store/store'
import { combinedReadState, sliceState } from './readState'
import { fetchAdminRevenue, fetchAdminShareAttribution, type ShareAttributionRow } from './unlock'
import { platformRevenue, type PlatformSale } from './adminStats'
import { SKU_ALLOWANCE, quotaUsed, type QuotaSku } from './providers/quota'
import { livePubs } from './livePubs'
import {
  dailyActiveFrom,
  feedFrom,
  funnelFrom,
  healthFrom,
  kpisFrom,
  statesFromTrips,
  topRoutesFrom,
  type AdminDashboardData,
  type DailyActive,
  type FeedItem,
  type FunnelSummary,
  type HealthItem,
  type HealthSources,
  type KpiTile,
  type Loadable,
  type QuotaSnapshot,
  type StateCount,
  type TopRoute,
} from './adminDashboard'

const DAY_MS = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const PLACES_SKUS: readonly QuotaSku[] = ['autocomplete', 'placeDetails', 'textSearchPro', 'nearbySearch']

function loading<T>(): Loadable<T> {
  return { status: 'loading' }
}

function failed<T>(message: string): Loadable<T> {
  return { status: 'error', message }
}

function ready<T>(data: T): Loadable<T> {
  return { status: 'ready', data }
}

function messageOf(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string' && message) return message
  }
  return String(err)
}

function currentTime(): number {
  return Date.now()
}

function readHealthSources(): HealthSources {
  let places: QuotaSnapshot | null = null
  let bestRatio = -1
  for (const sku of PLACES_SKUS) {
    const allowance = SKU_ALLOWANCE[sku]
    if (!(allowance > 0)) continue
    const used = quotaUsed(sku)
    const ratio = used / allowance
    if (ratio > bestRatio) {
      bestRatio = ratio
      places = { used, allowance }
    }
  }
  const routesAllowance = SKU_ALLOWANCE.routes
  const routes = routesAllowance > 0 ? { used: quotaUsed('routes'), allowance: routesAllowance } : null
  return { places, routes, month: MONTHS[new Date().getUTCMonth()] ?? null }
}

export function useAdminDashboard(windowDays: 7 | 30 | 90 | 0): AdminDashboardData {
  const db = useDb()
  const reads = db.sliceReads
  const accountsState = combinedReadState([sliceState(reads, 'profiles'), sliceState(reads, 'admin profiles')])
  const tripsState = sliceState(reads, 'trips')
  const pubsState = sliceState(reads, 'suggested itineraries')
  const activityState = sliceState(reads, 'activity')
  const auditState = db.adminAuditFailed ? 'failed' as const : sliceState(reads, 'audit')

  const [revenue, setRevenue] = useState<Loadable<PlatformSale[]>>({ status: 'loading' })
  useEffect(() => {
    let live = true
    fetchAdminRevenue()
      .then(rows => { if (live) setRevenue({ status: 'ready', data: rows }) })
      .catch((err: unknown) => { if (live) setRevenue({ status: 'error', message: messageOf(err) }) })
    return () => { live = false }
  }, [])

  const [attribution, setAttribution] = useState<{ days: number; state: Loadable<ShareAttributionRow[]> }>({
    days: windowDays,
    state: { status: 'loading' },
  })
  useEffect(() => {
    if (windowDays === 0) return
    let live = true
    fetchAdminShareAttribution(windowDays)
      .then(rows => { if (live) setAttribution({ days: windowDays, state: { status: 'ready', data: rows } }) })
      .catch((err: unknown) => { if (live) setAttribution({ days: windowDays, state: { status: 'error', message: messageOf(err) } }) })
    return () => { live = false }
  }, [windowDays])

  const attributionState = useMemo<Loadable<ShareAttributionRow[]>>(() => (
    windowDays === 0
      ? { status: 'ready', data: [] }
      : attribution.days === windowDays
        ? attribution.state
        : { status: 'loading' }
  ), [windowDays, attribution])

  const ledger = useMemo(() => {
    if (revenue.status !== 'ready') return null
    const titles = new Map(db.published.map(pub => [pub.id, pub.title]))
    return platformRevenue(revenue.data, pubId => titles.get(pubId) ?? pubId)
  }, [revenue, db.published])

  const daily = useMemo<Loadable<DailyActive[]>>(() => {
    if (activityState === 'failed') return failed('Trip activity could not be read.')
    if (activityState === 'reading') return loading()
    return ready(dailyActiveFrom(db.activity, windowDays))
  }, [activityState, db.activity, windowDays])

  const states = useMemo<Loadable<StateCount[]>>(() => {
    if (tripsState === 'failed') return failed('Trips could not be read.')
    if (tripsState === 'reading') return loading()
    return ready(statesFromTrips(db.trips))
  }, [tripsState, db.trips])

  const topRoutes = useMemo<Loadable<TopRoute[]>>(() => {
    if (pubsState === 'failed') return failed('Published routes could not be read.')
    if (pubsState === 'reading') return loading()
    return ready(topRoutesFrom(db.published))
  }, [pubsState, db.published])

  const kpis = useMemo<Loadable<KpiTile[]>>(() => {
    const cacheState = combinedReadState([accountsState, tripsState, pubsState])
    if (cacheState === 'failed') return failed('Dashboard figures could not be read.')
    if (cacheState === 'reading' || revenue.status === 'loading') return loading()
    if (revenue.status === 'error') return failed(revenue.message)
    if (!ledger) return loading()
    const cutoff = windowDays === 0 ? null : currentTime() - windowDays * DAY_MS
    const inWindow = (at: number) => cutoff == null || at >= cutoff
    const live = livePubs(db.published)
    const paid = ledger.sales.rows
      .filter(row => inWindow(row.grantedAt))
      .reduce((sum, row) => sum + row.netInr, 0)
    return ready(kpisFrom({
      accounts: db.users.length,
      trips: db.trips.length,
      published: live.length,
      views: db.published.reduce((sum, pub) => sum + pub.views, 0),
      forks: db.published.reduce((sum, pub) => sum + pub.copies, 0),
      paidToCreatorsInr: paid,
      newAccounts: cutoff == null ? null : db.users.filter(user => user.kind === 'private' && user.createdAt >= cutoff).length,
      newTrips: cutoff == null ? null : db.trips.filter(trip => trip.createdAt >= cutoff).length,
      newPublished: cutoff == null ? null : live.filter(pub => pub.publishedAt >= cutoff).length,
      windowDays,
    }))
  }, [accountsState, tripsState, pubsState, revenue, ledger, db.users, db.trips, db.published, windowDays])

  const funnel = useMemo<Loadable<FunnelSummary>>(() => {
    if (pubsState === 'failed') return failed('Published routes could not be read.')
    if (pubsState === 'reading' || revenue.status === 'loading') return loading()
    if (revenue.status === 'error') return failed(revenue.message)
    if (!ledger) return loading()
    if (windowDays > 0) {
      if (attributionState.status === 'loading') return loading()
      if (attributionState.status === 'error') return failed(attributionState.message)
    }
    const cutoff = windowDays === 0 ? null : currentTime() - windowDays * DAY_MS
    const inWindow = (at: number) => cutoff == null || at >= cutoff
    const sales = ledger.sales.rows.filter(row => inWindow(row.grantedAt))
    const views = windowDays === 0
      ? db.published.reduce((sum, pub) => sum + pub.views, 0)
      : attributionState.status === 'ready' ? attributionState.data.reduce((sum, row) => sum + row.views, 0) : 0
    const forks = windowDays === 0
      ? db.published.reduce((sum, pub) => sum + pub.copies, 0)
      : attributionState.status === 'ready' ? attributionState.data.reduce((sum, row) => sum + row.forks, 0) : 0
    const note = windowDays === 0 ? 'Lifetime' : `Last ${windowDays} days`
    return ready(funnelFrom([
      { key: 'views', label: 'Explore views', note, count: views },
      { key: 'forks', label: 'Forked a route', note, count: forks },
      { key: 'unlocked', label: 'Unlocked (paid)', note, count: sales.length },
    ]))
  }, [pubsState, revenue, ledger, windowDays, attributionState, db.published])

  const feed = useMemo<Loadable<FeedItem[]>>(() => {
    if (auditState === 'failed' || activityState === 'failed') return failed('The live feed could not be read.')
    if (auditState === 'reading' || activityState === 'reading') return loading()
    return ready(feedFrom(db.adminAudit, db.activity, db.users))
  }, [auditState, activityState, db.adminAudit, db.activity, db.users])

  const health = useMemo<Loadable<HealthItem[]>>(() => ready(healthFrom(readHealthSources())), [])

  return { daily, kpis, states, topRoutes, funnel, feed, health }
}

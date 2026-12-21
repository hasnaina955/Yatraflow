// ============ Admin dashboard data hook ============
// Joins the hydrated store and the existing admin RPC reads.

import { useEffect, useMemo, useState } from 'react'
import { useDb, useIdentityGeneration } from '../store/store'
import { combinedReadState, sliceState } from './readState'
import { DAY_MS } from './dayCount'
import { fetchAdminShareAttribution, type ShareAttributionRow, ADMIN_REVENUE_LIMIT } from './unlock'
import { useAdminRevenue } from './useAdminRevenue'
import { platformRevenue } from './adminStats'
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
  type KpiTile,
  type Loadable,
  type StateCount,
  type TopRoute,
} from './adminDashboard'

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

export function useAdminDashboard(windowDays: 7 | 30 | 90 | 0, enabled = true): AdminDashboardData {
  const db = useDb()
  const reads = db.sliceReads
  const accountsState = combinedReadState([sliceState(reads, 'profiles'), sliceState(reads, 'admin profiles')])
  const tripsState = sliceState(reads, 'trips')
  const pubsState = sliceState(reads, 'suggested itineraries')
  const activityState = sliceState(reads, 'activity')
  const auditState = db.adminAuditFailed ? 'failed' as const : sliceState(reads, 'audit')

  const revenue = useAdminRevenue(enabled)

  const session = useIdentityGeneration()
  const [refresh, setRefresh] = useState(0)
  const [attribution, setAttribution] = useState<{ refresh: number; session: number; days: number; state: Loadable<ShareAttributionRow[]> }>({
    days: windowDays, session, refresh,
    state: { status: 'loading' },
  })
  useEffect(() => {
    if (!enabled || windowDays === 0) return
    let live = true
    fetchAdminShareAttribution(windowDays)
      .then(rows => { if (live) setAttribution({ days: windowDays, session, refresh, state: { status: 'ready', data: rows } }) })
      .catch((err: unknown) => { if (live) setAttribution({ days: windowDays, session, refresh, state: { status: 'error', message: messageOf(err) } }) })
    return () => { live = false }
  }, [enabled, windowDays, session, refresh])

  const attributionState = useMemo<Loadable<ShareAttributionRow[]>>(() => (
    windowDays === 0
      ? { status: 'ready', data: [] }
      : attribution.days === windowDays && attribution.session === session && attribution.refresh === refresh
        ? attribution.state
        : { status: 'loading' }
  ), [windowDays, attribution, session, refresh])

  const ledger = useMemo(() => {
    if (revenue.status !== 'ready') return null
    const titles = new Map(db.published.map(pub => [pub.id, pub.title]))
    return platformRevenue(revenue.rows, pubId => titles.get(pubId) ?? pubId)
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
    if (cacheState === 'reading') return loading()
    const cutoff = windowDays === 0 ? null : currentTime() - windowDays * DAY_MS
    const inWindow = (at: number) => cutoff == null || at >= cutoff
    const live = livePubs(db.published)
    const paid = ledger?.sales.rows
      .filter(row => inWindow(row.grantedAt))
      .reduce((sum, row) => sum + row.netInr, 0)
    const revenueTruncated = revenue.status === 'ready' && revenue.truncated
    const tiles = kpisFrom({
      accounts: db.users.length,
      trips: db.trips.length,
      published: live.length,
      views: db.published.reduce((sum, pub) => sum + pub.views, 0),
      forks: db.published.reduce((sum, pub) => sum + pub.copies, 0),
      paidToCreatorsInr: revenueTruncated ? null : paid,
      newAccounts: cutoff == null ? null : db.users.filter(user => user.kind === 'private' && user.createdAt >= cutoff).length,
      newTrips: cutoff == null ? null : db.trips.filter(trip => trip.createdAt >= cutoff).length,
      newPublished: cutoff == null ? null : live.filter(pub => pub.publishedAt >= cutoff).length,
      windowDays,
    })
    return ready(revenueTruncated || revenue.status !== 'ready'
      ? tiles.map(tile => tile.key === 'paidCreators'
          ? { ...tile, value: revenue.status === 'loading' ? 'Loading…' : '–',
              window: revenueTruncated ? '1,000-sale limit' : revenue.status === 'error' ? 'Read failed' : 'Reading sales' }
          : tile)
      : tiles)
  }, [accountsState, tripsState, pubsState, revenue, ledger, db.users, db.trips, db.published, windowDays])

  const funnel = useMemo<Loadable<FunnelSummary>>(() => {
    if (pubsState === 'failed') return failed('Published routes could not be read.')
    if (pubsState === 'reading' || revenue.status === 'loading') return loading()
    if (revenue.status === 'error') return failed('The sales ledger could not be read.')
    if (!ledger) return loading()
    if (windowDays > 0) {
      if (attributionState.status === 'loading') return loading()
      if (attributionState.status === 'error') return failed('Share activity could not be read.')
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
    const revenueTruncated = revenue.status === 'ready' && revenue.truncated
    const note = windowDays === 0 ? 'Lifetime' : `Last ${windowDays} days`
    const unlockedNote = revenueTruncated
      ? `${note} · Latest ${ADMIN_REVENUE_LIMIT.toLocaleString('en-IN')} sales`
      : note
    return ready(funnelFrom([
      { key: 'views', label: windowDays === 0 ? 'Explore views' : 'Route views', note, count: views },
      { key: 'forks', label: 'Route forks', note, count: forks },
      { key: 'unlocked', label: 'Paid unlocks', note: unlockedNote, count: sales.length },
    ]))
  }, [pubsState, revenue, ledger, windowDays, attributionState, db.published])

  const feed = useMemo<Loadable<FeedItem[]>>(() => {
    if (auditState === 'failed' || activityState === 'failed') return failed('The live feed could not be read.')
    if (auditState === 'reading' || activityState === 'reading') return loading()
    return ready(feedFrom(db.adminAudit, db.activity, db.users))
  }, [auditState, activityState, db.adminAudit, db.activity, db.users])

  const health = useMemo<Loadable<HealthItem[]>>(() => ready(healthFrom()), [])

  function retryActivity() {
    if (revenue.status === 'error') revenue.retry()
    setRefresh(value => value + 1)
  }

  return { daily, kpis, states, topRoutes, funnel, feed, health, retryActivity }
}

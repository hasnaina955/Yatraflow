// ============ Shared cached reader over fetchAdminRevenue() ============
// Deduplicates in-flight and cached revenue RPCs across Overview, People,
// TopContent, UserDetails, and Analytics. Clears automatically whenever the
// signed-in session user changes.

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { PlatformSale } from './adminStats'
import { ADMIN_REVENUE_LIMIT, fetchAdminRevenue } from './unlock'
import { useIdentityGeneration, useIsAdmin, useSessionUserId } from '../store/store'

export type AdminRevenueState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; rows: PlatformSale[]; truncated: boolean }

interface CacheEntry {
  userId: string | null
  state: AdminRevenueState
}

const LOADING_STATE: AdminRevenueState = { status: 'loading' }

let cache: CacheEntry = { userId: null, state: LOADING_STATE }
let inFlight: Promise<void> | null = null
let inFlightUserId: string | null = null
let generation = 0
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getSnapshot(): CacheEntry {
  return cache
}

function messageOf(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string' && message) return message
  }
  return String(err)
}

function setCache(userId: string | null, state: AdminRevenueState): void {
  cache = { userId, state }
  emit()
}

export function clearAdminRevenueCache(): void {
  generation += 1
  inFlight = null
  inFlightUserId = null
  cache = { userId: null, state: LOADING_STATE }
  emit()
}

function startFetch(userId: string): void {
  if (inFlight && inFlightUserId === userId) return
  const requestGeneration = ++generation
  inFlightUserId = userId
  if (cache.userId !== userId || cache.state.status !== 'loading') {
    setCache(userId, LOADING_STATE)
  }
  const promise = fetchAdminRevenue(ADMIN_REVENUE_LIMIT)
    .then(rows => {
      if (requestGeneration !== generation) return
      setCache(userId, {
        status: 'ready',
        rows,
        truncated: rows.length >= ADMIN_REVENUE_LIMIT,
      })
    })
    .catch((err: unknown) => {
      if (requestGeneration !== generation) return
      setCache(userId, { status: 'error', message: messageOf(err) })
    })
    .finally(() => {
      if (requestGeneration === generation) {
        inFlight = null
        inFlightUserId = null
      }
    })
  inFlight = promise
}

/**
 * Shared in-flight/cached reader over fetchAdminRevenue() so Overview,
 * People, TopContent, UserDetails, and Analytics never fire duplicate RPCs.
 * Cache clears automatically when the signed-in session user changes.
 */
export function useAdminRevenue(enabled = true): AdminRevenueState & { retry: () => void } {
  const sessionUserId = useSessionUserId()
  const session = useIdentityGeneration()
  const isAdmin = useIsAdmin()
  const key = isAdmin && sessionUserId ? `${session}:${sessionUserId}` : null
  const entry = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  useEffect(() => {
    if (cache.userId !== null && cache.userId !== key) clearAdminRevenueCache()
    if (!enabled || !key) return
    // New panels and foreground returns revalidate even a previous error.
    // All subscribers to this session share the same in-flight request.
    startFetch(key)
    function onReturn() {
      if (document.visibilityState === 'visible' && key) startFetch(key)
    }
    document.addEventListener('visibilitychange', onReturn)
    return () => { document.removeEventListener('visibilitychange', onReturn) }
  }, [enabled, key])

  const retry = useCallback(() => {
    if (enabled && key && cache.userId === key) startFetch(key)
  }, [enabled, key])

  const state: AdminRevenueState =
    !enabled || !key || entry.userId !== key
      ? LOADING_STATE
      : entry.state

  return useMemo(() => ({ ...state, retry }), [state, retry])
}

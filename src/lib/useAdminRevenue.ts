// ============ Shared cached reader over fetchAdminRevenue() ============
// Deduplicates in-flight and cached revenue RPCs across Overview, People,
// TopContent, UserDetails, and Analytics. Clears automatically whenever the
// signed-in session user changes.

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { PlatformSale } from './adminStats'
import { ADMIN_REVENUE_LIMIT, fetchAdminRevenue } from './unlock'
import { useSessionUserId } from '../store/store'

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
  const token = ++generation
  inFlightUserId = userId
  if (cache.userId !== userId || cache.state.status !== 'loading') {
    setCache(userId, LOADING_STATE)
  }
  const promise = fetchAdminRevenue(ADMIN_REVENUE_LIMIT)
    .then(rows => {
      if (token !== generation) return
      setCache(userId, {
        status: 'ready',
        rows,
        truncated: rows.length >= ADMIN_REVENUE_LIMIT,
      })
    })
    .catch((err: unknown) => {
      if (token !== generation) return
      setCache(userId, { status: 'error', message: messageOf(err) })
    })
    .finally(() => {
      if (token === generation) {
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
  const entry = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  useEffect(() => {
    if (cache.userId !== null && cache.userId !== sessionUserId) {
      clearAdminRevenueCache()
    }
    if (!enabled || !sessionUserId) return
    if (cache.userId === sessionUserId && (cache.state.status === 'ready' || cache.state.status === 'error')) {
      return
    }
    startFetch(sessionUserId)
  }, [enabled, sessionUserId])

  const retry = useCallback(() => {
    if (!sessionUserId) {
      clearAdminRevenueCache()
      return
    }
    generation += 1
    inFlight = null
    inFlightUserId = null
    startFetch(sessionUserId)
  }, [sessionUserId])

  const state: AdminRevenueState =
    !sessionUserId || entry.userId !== sessionUserId
      ? LOADING_STATE
      : entry.state

  return { ...state, retry }
}

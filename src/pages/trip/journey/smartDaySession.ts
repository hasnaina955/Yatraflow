import type { SmartDayQuery, SmartDayResult } from './smartDayDiscovery'
import { MAP_FRESH_MS, type SmartDayMapSnapshot } from './smartDayReuse'

/** One Timeline tab owns the current suggestions. Never persist the provider
 * response or share a result across workspaces. The sheet projects the stops
 * and checks the schedule again on every open. */
const MAX_DAYS = 8
const READY_MS = 5 * 60_000
const EMPTY_MS = 20_000

export interface SmartDayRequest {
  query: SmartDayQuery
  dayIndex: number
  tripId: string
  identityGeneration: number
  mapRevision: string | null
  assessmentKey?: string
  refresh?: boolean
}

/** Check the age at request time only. A Map hit cannot gain another
 * five minutes of reuse from the planner when its original window ends. */
export function mapRevision(snapshot?: SmartDayMapSnapshot | null, now?: number): string | null {
  if (!snapshot || snapshot.status !== 'ready' || snapshot.source !== 'scan') return null
  const { fetchedAt } = snapshot
  if (fetchedAt == null || !Number.isFinite(fetchedAt) ||
    (now != null && (now < fetchedAt || now - fetchedAt >= MAP_FRESH_MS))) return null
  return JSON.stringify([snapshot.identityGeneration, snapshot.tripId, snapshot.tripRevision,
    snapshot.providerMode, snapshot.discoveryDayIndex, snapshot.inputsHash, snapshot.scopeKm, fetchedAt,
    snapshot.altPool.map(h => h.id), [...snapshot.heldBackIds].sort()])
}

interface Current extends Pick<SmartDayRequest, 'mapRevision' | 'assessmentKey'> {
  key?: string
}

interface Pending extends Current {
  dayIndex: number
  controller: AbortController
  promise: Promise<SmartDayResult>
  subscribers: number
}

interface Completed extends Current {
  result: SmartDayResult
  fetchedAt: number
  lifetime: number
}

export function createSmartDaySession() {
  const days = new Map<number, Completed>()
  let owner: string | undefined
  let pending: Pending | undefined

  function acquire(request: SmartDayRequest, load: (signal: AbortSignal) => Promise<SmartDayResult>) {
    const { query, dayIndex, tripId, identityGeneration, mapRevision, assessmentKey, refresh } = request
    const nextOwner = JSON.stringify([tripId, identityGeneration])
    const same = (entry: Current) => entry.key === query?.key &&
      entry.mapRevision === mapRevision && entry.assessmentKey === assessmentKey
    if (pending && (nextOwner !== owner || pending.dayIndex !== dayIndex || !same(pending))) {
      pending.controller.abort()
      pending = undefined
    }
    if (owner !== nextOwner) {
      days.clear()
      owner = nextOwner
    }
    const saved = days.get(dayIndex)
    days.delete(dayIndex)
    if (saved && !refresh && same(saved)) {
      const age = Date.now() - saved.fetchedAt
      if (age >= 0 && age < saved.lifetime) {
        days.set(dayIndex, saved)
        return { promise: Promise.resolve(saved.result), release: () => {} }
      }
    }
    if (!pending) {
      const controller = new AbortController()
      const checkActive = () => {
        if (pending?.controller !== controller || pending.subscribers === 0) controller.abort()
        controller.signal.throwIfAborted()
      }
      const promise = Promise.resolve().then(async () => {
        checkActive()
        const result = await load(controller.signal)
        checkActive()
        const { snapshot, status } = result
        if (query && snapshot && snapshot.status === 'ready' && snapshot.tripId === tripId &&
          snapshot.discoveryDayIndex === dayIndex && snapshot.inputsHash === query.inputsHash &&
          snapshot.fetchedAt != null && (status === 'ready' || status === 'empty')) {
          days.set(dayIndex, {
            key: query.key, mapRevision, assessmentKey, result, fetchedAt: snapshot.fetchedAt,
            lifetime: status === 'empty' ? EMPTY_MS : READY_MS,
          })
          if (days.size > MAX_DAYS) days.delete(days.keys().next().value!)
        }
        return result
      }).finally(() => {
        if (controller === pending?.controller) pending = undefined
      })
      pending = { dayIndex, key: query?.key, mapRevision, assessmentKey, controller, promise, subscribers: 0 }
    }

    const job = pending
    job.subscribers++
    let released = false
    return {
      promise: job.promise,
      release() {
        if (released) return
        released = true
        job.subscribers--
        // React can replay an effect in the same task. Let it reclaim the
        // request before the last listener cancels the provider work.
        if (job.subscribers === 0) queueMicrotask(() => {
          if (pending !== job || job.subscribers > 0) return
          pending = undefined
          job.controller.abort()
        })
      },
    }
  }
  return { acquire }
}

export type SmartDaySession = ReturnType<typeof createSmartDaySession>

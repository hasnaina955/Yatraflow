import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Trip } from '../../../data/types'
import { loadPref } from '../../../lib/uiPrefs'
import { readScopeMinutes, scopeStorageKey, type ScopeMinutes } from '../map/minuteScope'
import {
  discoverSmartDay, prepareSmartDay, type SmartDayInput, type SmartDayOptions, type SmartDayResult,
} from './smartDayDiscovery'
import { mapRevision, type SmartDayRequest, type SmartDaySession } from './smartDaySession'

export interface SmartDayDiscovery extends SmartDayResult {
  readonly dayIndex: number | null
  scan: (dayIndex: number, options?: { refresh?: boolean }) => void
  cancel: () => void
}

interface Input extends Omit<SmartDayInput, 'trip' | 'dayIndex' | 'scopeMinutes'>, SmartDayOptions {
  trip: Trip | null
  enabled?: boolean
  session: SmartDaySession
  /** A route can become available without a change to the stay location. */
  assessmentKey?: string
}

interface Run extends SmartDayRequest {
  session: SmartDaySession
  scopeMinutes: ScopeMinutes
  result?: SmartDayResult
}

/** Only scan() starts a search. A new day or a closed preview
 * stops the search. A different route needs a new search request. */
export function useSmartDayDiscovery(input: Input): SmartDayDiscovery {
  const { trip, legCorrections, identityGeneration, dnaVector, enabled = true, session, mapSnapshot } = input
  const [run, setRun] = useState<Run | null>(null)
  const latest = useRef(input)
  useLayoutEffect(() => { latest.current = input })
  const scan = useCallback((dayIndex: number, { refresh = false } = {}) => {
    const options = latest.current
    const current = options.trip
    if (!current || options.enabled === false) return
    const scopeMinutes = readScopeMinutes(loadPref(scopeStorageKey(current.id), ''))
    const query = prepareSmartDay({ ...options, trip: current, dayIndex, scopeMinutes })
    const revision = mapRevision(options.mapSnapshot)
    setRun(previous => {
      if (previous && !previous.result && previous.dayIndex === dayIndex && previous.query?.key === query?.key
        && previous.tripId === current.id && previous.identityGeneration === options.identityGeneration
        && previous.session === options.session && previous.mapRevision === revision
        && previous.assessmentKey === options.assessmentKey) return previous
      return { dayIndex, query, scopeMinutes, tripId: current.id, identityGeneration: options.identityGeneration,
        session: options.session, mapRevision: revision, assessmentKey: options.assessmentKey, refresh }
    })
  }, [])
  const cancel = useCallback(() => setRun(null), [])

  const dayIndex = run?.dayIndex
  const scopeMinutes = run?.scopeMinutes
  const key = useMemo(() => {
    if (!enabled || !trip || dayIndex == null) return undefined
    return prepareSmartDay({ trip, dayIndex, identityGeneration, legCorrections, dnaVector, scopeMinutes })?.key
  }, [enabled, trip, dayIndex, identityGeneration, legCorrections, dnaVector, scopeMinutes])
  const stale = run && (!enabled || run.tripId !== trip?.id || run.identityGeneration !== identityGeneration
    || run.query?.key !== key || run.session !== session || run.mapRevision !== mapRevision(mapSnapshot)
    || run.assessmentKey !== input.assessmentKey)
  if (stale) setRun(null)

  // Each listener owns its own cleanup, even when two effects share a search.
  useEffect(() => {
    if (!run || run.result) return
    const { mapSnapshot, assess } = latest.current
    const request = { ...run, mapRevision: mapRevision(mapSnapshot, Date.now()) }
    const job = run.session.acquire(request, signal => discoverSmartDay(run.query, signal, undefined, { mapSnapshot, assess }))
    let listening = true
    const finish = (result: SmartDayResult) => {
      if (listening) setRun(current => current === run ? { ...run, result } : current)
    }
    void job.promise.then(finish, () => {
      finish({ status: 'failed', snapshot: null, hits: [] })
    })
    return () => { listening = false; job.release() }
  }, [run])

  const active = stale ? null : run
  return {
    scan, cancel, dayIndex: active?.dayIndex ?? null, snapshot: active?.result?.snapshot ?? null,
    hits: active?.result?.hits ?? [], status: active?.result?.status ?? (active ? 'scanning' : 'idle'),
  }
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Trip } from '../../../data/types'
import { loadPref } from '../../../lib/uiPrefs'
import { readScopeMinutes, scopeStorageKey, type ScopeMinutes } from '../map/minuteScope'
import {
  discoverSmartDay, prepareSmartDay, type SmartDayInput, type SmartDayQuery, type SmartDayResult,
} from './smartDayDiscovery'

export interface SmartDayDiscovery extends SmartDayResult {
  readonly dayIndex: number | null
  scan: (dayIndex: number) => void
  cancel: () => void
}

interface Input extends Omit<SmartDayInput, 'trip' | 'dayIndex' | 'scopeMinutes'> {
  trip: Trip | null
  enabled?: boolean
}

interface Run {
  query: SmartDayQuery
  dayIndex: number
  scopeMinutes: ScopeMinutes
  tripId: string
  identityGeneration: number
  result?: SmartDayResult
}

/** Only scan() starts a search. A new day or a closed preview
 * stops the search. A different route needs a new search request. */
export function useSmartDayDiscovery(input: Input): SmartDayDiscovery {
  const { trip, legCorrections, identityGeneration, dnaVector, enabled = true } = input
  const [run, setRun] = useState<Run | null>(null)
  const latest = useRef(input)
  useLayoutEffect(() => { latest.current = input })
  const scan = useCallback((dayIndex: number) => {
    const options = latest.current
    const current = options.trip
    if (!current || options.enabled === false) return
    const scopeMinutes = readScopeMinutes(loadPref(scopeStorageKey(current.id), ''))
    const query = prepareSmartDay({ ...options, trip: current, dayIndex, scopeMinutes })
    setRun(previous => {
      if (previous && !previous.result && previous.dayIndex === dayIndex && previous.query?.key === query?.key
        && previous.tripId === current.id && previous.identityGeneration === options.identityGeneration) return previous
      return { dayIndex, query, scopeMinutes, tripId: current.id, identityGeneration: options.identityGeneration }
    })
  }, [])
  const cancel = useCallback(() => setRun(null), [])

  const dayIndex = run?.dayIndex
  const scopeMinutes = run?.scopeMinutes
  const key = useMemo(() => {
    if (!enabled || !trip || dayIndex == null) return undefined
    return prepareSmartDay({ trip, dayIndex, identityGeneration, legCorrections, dnaVector, scopeMinutes })?.key
  }, [enabled, trip, dayIndex, identityGeneration, legCorrections, dnaVector, scopeMinutes])
  const stale = run && (!enabled || run.tripId !== trip?.id || run.identityGeneration !== identityGeneration || run.query?.key !== key)
  if (stale) setRun(null)

  // The request and its completion are a pair. A provider that ignores abort
  // still cannot replace the next day's rows or write after unmount.
  useEffect(() => {
    if (!run || run.result) return
    const controller = new AbortController()
    const finish = (result: SmartDayResult) => {
      if (!controller.signal.aborted) setRun(current => current === run ? { ...run, result } : current)
    }
    void discoverSmartDay(run.query, controller.signal).then(finish, () => {
      finish({ status: 'failed', snapshot: null, hits: [] })
    })
    return () => controller.abort()
  }, [run])

  const active = stale ? null : run
  return {
    scan, cancel, dayIndex: active?.dayIndex ?? null, snapshot: active?.result?.snapshot ?? null,
    hits: active?.result?.hits ?? [], status: active?.result?.status ?? (active ? 'scanning' : 'idle'),
  }
}

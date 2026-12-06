import { useEffect, useMemo, useState } from 'react'
import type { Trip } from '../../../data/types'
import { isWireLocked } from '../../../lib/lockedDay'
import { measureRouteHeights, type RouteHeightInput, type RouteHeightsResult } from '../../../lib/elevation'
import { activeElevationTileLoader } from '../../../lib/elevationTiles'
import { OverviewElevationProfile } from '../../trips/OverviewElevationProfile'

type HeightState = { kind: 'loading' } | RouteHeightsResult

export function rideHeightPoints(trip: Trip, freeIndexes: readonly number[]): RouteHeightInput[] {
  const points: RouteHeightInput[] = []
  let chainIndex = 0
  for (const day of [...trip.days].sort((a, b) => a.index - b.index)) {
    if (isWireLocked(day) || !freeIndexes.includes(day.index)) {
      chainIndex += 1
      continue
    }
    for (const stop of [...day.stops].filter(stop => stop.status !== 'rejected').sort((a, b) => a.orderInDay - b.orderInDay)) {
      points.push({ key: stop.id, title: stop.title, kind: 'stop', dayIndex: day.index, lat: stop.lat, lng: stop.lng, chainIndex })
      chainIndex += 1
    }
  }
  return points
}

// The paid-band helpers live in `elevationPlot.ts`, next to the plot they read.
export { paidDaysLabel, paidHeightBands, type PaidHeightBand } from '../../../lib/elevationPlot'

/**
 * Measures the heights at the given days' places. The result is loading,
 * failed, empty or measured. These states stay separate.
 */
export function useRouteHeights(trip: Trip, dayIndexes: readonly number[]) {
  const points = useMemo(() => rideHeightPoints(trip, dayIndexes), [trip, dayIndexes])
  const paidIndexes = useMemo(() => trip.days.filter(day => isWireLocked(day) || !dayIndexes.includes(day.index)).map(day => day.index), [trip, dayIndexes])
  const [loaded, setLoaded] = useState<{ points: readonly RouteHeightInput[]; result: RouteHeightsResult } | null>(null)
  const result: HeightState = loaded?.points === points ? loaded.result : { kind: 'loading' }
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      controller.abort()
      setLoaded({ points, result: { kind: 'failed', reason: 'tiles' } })
    }, 12_000)
    void measureRouteHeights(points, activeElevationTileLoader(), controller.signal).then(value => {
      if (!controller.signal.aborted) setLoaded({ points, result: value })
    }).catch(() => { if (!controller.signal.aborted) setLoaded({ points, result: { kind: 'failed', reason: 'tiles' } }) })
      .finally(() => { window.clearTimeout(timer) })
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [points])
  return { result, paidIndexes }
}

/** The Ride along side card. Withheld days supply no terrain points. */
export function RideElevation({ trip, freeIndexes }: { trip: Trip; freeIndexes: readonly number[] }) {
  const { result, paidIndexes } = useRouteHeights(trip, freeIndexes)
  if (result.kind === 'empty') return null
  if (result.kind === 'loading') return (
    <section className="pi-card pi-ride-height" aria-labelledby="pi-ride-height-title">
      <div className="pi-height-heading"><h3 className="ovw-title" id="pi-ride-height-title">The road, by height</h3></div>
      <p className="pi-height-state" role="status">Loading route heights…</p>
    </section>
  )
  if (result.kind === 'failed') return (
    <section className="pi-card pi-ride-height" aria-labelledby="pi-ride-height-title">
      <div className="pi-height-heading"><h3 className="ovw-title" id="pi-ride-height-title">The road, by height</h3></div>
      <p className="pi-height-state">Route heights are not available.</p>
    </section>
  )
  const partial = paidIndexes.length > 0
  return <section className="pi-card pi-ride-height" aria-labelledby="pi-ride-height-title">
    <div className="pi-height-heading">
      <h3 className="ovw-title" id="pi-ride-height-title">The road, by height</h3>
    </div>
    <OverviewElevationProfile points={result.points} runs={result.runs} stats={result.stats} publicStopsOnly={partial} />
    {partial && <p className="ovw-elev-note">Heights for paid days are hidden.</p>}
  </section>
}

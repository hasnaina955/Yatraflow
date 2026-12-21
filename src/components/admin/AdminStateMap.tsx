import { CoverMedia } from '../CoverMedia'
import { publicationIdentity } from '../../lib/publicationIdentity'
// Overview panel: the tile map of Indian states, the busiest states and the
// top routes by fork count.
import type { CSSProperties, JSX } from 'react'
import '../../styles/pages/admin-panels.css'
import type { Loadable, StateCount, TopRoute } from '../../lib/adminDashboard'
import { staggerDelay } from '../../lib/motion'
import { StateBlock } from '../page/StateBlock'

// Tile origins (left, top) in the mockup's 440 x 352 frame. Tiles are 40 x 40.
const MAP_WIDTH = 440
const MAP_HEIGHT = 352
const GRID: ReadonlyArray<readonly [code: string, left: number, top: number]> = [
  ['LA', 132, 0], ['JK', 88, 0],
  ['HP', 132, 44], ['PB', 88, 44], ['UK', 176, 44],
  ['HR', 88, 88], ['DL', 132, 88], ['UP', 176, 88], ['SK', 308, 88], ['AR', 396, 88],
  ['RJ', 44, 132], ['MP', 132, 132], ['BR', 220, 132], ['WB', 264, 132], ['AS', 352, 132], ['NL', 396, 132],
  ['ML', 352, 176], ['GJ', 0, 176], ['CG', 176, 176], ['JH', 220, 176], ['MZ', 396, 176],
  ['OD', 220, 220], ['TR', 352, 220], ['MN', 396, 220], ['MH', 88, 220], ['TS', 132, 220],
  ['GA', 44, 264], ['KA', 88, 264], ['AP', 132, 264],
  ['KL', 88, 308], ['TN', 132, 308], ['PY', 176, 308],
]

// Share-of-maximum thresholds that reproduce the mockup's seven tone steps.
const TONE_STOPS = [0.021, 0.08, 0.18, 0.25, 0.5, 0.72] as const

function toneFor(trips: number, max: number): number {
  if (max <= 0 || trips <= 0) return 1
  const share = trips / max
  let tone = 1
  for (const stop of TONE_STOPS) {
    if (share >= stop) tone += 1
  }
  return Math.min(tone, 7)
}

function tripWord(trips: number): string {
  return trips === 1 ? 'trip' : 'trips'
}

function StatesSection({ states }: { states: Loadable<StateCount[]> }): JSX.Element {
  if (states.status === 'loading') {
    return <StateBlock kind="loading" size="compact" title="Loading states" />
  }
  if (states.status === 'error') {
    return <StateBlock kind="failed" size="compact" title="Could not load states" body={states.message} />
  }
  if (states.data.length === 0) {
    return <StateBlock kind="empty" size="compact" title="No matching states" body="State counts use the destinations listed on each trip." />
  }
  const sorted = [...states.data].sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name))
  const leader = sorted[0]
  const maxTrips = leader?.trips ?? 0
  const byCode = new Map(states.data.map(state => [state.code.toUpperCase(), state]))
  const gridCodes = new Set(GRID.map(([code]) => code))
  const extraStates = sorted.filter(state => !gridCodes.has(state.code.toUpperCase()))
  const sparse = sorted.length < 8
  const busiest = sparse ? sorted : sorted.slice(0, 5)
  const barMax = Math.max(1, maxTrips)
  const tiles = GRID.flatMap(([code, left, top]) => {
    const state = byCode.get(code)
    return state ? [{ code, left, top, state }] : []
  })

  return (
    <>
      <div className="admp-map-body">
        {!sparse && <div className="admp-map-wrap">
          <div className="admp-map-frame" role="group" aria-label="Trips by state map">
            {tiles.map(({ code, left, top, state }, index) => {
              const tone = toneFor(state.trips, maxTrips)
              const isLead = maxTrips > 0 && state.trips === maxTrips
              const style = {
                left: `${(left / MAP_WIDTH) * 100}%`,
                top: `${(top / MAP_HEIGHT) * 100}%`,
                animationDelay: staggerDelay(index),
                '--admp-i': index,
              } as CSSProperties
              return (
                <span
                  key={code}
                  className={`admp-tile admp-tile--tone-${tone}${isLead ? ' is-lead' : ''}`}
                  style={style}
                  title={`${state.name} · ${state.trips} ${tripWord(state.trips)}`}
                  aria-label={`${state.name}: ${state.trips} ${tripWord(state.trips)}`}
                >
                  <b>{code}</b>
                  <span>{state.trips}</span>
                </span>
              )
            })}
          </div>
          {extraStates.length > 0 && (
            <div className="admp-map-extra">
              {extraStates.map((state, index) => {
                const tone = toneFor(state.trips, maxTrips)
                return (
                  <span
                    key={state.code}
                    className={`admp-tile admp-tile--flow admp-tile--tone-${tone}`}
                    style={{ animationDelay: staggerDelay(index) }}
                    title={`${state.name} · ${state.trips} ${tripWord(state.trips)}`}
                    aria-label={`${state.name}: ${state.trips} ${tripWord(state.trips)}`}
                  >
                    <b>{state.code.toUpperCase()}</b>
                    <span>{state.trips}</span>
                  </span>
                )
              })}
            </div>
          )}
        </div>}
        <div className={sparse ? 'admp-busiest admp-busiest--full' : 'admp-busiest'}>
          {!sparse && <span className="admp-subhead">Busiest states</span>}
          {busiest.map((state, index) => {
            const pct = Math.round((state.trips / barMax) * 100)
            return (
              <div className="admp-busiest-row" key={state.code}>
                <b className="admp-busiest-code" title={state.name}>{sparse ? state.name : state.code.toUpperCase()}</b>
                <span className="admp-bar-track" aria-hidden="true">
                  <span
                    className="admp-bar-fill admp-grow"
                    style={{ width: `${pct}%`, animationDelay: staggerDelay(index) }}
                  />
                </span>
                <b className="admp-busiest-count">{state.trips}</b>
              </div>
            )
          })}
        </div>
      </div>
      {!sparse && <div className="admp-legend" aria-label="Fewer trips to more trips">
        <span>Fewer</span>
        {[1, 2, 3, 4, 5, 6, 7].map(tone => <i key={tone} className={`admp-swatch admp-tile--tone-${tone}`} aria-hidden="true" />)}
        <span>More trips</span>
      </div>}
    </>
  )
}

function RoutesSection({ topRoutes }: { topRoutes: Loadable<TopRoute[]> }): JSX.Element {
  if (topRoutes.status === 'loading') {
    return <StateBlock kind="loading" size="compact" title="Loading top routes" />
  }
  if (topRoutes.status === 'error') {
    return <StateBlock kind="failed" size="compact" title="Could not load top routes" body={topRoutes.message} />
  }
  if (topRoutes.data.length === 0) {
    return <StateBlock kind="empty" size="compact" title="No published routes" body="Live routes appear here in order of forks." />
  }
  const routes = [...topRoutes.data].sort((a, b) => a.rank - b.rank)
  return (
    <div className="admp-route-grid">
      {routes.map(route => {
        const meta = [route.region, route.length].filter(Boolean).join(' · ')
        return (
          <article className="admp-route" key={`${route.rank}-${route.title}`}>
            <span className="admp-route-media">
              <CoverMedia plan={publicationIdentity(route.publication).cover} sizes="180px" ratio="16:9" />
              <b className="admp-route-rank">{route.rank}</b>
              <b className="admp-route-trips">{route.forks} {route.forks === 1 ? 'fork' : 'forks'}</b>
            </span>
            <b className="admp-route-title" title={route.title}>{route.title}</b>
            {meta && <span className="admp-route-meta">{meta}</span>}
          </article>
        )
      })}
    </div>
  )
}

export function AdminStateMap({ states, topRoutes }: { states: Loadable<StateCount[]>; topRoutes: Loadable<TopRoute[]> }): JSX.Element {
  const leader = states.status === 'ready' && states.data.length > 0
    ? [...states.data].sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name))[0]
    : null

  return (
    <section className="admp-card" aria-labelledby="admp-states-title">
      <div className="admp-card-head">
        <div className="admp-head-stack">
          <span className="admp-eyebrow">Where India is travelling</span>
          <h2 className="admp-title" id="admp-states-title">Trips by state · All time</h2>
        </div>
        {leader && states.status === 'ready' && states.data.filter(state => state.trips === leader.trips).length === 1 && (
          <span className="admp-badge">{leader.name} leads · {leader.trips}</span>
        )}
      </div>
      <StatesSection states={states} />
      <div className="admp-routes-block">
        <span className="admp-subhead">Most forked routes · All time</span>
        <RoutesSection topRoutes={topRoutes} />
      </div>
    </section>
  )
}

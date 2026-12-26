import { useMemo } from 'react'
import { Pin } from 'lucide-react'
import type { MapTarget } from '../../lib/mapTarget'
import { minutesToHM } from '../../lib/engine'
import type { OverviewRouteRow } from '../../lib/overviewTruth'
import { overviewRoadSummary, overviewRouteRowMeta } from '../../lib/overviewRouteMap'
import { roadFailureLabel, type TripRoadView } from '../../lib/tripRoad'
import { ELEVATION_ATTRIBUTION, ELEVATION_CREDIT_URL } from '../../lib/elevation'
import type { TripElevation } from '../../hooks/useTripElevation'
import { useRoadRetryBlocked } from '../../hooks/useRoadRetryBlocked'
import { OverviewElevationProfile } from './OverviewElevationProfile'
import { StateBlock } from '../page/StateBlock'

function legFacts(row: OverviewRouteRow): string | null {
  const leg = row.arrivingLeg
  if (!leg) return null
  const suffix = leg.estimated ? ' (est.)' : ''
  return `${leg.distanceKm.toLocaleString('en-IN')} km${suffix} · ${minutesToHM(leg.durationMinutes)}${suffix}`
}

function pinAction(row: OverviewRouteRow): MapTarget | undefined {
  return row.kind === 'stop' && row.stopId
    ? { kind: 'stop', stopId: row.stopId }
    : undefined
}

export function OverviewRouteCard({
  rows,
  road,
  transportMode,
  onOpenMap,
  elevation,
  elevationRole,
}: {
  rows: readonly OverviewRouteRow[]
  road?: TripRoadView | null
  transportMode: string
  onOpenMap?: (target?: MapTarget) => void
  /** The trip's ONE height reading, shared with the "Highest stop" tile. */
  elevation?: TripElevation | null
  /** The alert role when this is the first failed read on the page, else status. */
  elevationRole?: 'alert' | 'status'
}) {
  const measured = elevation?.result ?? null
  const showElevation = !!measured
  const elevationPending = elevation?.view === 'loading' && !measured
  const elevationFailed = elevation?.view === 'failed' && !measured
  const elevationEmpty = elevation?.view === 'empty' && !measured
  const stopElevation = useMemo(() => {
    const out = new Map<string, number>()
    for (const point of elevation?.points ?? []) {
      if (point.elevationM != null) out.set(point.key, point.elevationM)
    }
    return out
  }, [elevation])
  const summary = useMemo(
    () => overviewRoadSummary(rows, road, transportMode),
    [rows, road, transportMode],
  )
  const roadQuotaWaiting = useRoadRetryBlocked(road?.failure)
  if (rows.length === 0) {
    return (
      <>
        <div className="ovw-head">
          <h2 className="ovw-title" id="ovw-route-title">Route</h2>
        </div>
        <div className="ovw-route-empty">
          <StateBlock
            kind="empty"
            size="compact"
            icon={<Pin size={18} aria-hidden />}
            title="No route stops yet"
            body="Add a stop with a confirmed location to see it here."
          />
        </div>
      </>
    )
  }

  const routeDistance = summary.distanceKm == null
    ? null
    : Math.round(summary.distanceKm).toLocaleString('en-IN')
  const routeTime = summary.durationMinutes == null ? null : minutesToHM(summary.durationMinutes)
  const showRoadFacts = summary.state === 'measured' || summary.state === 'estimated'
  const openGenericMap = () => onOpenMap?.()

  return (
    <>
      <div className="ovw-head">
        <h2 className="ovw-title" id="ovw-route-title">{showElevation ? 'The road, by height' : 'Route'}</h2>
        <div className="ovw-head-side">
          <div className="ovw-head-meta">
            {onOpenMap && <button type="button" className="ovw-link" onClick={openGenericMap}>Open map <span aria-hidden="true">→</span></button>}
          </div>
        </div>
      </div>

      {measured && <OverviewElevationProfile points={measured.points} runs={measured.runs} stats={measured.stats} />}

      <p className="ovw-rsum">
        {showRoadFacts && routeDistance != null && (
          <>
            <span><b>{summary.state === 'estimated' ? 'about ' : ''}{routeDistance}</b> km</span>
            <span><b>{summary.state === 'estimated' ? 'about ' : ''}{routeTime}</b> driving</span>
          </>
        )}
        <span><b>{new Set(rows.filter(row => row.dayIndex != null).map(row => row.dayIndex)).size}</b> days</span>
        <span><b>{rows.filter(row => row.kind === 'stop').length}</b> stops</span>
      </p>
      {showElevation && measured && (
        <div className="ovw-elev-foot">
          {measured.stats.missing > 0 && (
            <span className="ovw-elev-note">
              {measured.stats.missing} of {measured.stats.sampled + measured.stats.missing} places could not be read.
            </span>
          )}
          <details className="ovw-sources">
            <summary>Data sources</summary>
            <div className="ovw-sources-body">
              <p>Heights are public terrain estimates at each place. The curve between places is illustrative.</p>
              <p>{ELEVATION_ATTRIBUTION}</p>
              <a href={ELEVATION_CREDIT_URL} target="_blank" rel="noreferrer">Full source list and terms</a>
            </div>
          </details>
        </div>
      )}
      {elevationPending && <p className="ovw-elev-note is-pending">Reading heights…</p>}
      {elevationEmpty && <p className="ovw-elev-note">No height data for this road.</p>}
      {(elevationFailed || elevation?.view === 'retained') && (
        <div className={`ovw-road-note ${elevationFailed ? 'is-failed' : 'is-kept'}`} role={elevationFailed ? elevationRole : undefined}>
          <span>
            {elevationFailed
              ? <><b>Heights could not load.</b></>
              : <>Couldn’t refresh the heights. The last profile stays.</>}
          </span>
          {elevation?.retry && <button type="button" className="ovw-btn ovw-btn--quiet" onClick={elevation.retry}>Try again</button>}
        </div>
      )}
      {summary.state === 'failed' ? (
        <div className="ovw-road-note">
          <span><b>Road not measured.</b> {roadFailureLabel(road?.failure)}</span>
          {road?.retry && road.failure?.reason !== 'disabled' && !roadQuotaWaiting && (
            <button type="button" className="ovw-btn ovw-btn--quiet" onClick={road.retry}>Try again</button>
          )}
        </div>
      ) : summary.state === 'estimated' && road?.failure ? (
        <div className={`ovw-road-note is-${summary.state}`}>
          <span>{summary.note} {roadFailureLabel(road.failure)}</span>
          {road?.retry && road.failure.reason !== 'disabled' && !roadQuotaWaiting && (
            <button type="button" className="ovw-btn ovw-btn--quiet" onClick={road.retry}>Try again</button>
          )}
        </div>
      ) : summary.note ? (
        <p className={`ovw-road-note is-${summary.state}`}>{summary.note}</p>
      ) : null}

      <ol className={`ovw-stoplist${rows.length > 8 ? ' is-long' : ''}${showElevation ? ' is-elevated' : ''}`} aria-label="Stops on the route">
        {rows.map((row, index) => {
          const facts = legFacts(row)
          const height = stopElevation.get(row.key)
          // The right column reads "Day N · km" as the artboard does, or "Day N · height m" on the elevation view.
          const km = row.arrivingLeg ? `${row.arrivingLeg.distanceKm.toLocaleString('en-IN')} km${row.arrivingLeg.estimated ? ' (est.)' : ''}` : null
          const tail = height != null ? `${Math.round(height).toLocaleString('en-IN')} m` : km
          const stopMeta = tail ? `${overviewRouteRowMeta(row)} · ${tail}` : overviewRouteRowMeta(row)
          const body = (
            <>
              <span className="ovw-stop-pin" aria-hidden="true">{index + 1}</span>
              <span className="ovw-stop-name">{row.title}</span>
              <span className="ovw-stop-meta">{stopMeta}</span>
              <span className="ovw-stop-t">{row.arrivingLeg ? `${minutesToHM(row.arrivingLeg.durationMinutes)}${row.arrivingLeg.estimated ? ' (est.)' : ''}` : ''}</span>
            </>
          )
          return (
            <li
              key={row.key}
              className={[
                row.kind === 'start' || row.kind === 'return' ? 'is-start' : '',
                row.kind === 'destination' ? 'is-end' : '',
              ].filter(Boolean).join(' ') || undefined}
            >
              {onOpenMap ? (
                <button
                  type="button"
                  className="ovw-stop-btn"
                  title={row.title}
                  aria-label={`${row.title}. ${overviewRouteRowMeta(row)}.${facts ? ` ${facts} from the previous stop.` : ''} Opens the Map.`}
                  onClick={() => onOpenMap(pinAction(row))}
                >
                  {body}
                </button>
              ) : (
                <div className="ovw-stop-btn" title={row.title}>
                  {body}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}

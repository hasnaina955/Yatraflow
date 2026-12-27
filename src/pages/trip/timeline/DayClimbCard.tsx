// ============ The open day's hill ============
// The day from the side, in the grain of the Overview skyline. A tap turns it
// into contour lines of the real ground, seen from above.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Map as MapIcon, Mountain } from 'lucide-react'
import { ArtCanvas, type ArtBox } from '../../../components/art/ArtCanvas'
import { grainRamp, hexToRgb, paintGrain, parseGrainStops } from '../../../lib/art/grain'
import { climbLayers, climbLine, climbPlot, type DayClimb } from '../../../lib/dayClimb'
import { ELEVATION_ATTRIBUTION, ELEVATION_CREDIT_URL, loadElevationTiles } from '../../../lib/elevation'
import { activeElevationTileLoader } from '../../../lib/elevationTiles'
import { overviewPinText } from '../../../lib/overviewRouteMap'
import { paintContours, patchPosition, patchTiles, patchView, terrainPatch, type TerrainPatch } from '../../../lib/terrainPatch'

const metres = (value: number) => `${Math.round(value).toLocaleString('en-IN')} m`

/** One finished patch, tagged with the places and the shape it was read for. */
interface PatchState { key: string; patch: TerrainPatch | null }

export function DayClimbCard({ climb, dayNumber }: { climb: DayClimb; dayNumber: number }) {
  const [fromAbove, setFromAbove] = useState(false)
  const [size, setSize] = useState({ width: 340, height: 148 })
  const frame = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    const read = () => {
      const { clientWidth: width, clientHeight: height } = element
      if (width > 0 && height > 0) setSize(old => (old.width === width && old.height === height ? old : { width, height }))
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [])

  const plot = useMemo(() => climbPlot(climb, size.width, size.height), [climb, size])
  const line = useMemo(() => climbLine(plot), [plot])
  const view = useMemo(() => patchView(climb.places, size.width / size.height), [climb, size])

  // The ground loads on the first tap and not before.
  const key = patchTiles(view).map(tile => `${tile.z}/${tile.x}/${tile.y}`).join() + `|${view.x}|${view.y}|${view.width}`
  const [ground, setGround] = useState<PatchState | null>(null)
  useEffect(() => {
    if (!fromAbove) return
    const controller = new AbortController()
    const tiles = patchTiles(view)
    loadElevationTiles(tiles, activeElevationTileLoader(), controller.signal).then(loaded => {
      if (controller.signal.aborted) return
      setGround({ key, patch: loaded && terrainPatch(view, loaded, tiles[0].z) })
    })
    return () => { controller.abort() }
  }, [fromAbove, key, view])
  const settled = ground?.key === key ? ground : null
  const patch = settled?.patch ?? null
  const showMap = fromAbove && !!patch
  const failed = fromAbove && !!settled && !patch

  const paintSide = useCallback((context: CanvasRenderingContext2D, box: ArtBox) => {
    const image = context.createImageData(box.width, box.height)
    paintGrain(image.data, box.width, box.height, box.scale, climbLayers(plot, box.read))
    context.putImageData(image, 0, 0)
  }, [plot])
  const paintMap = useCallback((context: CanvasRenderingContext2D, box: ArtBox) => {
    if (!patch) return
    const image = context.createImageData(box.width, box.height)
    paintContours(
      image.data, box.width, box.height, box.scale, patch, grainRamp(parseGrainStops(box.read('--climb-heights'))),
      hexToRgb(box.read('--climb-ink')) ?? [11, 63, 68], hexToRgb(box.read('--climb-pale')) ?? [255, 244, 224],
    )
    context.putImageData(image, 0, 0)
  }, [patch])

  const seen = climb.places.map(place => {
    const at = patchPosition(view, place)
    return { x: at.x * size.width, y: at.y * size.height }
  })
  const top = plot.marks.find(mark => mark.place === climb.top) ?? plot.marks[0]
  // The name sits over the highest place, and never leaves the picture.
  const topName = overviewPinText(climb.top.title, 18)
  const topWidth = topName.length * 6.8 + 22
  const topX = Math.max(8, Math.min(size.width - topWidth - 8, top.x - topWidth / 2))
  const facts = [
    climb.riseM >= 1 ? `Climbs ${metres(climb.riseM)}` : '',
    climb.fallM >= 1 ? `${climb.riseM >= 1 ? 'drops' : 'Drops'} ${metres(climb.fallM)}` : '',
  ].filter(Boolean).join(', ')

  return (
    <section className="day-climb" data-high={climb.top.elevationM >= 2500 || undefined} aria-label={`Day ${dayNumber} climb`}>
      <button
        ref={frame}
        type="button"
        className={`day-climb-view${showMap ? ' is-above' : ''}`}
        aria-pressed={fromAbove}
        aria-label="Contour lines from above"
        onClick={() => { setFromAbove(value => !value) }}
      >
        <ArtCanvas className="day-climb-art" paint={paintSide} />
        {patch && <ArtCanvas className="day-climb-art day-climb-map" paint={paintMap} />}
        <svg className="day-climb-marks" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">
          <g className="day-climb-side">
            <path className="day-climb-crest" d={line} />
            {plot.marks.map(mark => <circle key={mark.place.distanceKm} className="day-climb-dot" cx={mark.x} cy={mark.y} r="4.5" />)}
            <rect x={topX} y="8" width={topWidth} height="26" rx="13" />
            <text x={topX + topWidth / 2} y="25" textAnchor="middle">{topName}</text>
          </g>
          {patch && (
            <g className="day-climb-road">
              <polyline points={seen.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')} />
              {seen.map((point, index) => <circle key={climb.places[index].distanceKm} className="day-climb-dot" cx={point.x} cy={point.y} r="4.5" />)}
            </g>
          )}
        </svg>
        <span className="day-climb-chip day-climb-switch" aria-hidden="true">
          {fromAbove ? <Mountain size={14} aria-hidden /> : <MapIcon size={14} aria-hidden />}
          {fromAbove ? (settled ? 'From the side' : 'Loading') : 'From above'}
        </span>
      </button>
      <p className="day-climb-facts">
        <b>{facts}.</b> Highest place: {climb.top.title}, {metres(climb.top.elevationM)}.
        {showMap && ` One line each ${metres(patch.stepM)}.`}
      </p>
      {failed && <p className="day-climb-note" role="status">The contour lines could not load. Tap the picture twice to try again.</p>}
      <details className="day-climb-sources">
        <summary>About these heights</summary>
        <p>Heights are public terrain estimates at each place. The hill between two places is illustrative, and the dashed line is not the road.</p>
        <p>{ELEVATION_ATTRIBUTION}</p>
        <a href={ELEVATION_CREDIT_URL} target="_blank" rel="noreferrer">Full source list and terms</a>
      </details>
    </section>
  )
}

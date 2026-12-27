// ============ The route card's height curve ============
// Paints the geometry `elevationPlot.ts` returns. The curve is illustrative:
// it joins the public terrain estimates at the trip's own places and never
// claims the ground between them.
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RouteHeightCurveRun, RouteHeightPoint, RouteHeightStats } from '../../lib/elevation'
import { buildRouteHeightPlot, heightLabelY, paidEdgeWidths, paidHeightBands } from '../../lib/elevationPlot'
import { overviewPinText } from '../../lib/overviewRouteMap'
import { paintGrain, type GrainLayer } from '../../lib/art/grain'
import { skylineLandTop, skylineLayers, skylineSky } from '../../lib/skylineScene'
import { ArtCanvas, type ArtBox } from '../art/ArtCanvas'

/** The end labels of the distance strip keep this far from the card's edge. */
const STRIP_INSET = 12
const PEAK_BOX_H = 34
const PEAK_BOX_Y = 8

function paintLayers(context: CanvasRenderingContext2D, box: ArtBox, layers: readonly GrainLayer[]) {
  const image = context.createImageData(box.width, box.height)
  paintGrain(image.data, box.width, box.height, box.scale, layers)
  context.putImageData(image, 0, 0)
}

/** The SVG fills the CONTENT box of its frame, so measure that box only. */
function useDrawableWidth() {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(340)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const read = (entry?: ResizeObserverEntry) => {
      if (entry) return Math.max(1, entry.contentRect.width)
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      const border = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      return Math.max(1, rect.width - border - padding)
    }
    setWidth(read())
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => setWidth(read(entries[0])))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

export function OverviewElevationProfile({
  points,
  runs,
  stats,
  paidIndexes,
}: {
  points: readonly RouteHeightPoint[]
  runs: readonly RouteHeightCurveRun[]
  stats: RouteHeightStats
  paidIndexes?: readonly number[]
}) {
  const { ref, width } = useDrawableWidth()
  const compact = width < 380
  const height = Math.max(compact ? 150 : 170, Math.min(280, Math.round(width * 0.45)))
  const paidEdges = useMemo(
    () => (paidIndexes && paidIndexes.length > 0 ? paidEdgeWidths(points, paidIndexes, width) : { head: 0, tail: 0 }),
    [points, paidIndexes, width],
  )
  // The plot is the card's whole drawing box, so the curve's x scale runs from
  // the free road's edges; a paid head or tail keeps a short golden continuation.
  const plot = useMemo(
    () => buildRouteHeightPlot(points, runs, stats, width, height, { left: paidEdges.head, right: width - paidEdges.tail }),
    [points, runs, stats, width, height, paidEdges],
  )
  const bands = useMemo(
    () => (paidIndexes && paidIndexes.length > 0 ? paidHeightBands(points, plot, paidIndexes) : []),
    [points, plot, paidIndexes],
  )
  const paidLabels = bands.filter(band => band.width >= 56)
  const showPaidLegend = bands.some(band => band.width < 56)
  // Paid gaps have no sampled heights. Bridge the free endpoints with one
  // straight stroke, so the curve never stops at a day boundary.
  const bridges = useMemo(() => {
    if (!paidIndexes || paidIndexes.length === 0) return []
    const paid = bands.filter(band => !band.edge)
    return plot.runs.slice(1).flatMap((run, index) => {
      const before = plot.runs[index]
      const from = before.points[before.points.length - 1]
      const to = run.points[0]
      if (!from || !to) return []
      if (!paid.some(band => band.x <= from.x + 1 && band.x + band.width >= to.x - 1)) return []
      const line = `M ${from.x.toFixed(2)} ${from.y.toFixed(2)} L ${to.x.toFixed(2)} ${to.y.toFixed(2)}`
      return [{
        key: `paid-bridge-${index}`,
        line,
        area: `${line} L ${to.x.toFixed(2)} ${plot.baseY} L ${from.x.toFixed(2)} ${plot.baseY} Z`,
      }]
    })
  }, [paidIndexes, bands, plot])
  // The skyline behind the line: a sky with two far ranges, then the road's own
  // land. Two pictures, so the land can rise after the sky is there.
  const paintBackdrop = useCallback(
    (context: CanvasRenderingContext2D, box: ArtBox) => { paintLayers(context, box, skylineLayers(plot, stats.maxM, box.read).backdrop) },
    [plot, stats.maxM],
  )
  const paintLand = useCallback(
    (context: CanvasRenderingContext2D, box: ArtBox) => { paintLayers(context, box, skylineLayers(plot, stats.maxM, box.read).land) },
    [plot, stats.maxM],
  )
  const headY = plot.runs[0]?.points[0]?.y ?? null
  const tailRun = plot.runs[plot.runs.length - 1]
  const tailY = tailRun?.points[tailRun.points.length - 1]?.y ?? null
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const paidId = `ovw-paid-${uid}`
  const plotId = `ovw-plot-${uid}`

  // Only the two ends of the trip carry a label on the curve, each with its
  // real place name and real height. The stop list names every other place.
  const labelled = useMemo(
    () => plot.marks.filter(mark => mark.kind === 'start' || mark.kind === 'destination'),
    [plot],
  )

  // Position the end labels where they clear the plotted line.
  const endLabels = useMemo(() => labelled.map(mark => {
    const anchor = mark.x > width * 0.72 ? 'end' as const : 'start' as const
    const dx = anchor === 'end' ? -7 : 7
    const name = overviewPinText(mark.title, compact ? 14 : 20)
    const heightText = `${Math.round(mark.elevationM).toLocaleString('en-IN')} m`
    const labelWidth = Math.max(name.length, heightText.length) * 6.2
    // The label's own box decides its side: above the stroke or below
    // it, on whichever side holds more room, so the line never crosses
    // the words at either end of the curve.
    const nameY = heightLabelY({
      markX: mark.x,
      markY: mark.y,
      anchor,
      labelWidth,
      runs: plot.runs,
      padTop: plot.pad.top,
      baseY: plot.baseY,
    })
    // The words sit on a paper chip, because grain behind small text is hard to read.
    const chipX = anchor === 'end' ? mark.x + dx - labelWidth - 6 : mark.x + dx - 6
    return { mark, anchor, dx, name, heightText, nameY, chipX, chipW: labelWidth + 12 }
  }), [labelled, width, compact, plot])

  const peak = plot.peak
  const peakLabel = peak ? overviewPinText(peak.title, compact ? 18 : 24) : ''
  const peakBoxW = Math.min(
    Math.max(80, width - 20),
    Math.max(compact ? 132 : 156, Math.round(peakLabel.length * 6.4) + 24),
  )
  // The box stays at the right unless the road or an end label is there. The
  // middle takes it then, if the middle leaves more room.
  const peakBoxX = useMemo(() => {
    const land = skylineLandTop(plot)
    const room = (x: number) => Math.min(
      ...[0, 0.25, 0.5, 0.75, 1].map(part => land(x + peakBoxW * part) ?? plot.baseY),
      ...endLabels
        .filter(label => label.chipX < x + peakBoxW + 6 && label.chipX + label.chipW > x - 6)
        .map(label => label.nameY - 12),
    )
    const right = Math.max(6, width - peakBoxW - 10)
    const middle = (width - peakBoxW) / 2
    return room(right) < PEAK_BOX_Y + PEAK_BOX_H + 6 && room(middle) > room(right) ? middle : right
  }, [plot, width, peakBoxW, endLabels])

  return (
    <div ref={ref} className="ovw-elev" data-sky={skylineSky(stats.maxM)}>
      <ArtCanvas className="ovw-elev-art ovw-elev-hills" paint={paintBackdrop} />
      <ArtCanvas className="ovw-elev-art ovw-elev-area" paint={paintLand} />
      <svg
        className="ovw-elev-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={[
          'Illustrative route heights from public terrain estimates.',
          bands.length > 0 ? 'Paid days are marked in yellow.' : '',
          `Lowest place ${Math.round(stats.minM)} metres, highest place ${Math.round(stats.maxM)} metres.`,
          peak ? `The highest is ${peak.title}.` : '',
        ].filter(Boolean).join(' ')}
      >
        <defs>
          <linearGradient id={paidId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ovw-elev-paid-top" />
            <stop offset="1" className="ovw-elev-paid-bottom" />
          </linearGradient>
          {/* One clip for the line and every fill: the plot rect at the card's
              own corner radius. The curve stops on the plot edge. */}
          <clipPath id={plotId}>
            <rect x="0" y="0" width={width} height={height} rx="18" />
          </clipPath>
        </defs>

        <rect className="ovw-elev-band" x="0" y={plot.baseY} width={width} height={height - plot.baseY} aria-hidden="true" />

        <g clipPath={`url(#${plotId})`}>
          {/* A paid head or tail keeps the road going flat to the chart edge.
              The fill is gold, and the line below stays the same stroke. */}
          {paidEdges.head > 0 && headY != null && (
            <path
              className="ovw-elev-paid-area"
              d={`M 0 ${headY} L ${paidEdges.head} ${headY} L ${paidEdges.head} ${plot.baseY} L 0 ${plot.baseY} Z`}
              fill={`url(#${paidId})`}
            />
          )}
          {bridges.map(bridge => (
            <path key={`area-${bridge.key}`} className="ovw-elev-paid-area" d={bridge.area} fill={`url(#${paidId})`} />
          ))}
          {paidEdges.tail > 0 && tailY != null && (
            <path
              className="ovw-elev-paid-area"
              d={`M ${width - paidEdges.tail} ${tailY} L ${width} ${tailY} L ${width} ${plot.baseY} L ${width - paidEdges.tail} ${plot.baseY} Z`}
              fill={`url(#${paidId})`}
            />
          )}
          {plot.runs.map((run, index) => (
            // `pathLength={1}` lets the CSS dash draw run the whole curve once,
            // instead of leaving it dotted at its real length.
            <path key={`line-${index}`} className="ovw-elev-line" d={run.line} pathLength={1} />
          ))}
          {bridges.map(bridge => (
            <path key={`line-${bridge.key}`} className="ovw-elev-line" d={bridge.line} pathLength={1} />
          ))}
        </g>

        {/* One group, so the marks arrive as one beat in the CSS cascade. */}
        <g className="ovw-elev-marks">
          {plot.marks.map(mark => (
            <circle
              key={`${mark.kind}-${mark.distanceKm}-${mark.title}`}
              className={`ovw-elev-dot is-${mark.kind}`}
              cx={mark.x}
              cy={mark.y}
              r={mark.kind === 'destination' ? 7 : mark.kind === 'start' ? 6 : 4.5}
            />
          ))}
        </g>

        <g className="ovw-elev-labels">
          {endLabels.map(({ mark, anchor, dx, name, heightText, nameY, chipX, chipW }) => (
            <g key={`label-${mark.title}-${mark.distanceKm}`}>
              <rect className="ovw-elev-chip" x={chipX} y={nameY - 12} width={chipW} height={30} rx="8" />
              <text className="ovw-elev-name" x={mark.x + dx} y={nameY} textAnchor={anchor}>
                {name}
              </text>
              <text className="ovw-elev-height" x={mark.x + dx} y={nameY + 13} textAnchor={anchor}>
                {heightText}
              </text>
            </g>
          ))}
          {paidLabels.map(band => {
            const [dayPart, planPart = 'paid plan'] = band.label.split(' · ')
            const cx = band.x + band.width / 2
            const stacked = band.width < 120
            return (
              <text
                key={`paid-label-${band.x}-${band.width}`}
                className="ovw-elev-paid-label"
                x={cx}
                y={stacked ? plot.baseY - 16 : plot.baseY - 8}
                textAnchor="middle"
              >
                {stacked ? (
                  <>
                    <tspan x={cx}>{dayPart}</tspan>
                    <tspan x={cx} dy="12">{planPart}</tspan>
                  </>
                ) : band.label}
              </text>
            )
          })}
        </g>

        {peak && (
          <g className="ovw-elev-peak">
            <line
              className="ovw-elev-leader"
              x1={peak.x}
              y1={peak.y}
              x2={peak.x < peakBoxX + peakBoxW / 2 ? peakBoxX + 16 : peakBoxX + peakBoxW - 16}
              y2={PEAK_BOX_Y + PEAK_BOX_H}
            />
            <rect x={peakBoxX} y={PEAK_BOX_Y} width={peakBoxW} height={PEAK_BOX_H} rx="8" />
            <text className="ovw-elev-peak-title" x={peakBoxX + 10} y={PEAK_BOX_Y + 14}>
              {peakLabel}
            </text>
            <text className="ovw-elev-peak-value" x={peakBoxX + 10} y={PEAK_BOX_Y + 27}>
              {Math.round(peak.elevationM).toLocaleString('en-IN')} m
              {peak.dayIndex != null ? ` · Day ${peak.dayIndex + 1}` : ''}
            </text>
          </g>
        )}

        <g className="ovw-elev-axes">
          {plot.ticksX.map((tick, index) => (
            <text
              key={`x-${tick.label}`}
              className="ovw-elev-axis is-x"
              x={Math.max(STRIP_INSET, Math.min(width - STRIP_INSET, tick.x))}
              y={plot.baseY + 18}
              textAnchor={index === 0 ? 'start' : index === plot.ticksX.length - 1 ? 'end' : 'middle'}
            >
              {tick.label}
            </text>
          ))}
        </g>
      </svg>
      {showPaidLegend && (
        <p className="ovw-elev-paid-legend">
          <span className="ovw-elev-paid-swatch" aria-hidden="true" />
          Paid days
        </p>
      )}
    </div>
  )
}

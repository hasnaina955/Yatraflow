// ============ The route card's skyline ============
// Turns the plotted height curve into grain layers: a sky, two far ranges and
// the road's own land. The land follows the plotted curve exactly. The ranges
// are scenery and carry no height of their own.
import { clamp01, grainRamp, hexToRgb, parseGrainStops, type GrainLayer, type Rgb } from './art/grain'
import { smoothRouteHeightAt, type RouteHeightPlot } from './elevationPlot'

/** The sky follows the trip's own highest place, so a coast never looks alpine. */
export type SkylineSky = 'high' | 'hills' | 'low'

export function skylineSky(maxM: number): SkylineSky {
  return maxM >= 2500 ? 'high' : maxM >= 600 ? 'hills' : 'low'
}

type SkylinePlot = Pick<RouteHeightPlot, 'width' | 'height' | 'baseY' | 'topM' | 'pad'> & {
  runs: ReadonlyArray<{ points: ReadonlyArray<{ x: number; y: number }> }>
}

/** Light specks start here, on the road's own land. They mark height, not snow. */
const SPECKS_FROM_M = 4300
const LIGHT: Rgb = [254, 253, 251]

/** The land's top edge. Null where no place has a height, so a gap stays a gap. */
export function skylineLandTop(plot: SkylinePlot): (x: number) => number | null {
  const runs = plot.runs.filter(run => run.points.length > 1).map(run => ({
    from: run.points[0].x,
    to: run.points[run.points.length - 1].x,
    at: smoothRouteHeightAt(run.points),
  }))
  return x => runs.find(run => x >= run.from - 0.5 && x <= run.to + 0.5)?.at(x) ?? null
}

/** The land with its gaps bridged. The far ranges lean on it, so they never step at a gap. */
function skylineLean(plot: SkylinePlot): (x: number) => number {
  const land = skylineLandTop(plot)
  const points = plot.runs.flatMap(run => run.points)
  return x => {
    const known = land(x)
    if (known != null) return known
    const before = [...points].reverse().find(point => point.x <= x)
    const after = points.find(point => point.x >= x)
    if (!before || !after) return (before ?? after)?.y ?? plot.baseY
    const part = (x - before.x) / Math.max(1, after.x - before.x)
    return before.y + (after.y - before.y) * part * part * (3 - 2 * part)
  }
}

/** Rounds a summit off near the plot's top edge, so no peak is cut flat. */
const settle = (value: number) => value <= 0.75 ? value : 0.75 + 0.22 * Math.tanh((value - 0.75) / 0.22)

const fold = (value: number) => 1 - Math.abs(((value % 2) + 2) % 2 - 1)

/** Four folded waves. Sharp for a mountain trip, round for a low one. */
function ridge(at: number, seed: number, sharp: boolean): number {
  let sum = 0
  let size = 0.56
  let step = 3.1
  for (let octave = 0; octave < 4; octave++) {
    const wave = fold(at * step + seed * (octave + 1) + 0.35 * Math.sin(at * 5.3 + seed))
    sum += size * (sharp ? wave : wave * wave * (3 - 2 * wave))
    size *= sharp ? 0.46 : 0.3
    step *= 2.07
  }
  return sum
}

/** A far range. It leans on the road's height, so it never hides a low trip in peaks. */
export function skylineRange(plot: SkylinePlot, maxM: number, near: boolean): (x: number) => number {
  const lean = skylineLean(plot)
  const height = plot.baseY - plot.pad.top
  const rough = clamp01(maxM / 3000)
  const [floor, follow, size, seed, shift] = near ? [0.16, 0.52, 0.34, 4.71, -0.04] : [0.3, 0.42, 0.48, 1.37, 0.04]
  return x => {
    const road = (plot.baseY - lean(Math.min(plot.width, Math.max(0, x + shift * plot.width)))) / height
    const wave = ridge(x / plot.width * Math.max(0.55, plot.width / 900), seed, rough > 0.8)
    return plot.baseY - height * settle(floor * (0.45 + 0.55 * rough) + follow * road + size * (0.3 + 0.7 * rough) * wave)
  }
}

/** The backdrop and the land, as two pictures, so CSS can bring them in apart. */
export function skylineLayers(
  plot: SkylinePlot,
  maxM: number,
  read: (name: string) => string,
): { backdrop: GrainLayer[]; land: GrainLayer[] } {
  const height = plot.baseY - plot.pad.top
  const ramp = (name: string) => grainRamp(parseGrainStops(read(name)))
  const landTop = skylineLandTop(plot)
  const lean = skylineLean(plot)
  const sun = hexToRgb(read('--ovw-art-sun')) ?? LIGHT
  return {
    backdrop: [
      {
        ramp: ramp('--ovw-art-sky'), reach: plot.baseY, amount: 0.26, top: () => -1,
        sun: { x: plot.width * 0.141, y: plot.height * 0.207, radius: 13, halo: plot.height * 0.3, colour: sun },
      },
      { ramp: ramp('--ovw-art-far'), reach: height * 0.55, amount: 0.5, top: skylineRange(plot, maxM, false) },
      { ramp: ramp('--ovw-art-near'), reach: height * 0.6, amount: 0.5, top: skylineRange(plot, maxM, true) },
    ],
    land: [
      // A stretch with no height stays blank card, so no range reads as land there.
      { ramp: ramp('--ovw-art-gap'), reach: height, amount: 0, top: x => landTop(x) == null ? lean(x) : null },
      {
        ramp: ramp('--ovw-art-land'), reach: height * 0.85, amount: 0.55, top: landTop,
        specks: {
          colour: LIGHT,
          share: y => clamp01(((plot.baseY - y) / height * plot.topM - SPECKS_FROM_M) / 1100) * 0.85,
        },
      },
    ],
  }
}

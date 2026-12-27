import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { routeHeightCurve, routeHeightStats, type RouteHeightPoint } from '../src/lib/elevation'
import { buildRouteHeightPlot } from '../src/lib/elevationPlot'
import { skylineLandTop, skylineLayers, skylineRange, skylineSky } from '../src/lib/skylineScene'

const CSS = readFileSync('src/styles/legacy/17-overview-tiles-and-cover.css', 'utf8')

function plotOf(heights: Array<number | null>) {
  const points = heights.map((elevationM, index) => ({
    key: String(index), title: `Place ${index}`,
    kind: index === 0 ? 'start' : index === heights.length - 1 ? 'destination' : 'stop',
    dayIndex: index, lat: 0, lng: 0, distanceKm: index * 60, elevationM, breakBefore: false,
  })) as RouteHeightPoint[]
  const stats = routeHeightStats(points)
  if (!stats) throw new Error('The sample trip needs heights.')
  return { plot: buildRouteHeightPlot(points, routeHeightCurve(points), stats, 340, 153), maxM: stats.maxM }
}

describe('the route skyline', () => {
  it('takes its sky from the highest place', () => {
    expect([5360, 1500, 430].map(skylineSky)).toEqual(['high', 'hills', 'low'])
  })

  it('puts the land on every plotted height', () => {
    const { plot } = plotOf([3500, 5360, 3090, 3700, 4250])
    const land = skylineLandTop(plot)
    for (const mark of plot.marks) expect(land(mark.x)).toBeCloseTo(mark.y, 3)
  })

  it('draws no land where a height is missing', () => {
    const { plot, maxM } = plotOf([3500, 5360, 3090, null, 4250, 5360])
    const from = plot.runs[0].points.at(-1)!.x
    const to = plot.runs[1].points[0].x
    const middle = (from + to) / 2
    expect(skylineLandTop(plot)(middle)).toBeNull()
    const [gap, land] = skylineLayers(plot, maxM, () => '#0D8D82 0%').land
    expect(gap.top(middle)).not.toBeNull()
    expect(land.top(middle)).toBeNull()
    expect(gap.top((plot.runs[0].points[0].x + from) / 2)).toBeNull()
  })

  it.each([[[3500, 5360, 3090, 5360]], [[55, 970, 1500, 50]], [[215, 170, 430, 215]]])('keeps the ranges in the plot, with no flat top: %j', heights => {
    const { plot, maxM } = plotOf(heights)
    for (const near of [false, true]) {
      const range = skylineRange(plot, maxM, near)
      for (let x = 0; x <= plot.width; x += 2) {
        expect(range(x)).toBeGreaterThan(plot.pad.top)
        expect(range(x)).toBeLessThanOrEqual(plot.baseY)
      }
    }
  })

  it('keeps the ranges low behind a flat trip', () => {
    const top = (heights: number[]) => {
      const { plot, maxM } = plotOf(heights)
      const range = skylineRange(plot, maxM, false)
      let sum = 0
      for (let x = 0; x < plot.width; x++) sum += (plot.baseY - range(x)) / plot.baseY / plot.width
      return sum
    }
    expect(top([215, 170, 430, 215])).toBeLessThan(top([3500, 5360, 3090, 5360]))
  })

  it('has a full palette for every sky, light and dark', () => {
    for (const theme of ['', ":root[data-theme='dark'] "]) {
      for (const sky of ['', "[data-sky='high']", "[data-sky='hills']"]) {
        const start = CSS.indexOf(`\n${theme}.ovw-elev${sky} {`)
        expect(start, `${theme}.ovw-elev${sky}`).toBeGreaterThan(-1)
        const rule = CSS.slice(start, CSS.indexOf('\n}', start))
        for (const name of ['sky', 'far', 'near']) expect(rule).toContain(`--ovw-art-${name}: #`)
      }
    }
  })

  it('keeps the distance strip dark at night, with light labels', () => {
    const light = (name: string, theme: string) => {
      const start = CSS.indexOf(`\n${theme}.ovw-elev {`)
      const rule = CSS.slice(start, CSS.indexOf('\n}', start))
      const hex = rule.slice(rule.indexOf(`${name}: #`) + name.length + 3).slice(0, 6)
      const [r, g, b] = [0, 2, 4].map(at => {
        const part = parseInt(hex.slice(at, at + 2), 16) / 255
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const theme of ['', ":root[data-theme='dark'] "]) {
      const strip = light('--ovw-strip', theme)
      expect(strip).toBeLessThan(0.12)
      expect((light('--ovw-strip-ink', theme) + 0.05) / (strip + 0.05)).toBeGreaterThan(4.5)
    }
  })

  it('keeps the first and last distance off the edges', () => {
    const chart = readFileSync('src/components/trips/OverviewElevationProfile.tsx', 'utf8')
    expect(chart).toMatch(/x=\{Math\.max\(STRIP_INSET, Math\.min\(width - STRIP_INSET, tick\.x\)\)\}/)
  })
})

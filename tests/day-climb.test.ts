import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { climbLayers, climbLine, climbPlot, dayClimbOf } from '../src/lib/dayClimb'
import { elevationTileFor, type ElevationTile, type RouteHeightPoint } from '../src/lib/elevation'
import { grainRamp, parseGrainStops } from '../src/lib/art/grain'
import { contourStep, paintContours, PATCH_MAX_TILES, patchPosition, patchTiles, patchView, terrainPatch } from '../src/lib/terrainPatch'

const LEH = { title: 'Leh', lat: 34.1526, lng: 77.5771 }
const PASS = { title: 'Khardung La', lat: 34.2787, lng: 77.6046 }
const HUNDER = { title: 'Hunder', lat: 34.575, lng: 77.475 }

const height = (place: typeof LEH, elevationM: number | null, dayIndex = 0): RouteHeightPoint => ({
  ...place, key: place.title, kind: 'stop', dayIndex, distanceKm: 0, elevationM,
})

/** Ground that rises to the east, as a Terrarium tile. */
function slopeTile(key: { x: number }): ElevationTile {
  const rgba = new Uint8ClampedArray(256 * 256 * 4)
  for (let index = 0; index < 256 * 256; index++) {
    const metres = 32768 + 1000 + ((key.x % 4) * 256 + index % 256) * 2
    rgba[index * 4] = metres >> 8
    rgba[index * 4 + 1] = metres & 255
  }
  return { size: 256, rgba }
}

describe('a day\'s climb', () => {
  it('adds the rises and the drops, and names the highest place', () => {
    const climb = dayClimbOf([LEH, PASS, HUNDER], [height(LEH, 3400), height(PASS, 5360), height(HUNDER, 3100)])
    expect(climb).toMatchObject({ riseM: 1960, fallM: 2260, minM: 3100 })
    expect(climb?.top.title).toBe('Khardung La')
  })

  it('matches a place by where it is and not by its order', () => {
    const climb = dayClimbOf([PASS, HUNDER], [height(HUNDER, 3100, 4), height(LEH, 3400), height(PASS, 5360, 2)])
    expect(climb?.places.map(place => place.elevationM)).toEqual([5360, 3100])
  })

  it('has no hill when a height is missing, when the day stays put or when it is flat', () => {
    expect(dayClimbOf([LEH, PASS], [height(LEH, 3400), height(PASS, null)])).toBeNull()
    expect(dayClimbOf([LEH, PASS], [height(LEH, 3400)])).toBeNull()
    expect(dayClimbOf([LEH, LEH], [height(LEH, 3400)])).toBeNull()
    expect(dayClimbOf([LEH, HUNDER], [height(LEH, 200), height(HUNDER, 300)])).toBeNull()
  })

  it('draws a harder day taller, on one scale', () => {
    const rise = (metres: number) => {
      const plot = climbPlot(dayClimbOf([LEH, HUNDER], [height(LEH, 1000), height(HUNDER, 1000 + metres)])!, 340, 148)
      return plot.marks[0].y - plot.marks[1].y
    }
    expect(rise(2000) / rise(500)).toBeCloseTo(4, 5)
    expect(rise(4500)).toBeLessThan(148)
  })

  it('keeps the land on each place and between its two neighbours', () => {
    const plot = climbPlot(dayClimbOf([LEH, PASS, HUNDER], [height(LEH, 3400), height(PASS, 5360), height(HUNDER, 3100)])!, 340, 148)
    for (const mark of plot.marks) expect(plot.at(mark.x)).toBeCloseTo(mark.y, 5)
    const ys = plot.marks.map(mark => mark.y)
    for (let x = 0; x <= 340; x += 5) {
      expect(plot.at(x)).toBeGreaterThanOrEqual(Math.min(...ys) - 1e-6)
      expect(plot.at(x)).toBeLessThanOrEqual(Math.max(...ys) + 1e-6)
      for (const layer of climbLayers(plot, () => '#0D8D82 0%').slice(1)) expect(layer.top(x)).toBeGreaterThan(0)
    }
    expect(climbLine(plot)).toMatch(/^M0\.0 [\d.]+ L/)
  })
})

describe('contour lines from real ground', () => {
  const view = patchView([LEH, PASS, HUNDER], 340 / 148)
  const keys = patchTiles(view)

  it('frames every place, in the shape of the picture', () => {
    expect(view.width / view.height).toBeCloseTo(340 / 148, 5)
    for (const place of [LEH, PASS, HUNDER]) {
      const at = patchPosition(view, place)
      for (const value of [at.x, at.y]) {
        expect(value).toBeGreaterThan(0.05)
        expect(value).toBeLessThan(0.95)
      }
    }
  })

  it('asks for few tiles, and they cover the places', () => {
    expect(keys.length).toBeLessThanOrEqual(PATCH_MAX_TILES)
    for (const place of [LEH, PASS, HUNDER]) {
      const tile = elevationTileFor(place.lat, place.lng, keys[0].z)
      expect(keys).toContainEqual({ z: keys[0].z, x: tile.x, y: tile.y })
    }
    expect(patchTiles(patchView([{ lat: 8, lng: 77 }, { lat: 34, lng: 78 }], 2)).length).toBeLessThanOrEqual(PATCH_MAX_TILES)
  })

  it('reads the ground, and draws nothing when a tile is missing', () => {
    const tiles = new Map(keys.map(key => [`${key.z}/${key.x}/${key.y}`, slopeTile(key)]))
    const patch = terrainPatch(view, tiles, keys[0].z)
    expect(patch).not.toBeNull()
    expect(patch!.minM).toBeGreaterThanOrEqual(1000)
    expect(patch!.maxM).toBeGreaterThan(patch!.minM)
    tiles.delete([...tiles.keys()][0])
    expect(terrainPatch(view, tiles, keys[0].z)).toBeNull()
  })

  it('uses round steps, about ten to a picture', () => {
    expect([90, 1400, 3200, 6000].map(contourStep)).toEqual([10, 200, 500, 500])
  })

  it('paints every pixel, with lines where the height passes a step', () => {
    const heights = Float32Array.from({ length: 16 * 8 }, (_, index) => 1000 + (index % 16) * 40)
    const data = new Uint8ClampedArray(64 * 32 * 4)
    paintContours(data, 64, 32, 1, { columns: 16, rows: 8, heights, minM: 1000, maxM: 1600, stepM: 100 }, grainRamp(parseGrainStops('#FFFFFF 0%, #FFFFFF 100%')), [0, 0, 0], [255, 255, 255])
    const row = Array.from({ length: 64 }, (_, column) => data[(16 * 64 + column) * 4])
    expect(data.every((value, index) => index % 4 !== 3 || value === 255)).toBe(true)
    expect(row.filter((value, index) => value < 200 && !(row[index - 1] < 200)).length).toBeGreaterThanOrEqual(4)
  })
})

describe('the hill on an open Timeline day', () => {
  const card = readFileSync('src/pages/trip/timeline/DayClimbCard.tsx', 'utf8')
  const tab = readFileSync('src/pages/trip/TimelineTab.tsx', 'utf8')
  const css = readFileSync('src/styles/pages/workspace-timeline.css', 'utf8')

  it('loads the ground on a tap and not before', () => {
    expect(card).toMatch(/if \(!fromAbove\) return\s+const controller/)
  })

  it('reads the Overview heights once for the trip, for an open day only', () => {
    expect(tab).toMatch(/anyDayOpen \? overviewRouteRows\(trip\) : NO_ROUTE_ROWS/)
    expect(tab.match(/useTripElevation\(/g)).toHaveLength(1)
  })

  it('credits the source and says what is a guess', () => {
    expect(card).toContain('{ELEVATION_ATTRIBUTION}')
    expect(card).toContain('the dashed line is not the road')
  })

  it('stays still for reduced motion', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s+\.day-climb-art, \.day-climb-side, \.day-climb-road \{ transition: none; \}/)
  })
})

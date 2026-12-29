// ============ A patch of real ground, for contour lines ============
// Reads the public terrain tiles around one day's places. The tiles come from
// the source and cache that the route heights use. They load only when someone
// asks to see the day from above.
import { elevationTileFor, tileHeightAt, type ElevationTile, type ElevationTileKey } from './elevation'
import { clamp01, type Rgb } from './art/grain'

/** A patch never needs more tiles than this. */
export const PATCH_MAX_TILES = 6
export const PATCH_COLUMNS = 72
/** Less than this across, in kilometres, and one hillside fills the picture. */
const MIN_ACROSS_KM = 8

interface PatchPlace { lat: number; lng: number }

export interface PatchView {
  /** The left and top edge in web map units, where the world is 1 wide. */
  x: number
  y: number
  width: number
  height: number
}

const mapX = (lng: number) => (lng + 180) / 360
const mapY = (lat: number) => {
  const angle = Math.max(-85, Math.min(85, lat)) * Math.PI / 180
  return (1 - Math.log(Math.tan(angle) + 1 / Math.cos(angle)) / Math.PI) / 2
}
const latAt = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI

/** The box that holds every place with room round it, in the picture's own shape. */
export function patchView(places: readonly PatchPlace[], aspect: number): PatchView {
  const xs = places.map(place => mapX(place.lng))
  const ys = places.map(place => mapY(place.lat))
  const middleX = (Math.min(...xs) + Math.max(...xs)) / 2
  const middleY = (Math.min(...ys) + Math.max(...ys)) / 2
  const kmPerUnit = 40075 * Math.cos(latAt(middleY) * Math.PI / 180)
  let width = Math.max((Math.max(...xs) - Math.min(...xs)) * 1.3, MIN_ACROSS_KM / kmPerUnit)
  let height = (Math.max(...ys) - Math.min(...ys)) * 1.6
  if (width / aspect > height) height = width / aspect
  else width = height * aspect
  return { x: middleX - width / 2, y: middleY - height / 2, width, height }
}

/** Where a place falls on the picture, from 0 to 1 each way. */
export function patchPosition(view: PatchView, place: PatchPlace): { x: number; y: number } {
  return { x: (mapX(place.lng) - view.x) / view.width, y: (mapY(place.lat) - view.y) / view.height }
}

/** The finest tiles that cover the view inside the cap. */
export function patchTiles(view: PatchView): ElevationTileKey[] {
  for (let z = 12; z > 0; z--) {
    const from = elevationTileFor(latAt(view.y), view.x * 360 - 180, z)
    const to = elevationTileFor(latAt(view.y + view.height), (view.x + view.width) * 360 - 180, z)
    if ((to.x - from.x + 1) * (to.y - from.y + 1) > PATCH_MAX_TILES) continue
    const keys: ElevationTileKey[] = []
    for (let y = from.y; y <= to.y; y++) for (let x = from.x; x <= to.x; x++) keys.push({ z, x, y })
    return keys
  }
  return [{ z: 0, x: 0, y: 0 }]
}

export interface TerrainPatch {
  columns: number
  rows: number
  /** Metres, row by row. The sea reads as 0. */
  heights: Float32Array
  minM: number
  maxM: number
  /** Metres between two lines. */
  stepM: number
}

/**
 * The ground as a small, even grid. Each cell is the mean of nine readings, so
 * the lines show the shape of the hills and not every rock. Null when a tile is
 * missing: a patch with a hole is not drawn.
 */
export function terrainPatch(view: PatchView, tiles: ReadonlyMap<string, ElevationTile>, zoom: number): TerrainPatch | null {
  const columns = PATCH_COLUMNS
  const rows = Math.max(8, Math.round(columns * view.height / view.width))
  const heights = new Float32Array(columns * rows)
  let minM = Infinity
  let maxM = -Infinity
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let sum = 0
      for (let part = 0; part < 9; part++) {
        // Held inside the view, because only its own tiles are loaded.
        const x = view.x + clamp01((column + (part % 3 - 1) / 3) / (columns - 1)) * view.width
        const y = view.y + clamp01((row + (Math.floor(part / 3) - 1) / 3) / (rows - 1)) * view.height
        const at = elevationTileFor(latAt(y), x * 360 - 180, zoom)
        const tile = tiles.get(`${zoom}/${at.x}/${at.y}`)
        const height = tile ? tileHeightAt(tile, at.px, at.py) : null
        if (height == null) return null
        sum += Math.max(0, height)
      }
      const mean = sum / 9
      heights[row * columns + column] = mean
      minM = Math.min(minM, mean)
      maxM = Math.max(maxM, mean)
    }
  }
  return { columns, rows, heights, minM, maxM, stepM: contourStep(maxM - minM) }
}

/** A round step that gives about ten lines. */
export function contourStep(rangeM: number): number {
  return [10, 20, 50, 100, 200, 250].find(step => rangeM / step <= 12) ?? 500
}

/** The four weights of a smooth curve through a grid, for a position between two cells. */
function weights(part: number): [number, number, number, number] {
  const rest = 1 - part
  return [
    rest * rest * rest / 6,
    (3 * part * part * part - 6 * part * part + 4) / 6,
    (-3 * part * part * part + 3 * part * part + 3 * part + 1) / 6,
    part * part * part / 6,
  ]
}

/** The colour scale ends here, in metres. */
export const CONTOUR_TOP_M = 6600

/** Paints height colours and lines into RGBA bytes. Every fifth line is heavier. */
export function paintContours(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  scale: number,
  patch: TerrainPatch,
  ramp: Uint8ClampedArray,
  ink: Rgb,
  pale: Rgb,
): void {
  const { columns, rows, heights, stepM } = patch
  const pick = (value: number, limit: number) => Math.max(0, Math.min(limit - 1, value))
  const across = Array.from({ length: width }, (_, column) => {
    const at = column / Math.max(1, width - 1) * (columns - 1)
    return { base: Math.floor(at), w: weights(at - Math.floor(at)) }
  })
  const field = new Float32Array(width * height)
  const line = new Float32Array(columns)
  for (let row = 0; row < height; row++) {
    const at = row / Math.max(1, height - 1) * (rows - 1)
    const base = Math.floor(at)
    const down = weights(at - base)
    for (let column = 0; column < columns; column++) {
      line[column] = 0
      for (let part = 0; part < 4; part++) line[column] += down[part] * heights[pick(base + part - 1, rows) * columns + column]
    }
    for (let column = 0; column < width; column++) {
      const { base: from, w } = across[column]
      let sum = 0
      for (let part = 0; part < 4; part++) sum += w[part] * line[pick(from + part - 1, columns)]
      field[row * width + column] = sum
    }
  }
  const steps = ramp.length / 3 - 1
  for (let row = 0, pixel = 0; row < height; row++) {
    for (let column = 0; column < width; column++, pixel += 4) {
      const here = field[row * width + column]
      const slope = Math.hypot(
        field[row * width + pick(column + 1, width)] - field[row * width + pick(column - 1, width)],
        field[pick(row + 1, height) * width + column] - field[pick(row - 1, height) * width + column],
      ) / 2
      const from = Math.round(clamp01(here / CONTOUR_TOP_M) * steps) * 3
      const level = here / stepM
      const nearest = Math.round(level)
      const heavy = nearest % 5 === 0
      const gap = Math.abs(level - nearest) * stepM / (slope + 0.02)
      const cover = nearest === 0 ? 0 : clamp01((heavy ? 0.85 : 0.45) * scale + 0.5 - gap) * (heavy ? 0.85 : 0.55)
      const light = ramp[from] * 0.3 + ramp[from + 1] * 0.59 + ramp[from + 2] * 0.11
      const tone = light > 120 ? ink : pale
      for (let channel = 0; channel < 3; channel++) {
        data[pixel + channel] = ramp[from + channel] + (tone[channel] - ramp[from + channel]) * cover
      }
      data[pixel + 3] = 255
    }
  }
}

// ============ Grain: gradients that meet in specks ============
// Pure pixel maths for the textured art. No DOM, so the tests read the same
// numbers the canvas paints. Colours come from CSS custom properties, so the
// palette stays in the stylesheet beside the other Papercut values.

export type Rgb = readonly [number, number, number]
/** One colour and its place on the gradient, from 0 to 1. */
export type GrainStop = readonly [number, Rgb]

const RAMP = 256
const TILE = 256

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

export function hexToRgb(hex: string): Rgb | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const packed = parseInt(match[1], 16)
  return [packed >> 16, (packed >> 8) & 255, packed & 255]
}

/** Reads "#0B5F67 0%, #F2A33A 100%", the form a CSS gradient also takes. */
export function parseGrainStops(value: string): GrainStop[] {
  const stops: GrainStop[] = []
  for (const part of value.split(',')) {
    const match = /(#[0-9a-f]{6})\s+(\d+(?:\.\d+)?)%/i.exec(part)
    const colour = match ? hexToRgb(match[1]) : null
    if (match && colour) stops.push([Number(match[2]) / 100, colour])
  }
  return stops.sort((a, b) => a[0] - b[0])
}

/** The gradient as ready colours, three bytes for each step. */
export function grainRamp(stops: readonly GrainStop[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(RAMP * 3)
  if (stops.length === 0) return out
  for (let step = 0; step < RAMP; step++) {
    const at = step / (RAMP - 1)
    let index = 0
    while (index < stops.length - 2 && at > stops[index + 1][0]) index++
    const [from, a] = stops[index]
    const [to, b] = stops[Math.min(index + 1, stops.length - 1)]
    const t = to > from ? clamp01((at - from) / (to - from)) : 0
    const eased = t * t * (3 - 2 * t)
    for (let channel = 0; channel < 3; channel++) {
      out[step * 3 + channel] = a[channel] + (b[channel] - a[channel]) * eased
    }
  }
  return out
}

let tile: Float32Array | null = null

/** One noise tile, made once from a fixed seed, so each paint looks the same. */
function noiseTile(): Float32Array {
  if (tile) return tile
  tile = new Float32Array(TILE * TILE)
  let seed = 9
  for (let index = 0; index < tile.length; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    tile[index] = seed / 4294967296 - 0.5
  }
  return tile
}

export interface GrainSun { x: number; y: number; radius: number; halo: number; colour: Rgb }

export interface GrainLayer {
  ramp: Uint8ClampedArray
  /** The distance, in CSS pixels, over which the gradient runs. */
  reach: number
  /** How far the noise shakes the gradient. 0 is a clean gradient. */
  amount: number
  /** The top edge at an x position. Null draws nothing in that column. */
  top: (x: number) => number | null
  sun?: GrainSun
  /** The share of light specks at a y position, from 0 to 1. */
  specks?: { share: (y: number) => number; colour: Rgb }
}

/**
 * Paints the layers into RGBA bytes, back to front, in one pass. Each pixel is
 * worked out once, for the front layer that covers it. A pixel no layer covers
 * stays clear.
 */
export function paintGrain(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  scale: number,
  layers: readonly GrainLayer[],
): void {
  const noise = noiseTile()
  const tops = layers.map(layer => Float32Array.from({ length: width }, (_, column) => layer.top(column / scale) ?? Infinity))
  const colour = [0, 0, 0]
  const read = (layerIndex: number, x: number, y: number, column: number, grain: number) => {
    const layer = layers[layerIndex]
    const at = (clamp01((y - tops[layerIndex][column]) / layer.reach + grain * layer.amount) * (RAMP - 1) | 0) * 3
    let r = layer.ramp[at]
    let g = layer.ramp[at + 1]
    let b = layer.ramp[at + 2]
    if (layer.sun) {
      const sun = layer.sun
      const distance = Math.hypot(x - sun.x, y - sun.y) - sun.radius
      const glow = distance < 0 ? 1 : distance < sun.halo ? 0.62 * (1 - distance / sun.halo) ** 2 * (0.55 + grain * 0.9) : 0
      r += (sun.colour[0] - r) * glow
      g += (sun.colour[1] - g) * glow
      b += (sun.colour[2] - b) * glow
    }
    if (layer.specks && grain + 0.5 < layer.specks.share(y)) [r, g, b] = layer.specks.colour
    colour[0] = r
    colour[1] = g
    colour[2] = b
  }
  for (let row = 0, pixel = 0; row < height; row++) {
    const y = row / scale
    const noiseRow = ((y | 0) & (TILE - 1)) * TILE
    for (let column = 0; column < width; column++, pixel += 4) {
      const x = column / scale
      const grain = noise[noiseRow + ((x | 0) & (TILE - 1))]
      let index = layers.length - 1
      while (index >= 0 && (y - tops[index][column]) * scale < -0.5) index--
      if (index < 0) continue
      // The last half pixel of an edge blends with what lies behind it.
      const cover = clamp01((y - tops[index][column]) * scale + 0.5)
      let below = index - 1
      while (cover < 1 && below >= 0 && y < tops[below][column]) below--
      read(index, x, y, column, grain)
      if (cover < 1 && below >= 0) {
        const [r, g, b] = colour
        read(below, x, y, column, grain)
        colour[0] += (r - colour[0]) * cover
        colour[1] += (g - colour[1]) * cover
        colour[2] += (b - colour[2]) * cover
      }
      data[pixel] = colour[0]
      data[pixel + 1] = colour[1]
      data[pixel + 2] = colour[2]
      data[pixel + 3] = below >= 0 || cover === 1 ? 255 : cover * 255
    }
  }
}

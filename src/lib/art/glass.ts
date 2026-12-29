// ============ Rain on glass, and mist ============
// Rain redraws the picture behind it: soft through the wet pane, and small and
// upside down in each drop. It only draws and never reads pixels back, so a
// traveller's own photo from another address works too.
import { clamp01, type Rgb } from './grain'

type Context = CanvasRenderingContext2D

/** A fixed noise from 0 to 1, so each paint looks the same. */
function speck(x: number, y: number): number {
  let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

export interface Drop { x: number; y: number; radius: number }

/** Drops with room between them: many small ones, a few large ones. */
export function rainDrops(width: number, height: number, seed: number): Drop[] {
  const drops: Drop[] = []
  const most = Math.min(260, Math.round(width * height / 330))
  for (let index = 0; index < most * 7 && drops.length < most; index++) {
    const drop = {
      x: speck(index, seed + 1) * width,
      y: speck(index, seed + 2) * height,
      radius: 1.1 + 6.2 * speck(index, seed) ** 4.2,
    }
    if (drops.every(other => Math.hypot(other.x - drop.x, other.y - drop.y) > other.radius + drop.radius + 1.2)) drops.push(drop)
  }
  return drops
}

export interface Picture {
  source: CanvasImageSource
  width: number
  height: number
  /** The CSS object-position, from 0 to 1. */
  focusX: number
  focusY: number
}

/** The part of the picture that `object-fit: cover` shows in this box. */
export function coverCrop(picture: Pick<Picture, 'width' | 'height' | 'focusX' | 'focusY'>, width: number, height: number) {
  const scale = Math.max(width / picture.width, height / picture.height)
  const w = width / scale
  const h = height / scale
  return { x: (picture.width - w) * picture.focusX, y: (picture.height - h) * picture.focusY, width: w, height: h }
}

function paintDrop(context: Context, picture: Picture, width: number, height: number, { x, y, radius }: Drop): void {
  const crop = coverCrop(picture, width, height)
  // Each drop sees a wide piece of the picture, held inside its edges.
  const seeW = Math.min(picture.width, radius * 18 / width * crop.width)
  const seeH = Math.min(picture.height, radius * 12 / height * crop.height)
  const fromX = Math.max(0, Math.min(picture.width - seeW, crop.x + x / width * crop.width - seeW / 2))
  const fromY = Math.max(0, Math.min(picture.height - seeH, crop.y + y / height * crop.height - seeH / 2))
  context.save()
  context.beginPath()
  context.ellipse(x, y, radius, radius * 1.14, 0, 0, Math.PI * 2)
  context.clip()
  context.translate(x, y)
  context.scale(1, -1)
  context.drawImage(picture.source, fromX, fromY, seeW, seeH, -radius, -radius * 1.14, radius * 2, radius * 2.28)
  context.scale(1, -1)
  const shade = context.createLinearGradient(0, -radius, 0, radius * 1.14)
  shade.addColorStop(0, 'rgba(11, 63, 68, 0.5)')
  shade.addColorStop(0.45, 'rgba(11, 63, 68, 0)')
  shade.addColorStop(1, 'rgba(254, 253, 251, 0.38)')
  context.fillStyle = shade
  context.fillRect(-radius, -radius * 1.2, radius * 2, radius * 2.4)
  context.restore()
  context.fillStyle = 'rgba(254, 253, 251, 0.85)'
  context.beginPath()
  context.arc(x - radius * 0.32, y - radius * 0.42, Math.max(0.5, radius * 0.15), 0, Math.PI * 2)
  context.fill()
}

/** The wet pane. `soft` is a small spare canvas: its stretch makes the blur. */
export function paintRain(context: Context, picture: Picture, width: number, height: number, soft: HTMLCanvasElement): void {
  soft.width = Math.max(8, Math.round(width / 9))
  soft.height = Math.max(4, Math.round(height / 9))
  const small = soft.getContext('2d')
  if (!small) return
  const crop = coverCrop(picture, width, height)
  small.drawImage(picture.source, crop.x, crop.y, crop.width, crop.height, 0, 0, soft.width, soft.height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(soft, 0, 0, width, height)
  context.fillStyle = 'rgba(11, 63, 68, 0.3)'
  context.fillRect(0, 0, width, height)
  for (const drop of rainDrops(width, height, 4)) paintDrop(context, picture, width, height, drop)
}

/** One loose drop for CSS to slide down, cut from its own place on the pane. */
export function paintRunner(context: Context, picture: Picture, width: number, height: number, x: number, radius: number): void {
  context.translate(radius + 1 - x, radius * 1.2 + 1 - height / 2)
  paintDrop(context, picture, width, height, { x, y: height / 2, radius })
}

function cloud(x: number, y: number): number {
  let sum = 0
  let size = 0.5
  for (let octave = 0; octave < 4; octave++) {
    const i = Math.floor(x)
    const j = Math.floor(y)
    const u = (x - i) * (x - i) * (3 - 2 * (x - i))
    const v = (y - j) * (y - j) * (3 - 2 * (y - j))
    const a = speck(i, j)
    const b = speck(i + 1, j)
    const c = speck(i, j + 1)
    sum += size * (a + (b - a) * u + (c - a) * v + (a - b - c + speck(i + 1, j + 1)) * u * v)
    x = x * 2.03 + 7.1
    y = y * 2.03 + 3.7
    size *= 0.5
  }
  return sum
}

/** Long flat drifts, thick low down and thin at the top. */
export function paintMist(data: Uint8ClampedArray, width: number, height: number, scale: number, colour: Rgb, seed: number): void {
  for (let row = 0, pixel = 0; row < height; row++) {
    for (let column = 0; column < width; column++, pixel += 4) {
      const x = column / scale
      const y = row / scale
      const thick = clamp01((cloud(x / 95 + seed * 5, y / 26 + seed * 3) - 0.5 + 0.62 * row / height) * 2)
      const cover = thick * thick * (3 - 2 * thick) * 0.85
      data[pixel] = colour[0]
      data[pixel + 1] = colour[1]
      data[pixel + 2] = colour[2]
      data[pixel + 3] = 255 * clamp01(cover && cover + (speck(column, row) - 0.5) * 0.06)
    }
  }
}

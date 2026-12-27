// ============ The view from a train ============
// Strips that repeat after half their width, so CSS can slide each one for ever.
// The nearer a strip is, the longer its streaks and the faster CSS moves it.

type Context = CanvasRenderingContext2D
interface Strip { width: number; height: number; scale: number }

/** A fixed noise from 0 to 1, so each paint looks the same. */
export function speck(a: number, b: number): number {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** "#0D8D82, #2EB1A6" as a list. */
export function colourList(value: string): string[] {
  return value.match(/#[0-9a-f]{6}/gi) ?? []
}

/** How many times narrower the ground is drawn. The stretch smears it, as speed does. */
const SMEAR = 7

/** One strip of ground. `streak` is the mean length and `row` the mean thickness, in CSS pixels. */
export function paintStreaks(context: Context, strip: Strip, { colours, lamp, streak, row, seed }: {
  colours: readonly string[]; lamp: string | null; streak: number; row: number; seed: number
}): void {
  if (colours.length === 0) return
  const half = Math.max(1, Math.round(strip.width / 2 / SMEAR))
  const small = document.createElement('canvas')
  small.width = half * 2
  small.height = strip.height
  const paint = small.getContext('2d')
  if (!paint) return
  const mean = streak * strip.scale / SMEAR
  for (let y = 0, line = 0; y < strip.height; line++) {
    const thick = row * strip.scale * (0.6 + speck(line, seed) * 0.9)
    let x = -speck(line, seed + 7) * mean
    for (let index = 0; x < half; index++) {
      const length = mean * (0.35 + 1.3 * speck(index + line * 31, seed + 3))
      const pick = speck(index * 7 + line, seed + 11)
      paint.fillStyle = lamp && pick > 0.93 ? lamp : colours[Math.min(colours.length - 1, Math.floor(pick * colours.length))]
      paint.globalAlpha = 0.75 + 0.25 * speck(index, line)
      paint.fillRect(x, y, length, thick + 0.5)
      if (x + length > half) paint.fillRect(x - half, y, length, thick + 0.5)
      x += length * 0.92
    }
    y += thick
  }
  paint.globalAlpha = 1
  paint.putImageData(paint.getImageData(0, 0, half, strip.height), half, 0)
  context.imageSmoothingEnabled = true
  context.drawImage(small, 0, 0, strip.width, strip.height)
}

/** Far hills, one outline for each colour. */
export function paintHills(context: Context, strip: Strip, colours: readonly string[], seed: number): void {
  const { width, height } = strip
  const wave = (x: number, turns: number, shift: number) => Math.sin(x / (width / 2) * Math.PI * 2 * turns + shift)
  colours.forEach((colour, index) => {
    context.fillStyle = colour
    context.beginPath()
    context.moveTo(0, height)
    for (let x = 0; x <= width; x += 3) {
      context.lineTo(x, height * (0.42 + index * 0.26) - height * (0.2 * wave(x, 2 + index, seed + index * 2) + 0.12 * wave(x, 5 + index * 2, seed * 3) + 0.05 * wave(x, 11, seed + index)))
    }
    context.lineTo(width, height)
    context.fill()
  })
}

/** Poles and hanging wires, the nearest thing outside the glass. */
export function paintPoles(context: Context, strip: Strip, colour: string): void {
  const { height, scale } = strip
  const half = strip.width / 2
  const count = Math.max(1, Math.round(half / (330 * scale)))
  const gap = half / count
  context.lineWidth = scale
  for (let index = -1; index <= count * 2; index++) {
    const x = (index + 0.5) * gap
    context.fillStyle = colour
    context.globalAlpha = 0.5
    context.fillRect(x - 2.5 * scale, height * 0.1, 5 * scale, height * 0.9)
    context.globalAlpha = 0.85
    context.fillRect(x - 1.5 * scale, height * 0.1, 3 * scale, height * 0.9)
    context.fillRect(x - 9 * scale, height * 0.16, 18 * scale, 2 * scale)
    context.fillRect(x - 7 * scale, height * 0.25, 14 * scale, 2 * scale)
    context.globalAlpha = 0.55
    context.strokeStyle = colour
    for (const [side, y] of [[-8, 0.16], [8, 0.16], [-6, 0.25]]) {
      context.beginPath()
      context.moveTo(x + side * scale, height * y)
      context.quadraticCurveTo(x + gap / 2 + side * scale, height * (y + 0.2), x + gap + side * scale, height * y)
      context.stroke()
    }
  }
  context.globalAlpha = 1
}

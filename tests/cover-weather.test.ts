import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { coverCrop, paintMist, rainDrops } from '../src/lib/art/glass'
import { rainLikely } from '../src/lib/weather'

const read = (file: string) => readFileSync(file, 'utf8')

describe('when it rains on a cover', () => {
  it('needs a likely chance of rain, and a forecast', () => {
    expect(rainLikely({ code: 61, rainChancePct: 60 })).toBe(true)
    expect(rainLikely({ code: 61, rainChancePct: 59 })).toBe(false)
    expect(rainLikely(null)).toBe(false)
  })

  it('does not draw snow as rain', () => {
    expect(rainLikely({ code: 73, rainChancePct: 95 })).toBe(false)
  })
})

describe('the wet pane', () => {
  it('puts the drops inside the pane, with room between them', () => {
    const drops = rainDrops(340, 132, 4)
    expect(drops.length).toBeGreaterThan(60)
    drops.forEach((drop, index) => {
      expect(drop.x).toBeGreaterThanOrEqual(0)
      expect(drop.x).toBeLessThanOrEqual(340)
      for (const other of drops.slice(0, index)) {
        expect(Math.hypot(other.x - drop.x, other.y - drop.y)).toBeGreaterThan(other.radius + drop.radius)
      }
    })
    expect(rainDrops(340, 132, 4)).toEqual(drops)
  })

  it('shows the same part of the picture as the cover under it', () => {
    expect(coverCrop({ width: 1600, height: 1000, focusX: 0.5, focusY: 0.7 }, 800, 100)).toEqual({ x: 0, y: 560, width: 1600, height: 200 })
    expect(coverCrop({ width: 1000, height: 100, focusX: 1, focusY: 0.5 }, 100, 100)).toEqual({ x: 900, y: 0, width: 100, height: 100 })
  })
})

describe('mist', () => {
  it('is thick low down and thin at the top', () => {
    const data = new Uint8ClampedArray(120 * 60 * 4)
    paintMist(data, 120, 60, 1, [254, 253, 251], 1)
    const cover = (from: number, to: number) => {
      let sum = 0
      for (let pixel = from * 120; pixel < to * 120; pixel++) sum += data[pixel * 4 + 3]
      return sum
    }
    expect(cover(45, 60)).toBeGreaterThan(cover(0, 15) * 1.5)
  })
})

describe('weather over the day cover', () => {
  const section = read('src/pages/trip/timeline/DaySection.tsx')
  const art = read('src/components/art/CoverWeather.tsx')
  const css = read('src/styles/pages/workspace-timeline.css')

  it('draws only for a day in view, under the veil that carries the title', () => {
    expect(section).toMatch(/weather=\{\(!reviewMode \|\| inView\) && <CoverWeather/)
    expect(section.indexOf('{weather}\n')).toBeLessThan(section.indexOf('className="day-cover-veil"'))
  })

  it('never reads the pixels of a cover, so a photo from another address works', () => {
    expect(art).not.toMatch(/getImageData|toDataURL|toBlob/)
    expect(read('src/lib/art/glass.ts')).not.toMatch(/getImageData|toDataURL|toBlob/)
  })

  it('moves only on screen and stays still for reduced motion', () => {
    expect(css.match(/animation: cover-(drop|drift)[^;]*infinite[^;]*paused;/g)).toHaveLength(6)
    expect(css).toMatch(/\.cover-mist-drift, \.cover-rain-drop \{ animation: none; \}/)
  })
})

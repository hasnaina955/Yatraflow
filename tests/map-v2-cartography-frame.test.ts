import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { addInsets, clampInsets, coverInsets, frameOverflow, hasOverflow, mergeInsets, projectAtCamera, safeRect, type FrameInsets } from '../src/lib/mapStyles/cameraFrame'

const canvas = { left: 20, top: 175, right: 1405, bottom: 983 }

describe('map v2 camera frame', () => {
  it('reads a tall left panel as a left inset and a tall right panel as a right inset', () => {
    const insets = coverInsets(canvas, [
      { left: 32, top: 187, right: 412, bottom: 971 },
      { left: 1021, top: 261, right: 1393, bottom: 971 },
    ])
    expect(insets.left).toBe(412 - 20)
    expect(insets.right).toBe(1405 - 1021)
    expect(insets.top).toBe(0)
    expect(insets.bottom).toBe(0)
  })

  it('reads a shorter right side panel as a right inset, not a top inset', () => {
    const desktop = { left: 0, top: 0, right: 1223, bottom: 639 }
    const shortDeck = coverInsets(desktop, [
      { left: 11, top: 11, right: 391, bottom: 525 },
      { left: 840, top: 85, right: 1212, bottom: 349 },
    ])
    const tallDeck = coverInsets(desktop, [
      { left: 11, top: 11, right: 391, bottom: 525 },
      { left: 840, top: 85, right: 1212, bottom: 629 },
    ])
    expect(shortDeck).toEqual({ top: 0, bottom: 0, left: 391, right: 1223 - 840 })
    expect(tallDeck).toEqual(shortDeck)
  })

  it('still reads a centered upper overlay as a top inset', () => {
    const desktop = { left: 0, top: 0, right: 1223, bottom: 639 }
    expect(coverInsets(desktop, [{ left: 360, top: 11, right: 860, bottom: 250 }]))
      .toEqual({ top: 250, bottom: 0, left: 0, right: 0 })
  })

  it('reads the attribution and the journey bar as the bottom inset', () => {
    const insets = coverInsets(canvas, [
      { left: 402, top: 844, right: 892, bottom: 888 },
      { left: 424, top: 899, right: 1009, bottom: 971 },
    ])
    expect(insets.bottom).toBe(983 - 844)
  })

  it('ignores a small corner control', () => {
    const insets = coverInsets(canvas, [{ left: 909, top: 780, right: 1008, bottom: 874 }])
    expect(insets).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
  })

  it('reads a wide strip at the top as the top inset', () => {
    const phone = { left: 7, top: 160, right: 383, bottom: 826 }
    expect(coverInsets(phone, [{ left: 14, top: 163, right: 376, bottom: 211 }]).top).toBe(211 - 160)
  })

  it('ignores a cover outside the canvas', () => {
    expect(coverInsets(canvas, [{ left: 0, top: 0, right: 2000, bottom: 100 }])).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
  })

  it('merges per edge with the larger value', () => {
    expect(mergeInsets({ top: 90, bottom: 90, left: 404, right: 396 }, { top: 0, bottom: 139, left: 392, right: 384 }))
      .toEqual({ top: 90, bottom: 139, left: 404, right: 396 })
  })

  it('keeps 120px of open canvas even when the insets are large', () => {
    const out = clampInsets({ width: 376, height: 666 }, { top: 200, bottom: 400, left: 100, right: 100 })
    expect(666 - out.top - out.bottom).toBeGreaterThanOrEqual(120)
    expect(out.top).toBeGreaterThan(0)
    expect(addInsets(out, { top: 0, bottom: 0, left: 0, right: 0 })).toEqual(out)
  })

  it('reports no overflow for boxes inside the safe area', () => {
    const safe = safeRect({ width: 1000, height: 800 }, { top: 100, bottom: 100, left: 100, right: 100 })
    expect(hasOverflow(frameOverflow([{ x: 500, y: 400, w: 36, h: 36 }], safe))).toBe(false)
  })

  it('reports each edge that a box crosses', () => {
    const safe = safeRect({ width: 1000, height: 800 }, { top: 100, bottom: 100, left: 100, right: 100 })
    const overflow = frameOverflow([
      { x: 500, y: 690, w: 36, h: 36 },
      { x: 90, y: 400, w: 36, h: 36 },
    ], safe)
    expect(overflow.bottom).toBe(690 + 18 - 700)
    expect(overflow.left).toBe(100 - (90 - 18))
    expect(overflow.top).toBe(0)
    expect(overflow.right).toBe(0)
  })
})

// Expected pixels are `map.project` from MapLibre 6.18 on a 1223 by 540 canvas,
// centre 75.8,26.9, zoom 9, with a left panel padding the camera.
describe('projectAtCamera matches MapLibre', () => {
  const size = { width: 1223, height: 540 }
  const padding: FrameInsets = { top: 40, bottom: 46, left: 452, right: 48 }
  const center = { lng: 75.8, lat: 26.9 }
  const cases = [
    { pitch: 0, bearing: 0, ne: [1177.59, 21.71], sw: [522.23, 593.04] },
    { pitch: 40, bearing: 0, ne: [1118.27, 109.72], sw: [420.56, 603.93] },
    { pitch: 40, bearing: -160, ne: [453.97, 645.63], sw: [936.17, 31.78] },
  ]

  it.each(cases)('at pitch $pitch and bearing $bearing', ({ pitch, bearing, ne, sw }) => {
    const camera = { center, zoom: 9, pitch, bearing, fov: 36.86989764584402 }
    for (const [point, expected] of [[[76.3, 27.2], ne], [[75.4, 26.5], sw]] as [[number, number], number[]][]) {
      const got = projectAtCamera(size, padding, camera, point)
      expect(got.x).toBeCloseTo(expected[0], 1)
      expect(got.y).toBeCloseTo(expected[1], 1)
    }
  })
})

describe('map v2 floating provider notice', () => {
  const css = readFileSync(new URL('../src/styles/components/map-v2-rail.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n')

  it('stays clear of the tool rail, the right panel and the journey bar', () => {
    const rule = css.match(/\n {2}\.mv2-workspace > \.mv2-provider-notice \{[^}]*\}/)?.[0] ?? ''
    expect(rule).toContain('right: calc(var(--mv2-deck-width)')
    expect(rule).toContain('+ 96px)')
    expect(css).toMatch(/:has\(\.mv2-ribbon, \.maplibregl-compact-show\) > \.mv2-provider-notice/)
    expect(css).toMatch(/\[data-panel-fit='short'\] > \.mv2-provider-notice/)
    expect(css).toMatch(/:has\(\.yf-stop-jump\) > \.mv2-provider-notice \{ display: none; \}/)
  })
})

import { describe, expect, it } from 'vitest'
import { grainRamp, hexToRgb, paintGrain, parseGrainStops } from '../src/lib/art/grain'

const flat = (hex: string) => grainRamp(parseGrainStops(`${hex} 0%, ${hex} 100%`))

describe('grain art', () => {
  it('reads the stops a stylesheet can hold, in order', () => {
    expect(parseGrainStops('#F2A33A 100%, #0B5F67 0%')).toEqual([[0, [11, 95, 103]], [1, [242, 163, 58]]])
    expect(parseGrainStops('')).toEqual([])
    expect(hexToRgb('var(--pw-card)')).toBeNull()
  })

  it('runs from the first stop to the last', () => {
    const ramp = grainRamp(parseGrainStops('#000000 0%, #FFFFFF 100%'))
    expect([...ramp.slice(0, 3)]).toEqual([0, 0, 0])
    expect([...ramp.slice(-3)]).toEqual([255, 255, 255])
  })

  it('leaves a pixel clear where no layer covers it', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4)
    paintGrain(data, 4, 4, 1, [{ ramp: flat('#0D8D82'), reach: 4, amount: 0, top: x => (x < 2 ? 2 : null) }])
    const alpha = (x: number, y: number) => data[(y * 4 + x) * 4 + 3]
    expect(alpha(0, 0)).toBe(0)
    expect(alpha(0, 3)).toBe(255)
    expect(alpha(3, 3)).toBe(0)
  })

  it('draws the front layer over the back one', () => {
    const data = new Uint8ClampedArray(2 * 2 * 4)
    paintGrain(data, 2, 2, 1, [
      { ramp: flat('#0D8D82'), reach: 2, amount: 0, top: () => 0 },
      { ramp: flat('#F2A33A'), reach: 2, amount: 0, top: () => 0 },
    ])
    expect([...data.slice(-4)]).toEqual([242, 163, 58, 255])
  })

  it('gives the same picture twice', () => {
    const draw = () => {
      const data = new Uint8ClampedArray(16 * 16 * 4)
      paintGrain(data, 16, 16, 1, [{ ramp: grainRamp(parseGrainStops('#0D8D82 0%, #0B3F44 100%')), reach: 16, amount: 0.5, top: () => 0 }])
      return [...data]
    }
    expect(draw()).toEqual(draw())
  })
})

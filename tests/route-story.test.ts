import { describe, expect, it } from 'vitest'
import { haversineKm } from '../src/lib/geo'
import {
  buildStory,
  STORY_TIMING,
  type LngLat,
  type StoryDay,
  type StoryInput,
  type StoryOptions,
} from '../src/lib/routeStory'

function simpleFit(points: LngLat[]): { center: LngLat; zoom: number } {
  let minLng = Infinity
  let maxLng = -Infinity
  let minLat = Infinity
  let maxLat = -Infinity
  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }
  const span = Math.max(maxLng - minLng, maxLat - minLat, 0.02)
  const zoom = Math.max(3, Math.min(13, 8 - Math.log2(span)))
  return { center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2], zoom }
}

function polylineLengthKm(coords: readonly LngLat[]): number {
  let sum = 0
  for (let i = 1; i < coords.length; i++) {
    sum += haversineKm(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0])
  }
  return sum
}

function angleDeltaDeg(a: number, b: number): number {
  return Math.abs(((((b - a) % 360) + 540) % 360) - 180)
}

function makeDay(dayNumber: number, overrides: Partial<StoryDay> = {}): StoryDay {
  const baseLng = 75 + (dayNumber - 1) * 0.6
  const baseLat = 26 + (dayNumber - 1) * 0.25
  const path: LngLat[] = [
    [baseLng, baseLat],
    [baseLng + 0.25, baseLat + 0.05],
    [baseLng + 0.45, baseLat + 0.2],
  ]
  return {
    dayNumber,
    color: `#00${String(dayNumber % 10)}f88`,
    path,
    pathKind: 'road',
    km: 60,
    driveMinutes: 90,
    stops: [
      { id: `d${dayNumber}-s1`, name: `Start ${dayNumber}`, lng: path[0][0], lat: path[0][1] },
      { id: `d${dayNumber}-s2`, name: `End ${dayNumber}`, lng: path[2][0], lat: path[2][1] },
    ],
    ...overrides,
  }
}

function sampleTrip(dayCount: number): StoryInput {
  return {
    title: 'Rajasthan loop',
    days: Array.from({ length: dayCount }, (_, i) => makeDay(i + 1)),
  }
}

function flatOptions(extra: Partial<StoryOptions> = {}): StoryOptions {
  return { cameraStyle: 'flat', fit: simpleFit, ...extra }
}

describe('routeStory', () => {
  it('returns null for empty input and skips days with neither path nor stops', () => {
    expect(buildStory({ title: 'Empty', days: [] }, flatOptions())).toBeNull()
    expect(
      buildStory(
        {
          title: 'Blank days',
          days: [makeDay(1, { path: [], stops: [] }), makeDay(2, { path: [], stops: [] })],
        },
        flatOptions(),
      ),
    ).toBeNull()

    const story = buildStory(
      {
        title: 'Filtered',
        days: [makeDay(1, { path: [], stops: [] }), makeDay(2), makeDay(3, { path: [], stops: [] }), makeDay(4)],
      },
      flatOptions(),
    )!
    expect(story).not.toBeNull()
    expect(story.segments.filter(s => s.phase === 'day').map(s => s.dayIndex)).toEqual([0, 1])
    expect(story.frameAt(STORY_TIMING.introMs + 100).caption.dayCount).toBe(2)
    expect(story.frameAt(STORY_TIMING.introMs + 100).caption.dayNumber).toBe(2)
    expect(story.frameAt(STORY_TIMING.introMs + 3100).caption.dayNumber).toBe(4)
  })

  it('computes durations for 1, 3, and 30 days and enforces the 45000 ms cap', () => {
    const one = buildStory(sampleTrip(1), flatOptions())!
    expect(one.durationMs).toBe(1500 + 3000 + 3000)

    const three = buildStory(sampleTrip(3), flatOptions())!
    expect(three.durationMs).toBe(1500 + 9000 + 3000)

    const thirty = buildStory(sampleTrip(30), flatOptions())!
    expect(thirty.durationMs).toBeLessThanOrEqual(45000)
    expect(thirty.durationMs).toBe(45000)
    const daySeg = thirty.segments.find(s => s.phase === 'day')!
    expect(daySeg.endMs - daySeg.startMs).toBe(1350)

    const forty = buildStory(sampleTrip(40), flatOptions())!
    expect(forty.durationMs).toBeLessThanOrEqual(45000)
  })

  it('supports intro and outro disabled', () => {
    const story = buildStory(sampleTrip(1), flatOptions({ intro: false, outro: false }))!
    expect(story.durationMs).toBe(3000)
    expect(story.segments).toEqual([{ phase: 'day', dayIndex: 0, startMs: 0, endMs: 3000 }])
    expect(story.frameAt(0).phase).toBe('day')
    expect(story.frameAt(3000).phase).toBe('day')
    expect(story.frameAt(3000).routes).toHaveLength(1)
    expect(story.frameAt(3000).routes[0].tip).toBeNull()
    expect(story.frameAt(3000).pins.every(p => p.scale === 1)).toBe(true)
  })

  it('never shrinks drawn length as time advances', () => {
    const story = buildStory(sampleTrip(3), flatOptions())!
    let prevTotal = 0
    for (let ms = 0; ms <= story.durationMs; ms += 33) {
      const frame = story.frameAt(ms)
      const total = frame.routes.reduce((sum, r) => sum + polylineLengthKm(r.coords), 0)
      expect(total).toBeGreaterThanOrEqual(prevTotal - 1e-9)
      prevTotal = total
    }
  })

  it('draws by real haversine distance on an unevenly spaced path', () => {
    // 10 tiny steps covering ~0.1 deg, then one huge jump covering ~1.9 deg.
    const path: LngLat[] = []
    for (let i = 0; i <= 10; i++) path.push([75 + i * 0.01, 26])
    path.push([77, 26])
    const totalKm = polylineLengthKm(path)

    const story = buildStory(
      {
        title: 'Uneven',
        days: [
          {
            dayNumber: 1,
            color: '#0f766e',
            path,
            pathKind: 'road',
            km: Math.round(totalKm),
            driveMinutes: 180,
            stops: [{ id: 'mid', name: 'Mid', lng: 76, lat: 26 }],
          },
        ],
      },
      flatOptions({ intro: false, outro: false }),
    )!

    // Day is 3000 ms: glide = 560, draw = 1950. At halfway through draw (ease = 0.5),
    // distance drawn must be ~half of totalKm (near lng 76), not point index 5.5 (lng 75.055).
    const midFrame = story.frameAt(560 + 1950 * 0.5)
    expect(midFrame.routes).toHaveLength(1)
    const drawnKm = polylineLengthKm(midFrame.routes[0].coords)
    expect(drawnKm / totalKm).toBeCloseTo(0.5, 2)
    expect(midFrame.routes[0].tip).not.toBeNull()
    expect(midFrame.routes[0].tip![0]).toBeCloseTo(76, 1)
  })

  it('clamps ms, keeps frameAt pure across call orders, and never mutates input', () => {
    const input = sampleTrip(2)
    const snapshot = structuredClone(input)
    const story = buildStory(input, { cameraStyle: 'follow', fit: simpleFit })!

    const target = 2900
    const a = story.frameAt(target)
    void story.frameAt(story.durationMs)
    void story.frameAt(0)
    void story.frameAt(500)
    const b = story.frameAt(target)
    expect(b).toEqual(a)

    expect(story.frameAt(-500)).toEqual(story.frameAt(0))
    expect(story.frameAt(story.durationMs + 5000)).toEqual(story.frameAt(story.durationMs))

    expect(() => {
      a.routes[0].coords[0][0] = 999
    }).toThrow(TypeError)
    a.caption.places.push('mutated')
    expect(story.frameAt(target).caption.places).not.toContain('mutated')
    expect(input).toEqual(snapshot)
  })

  it('renders complete final frame, empty intro, and full outro', () => {
    const input = sampleTrip(3)
    const story = buildStory(input, flatOptions())!

    const intro = story.frameAt(0)
    expect(intro.phase).toBe('intro')
    expect(intro.dayIndex).toBeNull()
    expect(intro.routes).toEqual([])
    expect(intro.pins).toEqual([])
    expect(intro.camera.pitch).toBe(0)
    expect(intro.camera.bearing).toBe(0)

    const end = story.frameAt(story.durationMs)
    expect(end.phase).toBe('outro')
    expect(end.dayIndex).toBeNull()
    expect(end.routes).toHaveLength(3)
    expect(end.routes.every(r => r.tip === null)).toBe(true)
    expect(end.pins).toHaveLength(6)
    expect(end.pins.every(p => p.scale === 1)).toBe(true)
    expect(end.camera.pitch).toBe(0)
    expect(end.camera.bearing).toBe(0)
  })

  it('keeps camera continuous every 33 ms in flat and follow styles', () => {
    const input: StoryInput = {
      title: 'Sharp turn',
      days: [
        makeDay(1, {
          path: [
            [75, 26],
            [75.5, 26],
            [75.5, 26.5],
          ],
          stops: [{ id: 's1', name: 'Corner', lng: 75.5, lat: 26 }],
        }),
        makeDay(2, {
          path: [
            [75.5, 26.5],
            [75.0, 26.5],
            [75.0, 26.0],
          ],
          stops: [{ id: 's2', name: 'West', lng: 75.0, lat: 26.5 }],
        }),
        makeDay(3, {
          path: [
            [75.0, 26.0],
            [75.4, 25.8],
          ],
          stops: [{ id: 's3', name: 'Finish', lng: 75.4, lat: 25.8 }],
        }),
      ],
    }

    for (const cameraStyle of ['flat', 'follow'] as const) {
      const story = buildStory(input, { cameraStyle, fit: simpleFit })!
      let prev = story.frameAt(0).camera
      let maxPitch = prev.pitch
      for (let ms = 33; ms <= story.durationMs; ms += 33) {
        const cur = story.frameAt(ms).camera
        const centerKm = haversineKm(prev.center[1], prev.center[0], cur.center[1], cur.center[0])
        expect(centerKm).toBeLessThan(12)
        expect(Math.abs(cur.zoom - prev.zoom)).toBeLessThan(0.5)
        expect(Math.abs(cur.pitch - prev.pitch)).toBeLessThan(8)
        expect(angleDeltaDeg(prev.bearing, cur.bearing)).toBeLessThan(20)
        if (cur.pitch > maxPitch) maxPitch = cur.pitch
        prev = cur
      }
      if (cameraStyle === 'flat') {
        expect(maxPitch).toBe(0)
      } else {
        expect(maxPitch).toBeCloseTo(45, 5)
      }
      const endCam = story.frameAt(story.durationMs).camera
      expect(endCam.pitch).toBe(0)
      expect(endCam.bearing).toBe(0)
    }
  })

  it('pops pins with overshoot capped at 1.15 and settles all pins to 1 on short days', () => {
    const story = buildStory(sampleTrip(30), flatOptions())!
    let sawOvershoot = false
    for (let ms = 0; ms <= story.durationMs; ms += 16) {
      const frame = story.frameAt(ms)
      for (const pin of frame.pins) {
        expect(pin.scale).toBeGreaterThanOrEqual(0)
        expect(pin.scale).toBeLessThanOrEqual(1.15)
        if (pin.scale > 1.001) sawOvershoot = true
      }
    }
    expect(sawOvershoot).toBe(true)

    for (const seg of story.segments) {
      if (seg.phase !== 'day' || seg.dayIndex === null) continue
      const frameAtDayEnd = story.frameAt(seg.endMs)
      const dayPins = frameAtDayEnd.pins.filter(p => p.dayIndex === seg.dayIndex)
      expect(dayPins).toHaveLength(2)
      expect(dayPins.every(p => p.scale === 1)).toBe(true)
    }
  })

  it('marks dashed days and reveals stop-only days 60 ms apart with no route line', () => {
    const story = buildStory(
      {
        title: 'Mixed',
        days: [
          makeDay(1, { pathKind: 'dashed' }),
          makeDay(2, {
            path: [],
            stops: [
              { id: 'a', name: 'A', lng: 76.0, lat: 27.0 },
              { id: 'b', name: 'B', lng: 76.05, lat: 27.02 },
              { id: 'c', name: 'C', lng: 76.1, lat: 27.05 },
            ],
          }),
        ],
      },
      flatOptions({ intro: false, outro: false }),
    )!

    const day1End = story.frameAt(3000)
    expect(day1End.routes).toHaveLength(1)
    expect(day1End.routes[0].dashed).toBe(true)

    const day2Start = 3000
    const glideMs = STORY_TIMING.maxGlideMs
    // Before glide ends: only day 1 pins exist
    expect(story.frameAt(day2Start + glideMs - 1).pins.filter(p => p.dayIndex === 1)).toHaveLength(0)
    // Right at glide end: pin A appears
    expect(story.frameAt(day2Start + glideMs + 1).pins.filter(p => p.dayIndex === 1).map(p => p.id)).toEqual(['a'])
    // After 60 ms: pin B appears
    expect(story.frameAt(day2Start + glideMs + 61).pins.filter(p => p.dayIndex === 1).map(p => p.id)).toEqual(['a', 'b'])
    // After 120 ms: pin C appears
    expect(story.frameAt(day2Start + glideMs + 121).pins.filter(p => p.dayIndex === 1).map(p => p.id)).toEqual([
      'a',
      'b',
      'c',
    ])
    // Still no route line for day 2
    expect(story.frameAt(6000).routes).toHaveLength(1)
    expect(story.frameAt(6000).routes[0].dayIndex).toBe(0)
  })

  it('caps follow zoom at 14 and takes the shortest turn across ±180 degrees', () => {
    const story = buildStory(
      {
        title: 'South wrap',
        days: [
          makeDay(1, {
            path: [
              [75, 26],
              [75.05, 25.5], // heading ~174°
              [74.95, 25.0], // heading ~-169°
            ],
            stops: [],
          }),
        ],
      },
      {
        cameraStyle: 'follow',
        fit: () => ({ center: [75, 25.5], zoom: 13.8 }),
        intro: false,
        outro: false,
      },
    )!

    for (let ms = 0; ms <= story.durationMs; ms += 33) {
      const cam = story.frameAt(ms).camera
      expect(cam.zoom).toBeLessThanOrEqual(14)
      if (ms >= STORY_TIMING.maxGlideMs && ms < STORY_TIMING.maxGlideMs + 1950) {
        // Must stay near south (±180°), never sweeping north through 0°.
        expect(Math.abs(cam.bearing)).toBeGreaterThan(130)
      }
    }
    expect(story.frameAt(STORY_TIMING.maxGlideMs + 500).camera.zoom).toBe(14)
  })

  const appearTimes = (path: LngLat[], stops: [string, LngLat][]): Record<string, number> => {
    const story = buildStory(
      {
        title: 'Pins',
        days: [makeDay(1, { path, stops: stops.map(([id, [lng, lat]]) => ({ id, name: id, lng, lat })) })],
      },
      flatOptions({ intro: false, outro: false }),
    )!
    const first: Record<string, number> = {}
    for (let ms = 0; ms <= story.durationMs; ms += 5) {
      for (const pin of story.frameAt(ms).pins) first[pin.id] ??= ms
    }
    return first
  }

  it('pops a pin when the line reaches its stop, not before', () => {
    const at = appearTimes(
      [[75, 26], [76, 26]],
      [['a', [75, 26]], ['half', [75.5, 26]], ['b', [76, 26]]],
    )
    expect(at.a).toBeCloseTo(560, -1)
    expect(at.half).toBeCloseTo(560 + 1950 / 2, -1)
    expect(at.b).toBeCloseTo(560 + 1950, -1)
  })

  it('reaches the last stop of a round trip at the end, with or without a stop between', () => {
    const loop: LngLat[] = [[75, 26], [75.5, 26], [75.5, 26.5], [75, 26.5], [75, 26]]
    const three = appearTimes(loop, [['start', [75, 26]], ['mid', [75.5, 26.5]], ['end', [75, 26]]])
    expect(three.start).toBeCloseTo(560, -1)
    expect(three.end).toBeCloseTo(2510, -1)
    expect(appearTimes(loop, [['start', [75, 26]], ['end', [75, 26]]]).end).toBeCloseTo(2510, -1)
  })

  it('keeps stop order on an out-and-back road', () => {
    const road: LngLat[] = [[75, 26], [75, 26.2], [75, 26.5], [75, 26.2], [75, 26]]
    const at = appearTimes(road, [
      ['outward', [75, 26.1]],
      ['turn', [75, 26.5]],
      ['back', [75, 26.2]],
      ['home', [75, 26]],
    ])
    expect(at.outward).toBeLessThan(at.turn)
    expect(at.turn).toBeLessThan(at.back)
    expect(at.back).toBeLessThan(at.home)
  })

  it('still places a stop listed out of route order where the line passes it', () => {
    const at = appearTimes(
      [[75, 26], [76, 26]],
      [['far', [75.75, 26]], ['near', [75.25, 26]], ['end', [76, 26]]],
    )
    expect(at.near).toBeLessThan(at.far)
  })

  it('shares frozen finished geometry between frames and leaves future days out', () => {
    const story = buildStory(sampleTrip(3), flatOptions({ intro: false, outro: false }))!
    const second = story.frameAt(5900)
    const third = story.frameAt(6100)
    expect(second.routes.map(r => r.dayIndex)).toEqual([0, 1])
    expect(second.pins.every(p => p.dayIndex <= 1)).toBe(true)
    expect(third.routes[0].coords).toBe(second.routes[0].coords)
    expect(Object.isFrozen(third.routes[0].coords)).toBe(true)
  })

  it('keeps the follow camera on the line tip while drawing', () => {
    const story = buildStory(sampleTrip(1), { cameraStyle: 'follow', fit: simpleFit })!
    for (const ms of [2500, 3000, 3500]) {
      const frame = story.frameAt(ms)
      expect(frame.camera.center).toEqual(frame.routes[0].tip)
    }
  })

  it('ignores a change to the options object after build', () => {
    const options: StoryOptions = { cameraStyle: 'follow', fit: simpleFit }
    const story = buildStory(sampleTrip(2), options)!
    const before = story.frameAt(3000)
    options.cameraStyle = 'flat'
    expect(story.frameAt(3000)).toEqual(before)
  })

  it('eases the drawing in and out instead of moving at a steady speed', () => {
    const story = buildStory(
      { title: 'Ease', days: [makeDay(1, { path: [[75, 26], [76, 26]], stops: [] })] },
      flatOptions({ intro: false, outro: false }),
    )!
    // A quarter of the way through the 1950 ms draw, cubic in-out has covered 1/16 of the road.
    expect(story.frameAt(560 + 1950 * 0.25).routes[0].tip![0]).toBeCloseTo(75.0625, 3)
  })

  it('finishes the last pin pop inside a short day', () => {
    const story = buildStory(sampleTrip(100), flatOptions({ intro: false, outro: false }))!
    const first = story.segments[0]
    const pins = story.frameAt(first.endMs - 1).pins
    expect(pins).toHaveLength(2)
    for (const pin of pins) expect(pin.scale).toBeCloseTo(1, 1)
  })

  it('gives no trip total when one day has no distance or drive time', () => {
    const story = buildStory(
      { title: 'Gap', days: [makeDay(1), makeDay(2, { km: null, driveMinutes: null })] },
      flatOptions(),
    )!
    const end = story.frameAt(story.durationMs).caption
    expect(end.km).toBeNull()
    expect(end.driveMinutes).toBeNull()
  })

  it('builds a day with a very long road path', () => {
    const path: LngLat[] = Array.from({ length: 200_000 }, (_, i) => [70 + i * 1e-5, 20])
    const story = buildStory({ title: 'Long', days: [makeDay(1, { path, stops: [] })] }, flatOptions())
    expect(story).not.toBeNull()
  })
})

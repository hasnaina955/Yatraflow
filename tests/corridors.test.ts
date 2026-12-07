// #1180: fast corridors speed up the engine only on listed plains highways.
// These pins prove three things: the cited reference times are met but never
// beaten, nothing outside a corridor changes (ghats, train, motorcycle, city
// hops, every golden leg), and the data stays inside its caps.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { legBetween, getAssumptions, groundAssumptions, originOf } from '../src/lib/engine'
import type { EngineAssumptions } from '../src/lib/engine'
import { corridorMultiplier, FAST_CORRIDORS, CORRIDOR_CAPS, CORRIDOR_MIN_LEG_KM } from '../src/lib/corridors'
import { haversineKm } from '../src/lib/geo'
import type { Trip } from '../src/data/types'

type Pt = { lat: number; lng: number }
const pt = (p: [number, number]): Pt => ({ lat: p[0], lng: p[1] })

/** The pre-#1180 leg formula, kept here as the "today" side of every pin. */
function plainMinutes(a: Pt, b: Pt, A: EngineAssumptions): number {
  const dist = haversineKm(a.lat, a.lng, b.lat, b.lng) * 1.25
  return (dist / A.avgSpeedKmph) * 60 + 10
}
function plainKm(a: Pt, b: Pt): number {
  return haversineKm(a.lat, a.lng, b.lat, b.lng) * 1.25
}

const carA = getAssumptions({ transportMode: 'car' })

describe('#1180 fast corridor data', () => {
  it('stays inside the caps, with a cited source and date on every entry', () => {
    expect(FAST_CORRIDORS.length).toBeGreaterThan(0)
    const ids = new Set<string>()
    for (const c of FAST_CORRIDORS) {
      expect(ids.has(c.id), `duplicate corridor id ${c.id}`).toBe(false)
      ids.add(c.id)
      expect(c.bufferKm).toBeGreaterThan(0)
      expect(c.bufferKm).toBeLessThanOrEqual(CORRIDOR_CAPS.bufferKm)
      expect(c.endRadiusKm).toBeGreaterThan(0)
      expect(c.endRadiusKm).toBeLessThanOrEqual(CORRIDOR_CAPS.endRadiusKm)
      expect(c.speedMultiplier).toBeGreaterThan(1)
      expect(c.speedMultiplier).toBeLessThanOrEqual(CORRIDOR_CAPS.speedMultiplier)
      expect(c.path.length).toBeGreaterThanOrEqual(2)
      expect(c.reference.source.trim().length).toBeGreaterThan(10)
      expect(c.reference.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(c.reference.minutes).toBeGreaterThan(0)
    }
  })
})

describe('#1180 reference pairs: at or above the cited time, never faster', () => {
  for (const c of FAST_CORRIDORS) {
    it(`${c.name} lands within +0 to +15 % of ${c.reference.minutes} min`, () => {
      const a = pt(c.reference.from)
      const b = pt(c.reference.to)
      expect(corridorMultiplier(a, b, 'car')).toBe(c.speedMultiplier)
      const leg = legBetween(a, b, carA)
      expect(leg.durationMinutes).toBeGreaterThanOrEqual(c.reference.minutes)
      expect(leg.durationMinutes).toBeLessThanOrEqual(c.reference.minutes * 1.15)
      // and it really is faster than today
      expect(leg.durationMinutes).toBeLessThan(plainMinutes(a, b, carA))
      // Every allowed mode stays at or above the cited car time: on a
      // corridor each mode rides at the car's speed.
      for (const mode of ['mixed', 'bus', 'taxi', 'rental'] as const) {
        const A = getAssumptions({ transportMode: mode })
        expect(
          legBetween(a, b, A).durationMinutes,
          `${c.id} ${mode}`,
        ).toBeGreaterThanOrEqual(c.reference.minutes)
      }
    })

    it(`${c.name} keeps distance, and so cost, exactly as today`, () => {
      const a = pt(c.reference.from)
      const b = pt(c.reference.to)
      const leg = legBetween(a, b, carA)
      expect(leg.distanceKm).toBeCloseTo(plainKm(a, b), 10)
      // Every transport cost in the engine is distance x the mode rate, so an
      // equal distance is an equal cost. Pin the rate product too.
      expect(leg.distanceKm * (carA.inrPerKm ?? 0)).toBeCloseTo(plainKm(a, b) * (carA.inrPerKm ?? 0), 10)
    })
  }
})

describe('#1180 central Delhi start', () => {
  it('central Delhi to Agra rides the Yamuna corridor', () => {
    const c = FAST_CORRIDORS.find(x => x.id === 'delhi-agra-yamuna-expressway')
    expect(c).toBeTruthy()
    const a: Pt = { lat: 28.6139, lng: 77.209 }
    const b: Pt = { lat: 27.1767, lng: 78.0081 }
    expect(corridorMultiplier(a, b, 'car')).toBe(c!.speedMultiplier)
    const leg = legBetween(a, b, carA)
    expect(leg.durationMinutes).toBeGreaterThanOrEqual(c!.reference.minutes)
    expect(leg.durationMinutes).toBeLessThan(plainMinutes(a, b, carA))
  })
})

describe('#1180 NCR start through the Delhi end', () => {
  it('Gurgaon to Agra by car stays at least 200 min', () => {
    const a: Pt = { lat: 28.4595, lng: 77.0266 }
    const b: Pt = { lat: 27.1767, lng: 78.0081 }
    // Matches through the Delhi end radius; real drive is about 3.5-4 h.
    expect(legBetween(a, b, carA).durationMinutes).toBeGreaterThanOrEqual(200)
  })
})

describe('#1180 negatives keep today’s speed', () => {
  const delhi: Pt = { lat: 28.6139, lng: 77.209 }
  const delhiAway: [string, Pt][] = [
    ['Dehradun', { lat: 30.3165, lng: 78.0322 }],
    ['Shimla', { lat: 31.1048, lng: 77.1734 }],
    ['Chandigarh', { lat: 30.7333, lng: 76.7794 }],
    ['Meerut', { lat: 28.9845, lng: 77.7064 }],
    ['Haridwar', { lat: 29.9457, lng: 78.1642 }],
  ]
  for (const [name, b] of delhiAway) {
    it(`Delhi to ${name} is unchanged`, () => {
      expect(corridorMultiplier(delhi, b, 'car')).toBe(1)
      expect(legBetween(delhi, b, carA).durationMinutes).toBe(plainMinutes(delhi, b, carA))
    })
  }

  const ncrShort: [string, Pt, Pt][] = [
    ['Delhi to Noida', { lat: 28.6139, lng: 77.209 }, { lat: 28.5355, lng: 77.391 }],
    ['Delhi to Ghaziabad', { lat: 28.6139, lng: 77.209 }, { lat: 28.6692, lng: 77.4538 }],
    ['Delhi to Faridabad', { lat: 28.6139, lng: 77.209 }, { lat: 28.4089, lng: 77.3178 }],
    ['Ghaziabad to Gurgaon', { lat: 28.6692, lng: 77.4538 }, { lat: 28.4595, lng: 77.0266 }],
  ]
  for (const [name, a, b] of ncrShort) {
    it(`${name} is unchanged`, () => {
      expect(corridorMultiplier(a, b, 'car')).toBe(1)
      expect(legBetween(a, b, carA).durationMinutes).toBe(plainMinutes(a, b, carA))
    })
  }

  const ghats: [string, Pt, Pt][] = [
    ['Mysuru to Ooty', { lat: 12.2958, lng: 76.6394 }, { lat: 11.4102, lng: 76.695 }],
    ['Manali to Leh', { lat: 32.2396, lng: 77.1887 }, { lat: 34.1526, lng: 77.5771 }],
    ['Kochi to Munnar', { lat: 9.9312, lng: 76.2673 }, { lat: 10.0889, lng: 77.0595 }],
    ['Guwahati to Shillong', { lat: 26.1445, lng: 91.7362 }, { lat: 25.5788, lng: 91.8933 }],
    ['Kalka to Shimla', { lat: 30.8398, lng: 76.9405 }, { lat: 31.1048, lng: 77.1734 }],
  ]
  for (const [name, a, b] of ghats) {
    it(`${name} is unchanged`, () => {
      expect(corridorMultiplier(a, b, 'car')).toBe(1)
      expect(legBetween(a, b, carA).durationMinutes).toBe(plainMinutes(a, b, carA))
    })
  }

  it('train is never sped up, even on a corridor', () => {
    const c = FAST_CORRIDORS[0]
    const a = pt(c.reference.from)
    const b = pt(c.reference.to)
    const trainA = getAssumptions({ transportMode: 'train' })
    expect(corridorMultiplier(a, b, 'train')).toBe(1)
    expect(legBetween(a, b, trainA).durationMinutes).toBe(plainMinutes(a, b, trainA))
  })

  it('motorcycle is unchanged on a corridor that bans two-wheelers', () => {
    const c = FAST_CORRIDORS.find(x => !x.twoWheelers)
    expect(c).toBeTruthy()
    const a = pt(c!.reference.from)
    const b = pt(c!.reference.to)
    const bikeA = getAssumptions({ transportMode: 'motorcycle' })
    expect(corridorMultiplier(a, b, 'motorcycle')).toBe(1)
    expect(legBetween(a, b, bikeA).durationMinutes).toBe(plainMinutes(a, b, bikeA))
  })

  it('in-city Delhi and Agra hops are unchanged', () => {
    const hops: [Pt, Pt][] = [
      [{ lat: 28.6139, lng: 77.209 }, { lat: 28.5562, lng: 77.1 }],
      [{ lat: 27.1767, lng: 78.0081 }, { lat: 27.1751, lng: 78.0421 }],
    ]
    for (const [a, b] of hops) {
      expect(haversineKm(a.lat, a.lng, b.lat, b.lng)).toBeLessThan(CORRIDOR_MIN_LEG_KM)
      expect(corridorMultiplier(a, b, 'car')).toBe(1)
      expect(legBetween(a, b, carA).durationMinutes).toBe(plainMinutes(a, b, carA))
    }
  })

  it('a flight’s ground transfer rides as a car, so it may use a corridor', () => {
    const c = FAST_CORRIDORS[0]
    const a = pt(c.reference.from)
    const b = pt(c.reference.to)
    const ground = groundAssumptions({ transportMode: 'flight' })
    expect(ground.mode).toBe('car')
    expect(legBetween(a, b, ground).durationMinutes).toBe(legBetween(a, b, carA).durationMinutes)
  })
})

describe('#1180 golden itineraries: no corridor match means exactly today', () => {
  const DIR = 'docs/examples/itineraries'
  const files = readdirSync(DIR).filter(f => f.endsWith('.golden.json'))
  for (const file of files) {
    it(file, () => {
      const raw = JSON.parse(readFileSync(join(DIR, file), 'utf8')) as { trip: Record<string, unknown> }
      const trip = {
        ...raw.trip,
        id: raw.trip.id ?? `golden:${file}`,
        createdAt: raw.trip.createdAt ?? 0,
        updatedAt: raw.trip.updatedAt ?? 0,
        members: raw.trip.members ?? [],
        fixedCommitments: raw.trip.fixedCommitments ?? [],
        expenses: raw.trip.expenses ?? [],
      } as Trip
      const A = getAssumptions(trip)
      let checked = 0
      for (const day of trip.days) {
        const origin = originOf(trip, day.index)
        const stops = [...day.stops].filter(s => s.status !== 'rejected').sort((x, y) => x.orderInDay - y.orderInDay)
        const chain: Pt[] = [origin, ...stops.map(s => ({ lat: s.lat, lng: s.lng }))]
        for (let i = 1; i < chain.length; i++) {
          const a = chain[i - 1]
          const b = chain[i]
          if (haversineKm(a.lat, a.lng, b.lat, b.lng) < 0.5) continue
          if (corridorMultiplier(a, b, trip.transportMode) !== 1) continue
          checked++
          expect(
            legBetween(a, b, A).durationMinutes,
            `${file} day ${day.index + 1} leg ${i}`,
          ).toBe(plainMinutes(a, b, A))
        }
      }
      expect(checked).toBeGreaterThan(0)
    })
  }
})

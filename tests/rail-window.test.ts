import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { FixedCommitment } from '../src/data/types'
import { colourList, speck } from '../src/lib/art/railArt'
import { railRides, railSky } from '../src/lib/railWindow'

const stop = (id: string, title: string, extra: { status?: string; auto?: boolean } = {}) => ({ id, title, status: 'confirmed', ...extra })
const train = (extra: Partial<FixedCommitment> = {}): FixedCommitment => ({
  id: 'fc', title: 'Vrinda Express', type: 'train-departure', dayIndex: 0, time: '19:45', ...extra,
})
const DAY = [stop('a', 'Fort Kochi'), stop('b', 'Ernakulam Jn'), stop('c', 'Alappuzha')]

describe('where a train window goes', () => {
  it('sits after the stop the departure is linked to', () => {
    const rides = railRides(DAY, [train({ stopId: 'b' })])
    expect([...rides.keys()]).toEqual(['b'])
    expect(rides.get('b')![0]).toMatchObject({ from: 'Ernakulam Jn', next: 'Alappuzha', time: '19:45', sky: 'night' })
  })

  it('goes to the end of the day when no stop is linked, and names no station', () => {
    for (const stopId of [undefined, 'gone']) {
      expect(railRides(DAY, [train({ stopId })]).get(null)![0]).toMatchObject({ from: null, next: null })
    }
  })

  it('passes over a rejected stop', () => {
    const day = [stop('b', 'Ernakulam Jn'), stop('x', 'Dropped', { status: 'rejected' }), stop('c', 'Alappuzha')]
    expect(railRides(day, [train({ stopId: 'b' })]).get('b')![0].next).toBe('Alappuzha')
    expect(railRides(day, [train({ stopId: 'x' })]).has(null)).toBe(true)
  })

  it('has no window for another kind of commitment or for a broken clock', () => {
    expect(railRides(DAY, [train({ type: 'flight-departure' }), train({ time: '25:99' })]).size).toBe(0)
  })

  it('puts two trains in the order they leave', () => {
    const rides = railRides(DAY, [train({ id: 'late', time: '21:00' }), train({ id: 'early', time: '08:10' })])
    expect(rides.get(null)!.map(ride => ride.id)).toEqual(['early', 'late'])
  })
})

describe('how a train window looks', () => {
  it('takes its sky from the hour the train leaves', () => {
    expect(['04:59', '05:00', '06:59', '07:00', '16:59', '17:00', '18:59', '19:00'].map(railSky))
      .toEqual(['night', 'dusk', 'dusk', 'day', 'day', 'dusk', 'dusk', 'night'])
  })

  it('reads its colours from the stylesheet and repeats its noise', () => {
    expect(colourList(' #0D8D82, #2EB1A6')).toEqual(['#0D8D82', '#2EB1A6'])
    expect(colourList('none')).toEqual([])
    expect(speck(3, 4)).toBe(speck(3, 4))
  })
})

describe('the train row', () => {
  const css = readFileSync('src/styles/pages/workspace-timeline.css', 'utf8')
  const section = readFileSync('src/pages/trip/timeline/DaySection.tsx', 'utf8')

  it('moves only on screen and stays still for reduced motion', () => {
    expect(css.match(/animation: rail-run [\d.]+s linear infinite paused/g)).toHaveLength(6)
    expect(css).toMatch(/\.is-moving > \.rail-run \{ animation-play-state: running; \}/)
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s+\.rail-run \{ animation: none; \}/)
  })

  it('never states an arrival', () => {
    const row = section.slice(section.indexOf('function RailRow'), section.indexOf('/** Stop options for a commitment link'))
    expect(row).not.toMatch(/arriv(e|es|al)\s/i)
  })
})

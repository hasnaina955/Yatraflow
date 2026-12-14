// ============ The time echo shows only when the clocks differ (#1236) ============
// Node env. A native time input follows the clock of the device. The echo used
// to show always, so it repeated the value when the device and the app shared
// one clock. The hook is read through a server render, as tests/timefmt does.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { clockDiffers, deviceHourCycle, setTimeFormat, setDeviceClockForTests } from '../src/lib/timefmt'
import { TimeEcho } from '../src/components/TimeEcho'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const stopEditor = read('../src/components/StopEditor.tsx')
const travelPanel = read('../src/pages/trip/timeline/TravelPanel.tsx')
const createTrip = read('../src/pages/CreateTrip.tsx')

function echo(hm: string | undefined) {
  return renderToString(createElement(TimeEcho, { hm }))
}

describe('deviceHourCycle reads the clock of a locale', () => {
  it('reads a 12h clock and a 24h clock', () => {
    expect(deviceHourCycle('en-US')).toBe('h12')
    expect(deviceHourCycle('en-IN')).toBe('h12')
    expect(deviceHourCycle('en-GB')).toBe('h24')
    expect(deviceHourCycle('de-DE')).toBe('h24')
  })

  it('reads a locale that asks for another clock by its extension', () => {
    expect(deviceHourCycle('en-US-u-hc-h23')).toBe('h24')
    expect(deviceHourCycle('en-GB-u-hc-h12')).toBe('h12')
  })
})

describe('clockDiffers says whether the echo adds information', () => {
  it('is false when the device and the app share one clock', () => {
    expect(clockDiffers('h12', '12h')).toBe(false)
    expect(clockDiffers('h24', '24h')).toBe(false)
  })

  it('is true when the clocks differ, in both directions', () => {
    expect(clockDiffers('h24', '12h')).toBe(true)
    expect(clockDiffers('h12', '24h')).toBe(true)
  })

  it('is true for an unknown device clock, so the echo shows', () => {
    expect(clockDiffers(null, '12h')).toBe(true)
    expect(clockDiffers(null, '24h')).toBe(true)
  })
})

describe('the echo renders only when the clocks differ', () => {
  beforeEach(() => { setTimeFormat('12h'); setDeviceClockForTests('h12') })
  afterEach(() => { setTimeFormat('12h'); setDeviceClockForTests(undefined) })

  it('renders nothing when the device is 12h and the app is 12h', () => {
    expect(echo('18:30')).toBe('')
  })

  it('renders nothing when the device is 24h and the app is 24h', () => {
    setTimeFormat('24h')
    setDeviceClockForTests('h24')
    expect(echo('18:30')).toBe('')
  })

  it('shows the time in the clock of the app when the device is 24h', () => {
    setDeviceClockForTests('h24')
    expect(echo('18:30')).toBe('<span class="time-preview">Shows as <!-- -->6:30 PM</span>')
  })

  it('shows the time in the clock of the app when the app is 24h', () => {
    setTimeFormat('24h')
    setDeviceClockForTests('h12')
    expect(echo('09:05')).toBe('<span class="time-preview">Shows as <!-- -->09:05</span>')
  })

  it('shows the echo when the clock of the device is unknown', () => {
    setDeviceClockForTests(null)
    expect(echo('18:30')).toContain('Shows as')
  })

  it('renders nothing for an empty time, whatever the clocks are', () => {
    setDeviceClockForTests('h24')
    expect(echo('')).toBe('')
    expect(echo(undefined)).toBe('')
  })

  it('adds the classes of the caller after its own', () => {
    setDeviceClockForTests('h24')
    expect(renderToString(createElement(TimeEcho, { hm: '08:00', className: 'small muted' })))
      .toBe('<span class="time-preview small muted">Shows as <!-- -->8:00 AM</span>')
  })
})

describe('the three time inputs share the echo component', () => {
  it('the stop editor, the travel panel and the create flow render TimeEcho', () => {
    for (const [name, src, n] of [
      ['StopEditor', stopEditor, 2], ['TravelPanel', travelPanel, 1], ['CreateTrip', createTrip, 1],
    ] as const) {
      expect(src.match(/<TimeEcho hm=\{/g), name).toHaveLength(n)
    }
  })

  it('no call site writes the old "= time" echo', () => {
    for (const src of [stopEditor, travelPanel, createTrip]) {
      expect(src).not.toMatch(/className="time-preview[^"]*">= \{formatHM\(/)
    }
  })

  it('the departure row wraps, so the echo never squeezes the input', () => {
    const css = read('../src/styles/legacy/02-select-and-print.css')
    expect(css).toContain('.tps-dep { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; }')
  })
})

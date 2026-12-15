import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountDeck } from '../src/landingV4/deck.js'

// Exercise the actual animation driver against a deterministic frame queue.
// The test fails if a stationary deck still asks the browser for work.
function mount(reduced = false) {
  const viewport = new EventTarget()
  const doc = Object.assign(new EventTarget(), {
    hidden: false, documentElement: { scrollHeight: 4800 }, fonts: { ready: Promise.resolve() },
  })
  const media = Object.assign(new EventTarget(), { matches: reduced })
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0, now = 0
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++id, fn)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  vi.stubGlobal('window', viewport)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('innerWidth', 1200)
  vi.stubGlobal('innerHeight', 900)
  vi.stubGlobal('scrollY', 0)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '', top: '0' }))
  vi.stubGlobal('matchMedia', () => media)
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {} })

  function element() {
    const classes = new Set<string>()
    const properties = new Map<string, number>()
    return {
      offsetWidth: 1000, offsetHeight: 740, offsetTop: 0, textContent: '',
      classList: {
        contains: (key: string) => classes.has(key),
        remove: (key: string) => classes.delete(key),
        toggle: (key: string, on: boolean) => on ? classes.add(key) : classes.delete(key),
      },
      properties,
      style: { setProperty: (key: string, value: number) => properties.set(key, value) },
      dataset: {}, getBoundingClientRect: () => ({ top: -scrollY }),
      querySelector: element, setAttribute: vi.fn(), animate: vi.fn(), onclick: () => {},
      setPointerCapture: () => {}, onpointerdown: (_e: object) => {}, onpointermove: (_e: object) => {},
      onpointercancel: () => {}, onpointerup: (_e: object) => {},
      getTotalLength: vi.fn(() => 180), getPointAtLength: (x: number) => ({ x, y: 1 }),
    }
  }
  const parts = new Map<string, ReturnType<typeof element>[]>()
  function all(selector: string) {
    if (!parts.has(selector)) {
      const count = ['.photo', '.day', '.print', '.tape', '.heart', '.bubble'].includes(selector) ? 4
        : selector === '.choice' ? 2 : selector.startsWith('a[') || selector === '.particle' ? 0 : 1
      parts.set(selector, Array.from({ length: count }, element))
    }
    return parts.get(selector)!
  }
  const one = (key: string) => all(key)[0]
  one('#sample').offsetTop = 1200
  one('.intro').offsetHeight = 80
  one('#details').offsetHeight = 210
  const root = { querySelector: one, querySelectorAll: all, dataset: {}, getAnimations: () => [] }
  const destroy = mountDeck(root as unknown as HTMLElement, vi.fn())
  function settle() {
    let count = 0
    while (frames.size && count < 120) {
      const batch = [...frames.values()]
      frames.clear()
      now += 17
      batch.forEach(fn => fn(now))
      count++
    }
    expect(frames.size).toBe(0)
    return count
  }
  return { settle, destroy, doc, viewport, one, all, frames }
}

afterEach(() => vi.unstubAllGlobals())

describe('landing trip deck', () => {
  it('sleeps after the intro, mouse movement, a swipe, scroll, and pause or resume', () => {
    const { settle, destroy, doc, viewport, one, all } = mount()
    try {
      expect(settle()).toBeGreaterThan(1)
      expect(one('.stage').classList.contains('floating')).toBe(true)
      const route = one('#air').getTotalLength
      expect(route).toHaveBeenCalledOnce()
      viewport.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 80, clientY: 250 }))
      expect(settle()).toBeGreaterThan(1)
      doc.dispatchEvent(new Event('pointerleave'))
      expect(settle()).toBeGreaterThan(1)
      const card = all('.photo')[1]
      const event = { pointerId: 7, clientX: 350, clientY: 250, button: 0, isPrimary: true }
      card.onpointerdown(event)
      card.onpointermove({ ...event, clientX: 220 })
      card.onpointerup(event)
      expect(settle()).toBeGreaterThan(1)
      expect(one('#caption').textContent).toBe('Thekkady, Kerala')
      expect(one('.bubble').properties.get('--bubble-opacity')).toBe(1)
      viewport.dispatchEvent(new Event('resize'))
      settle()
      expect(route).toHaveBeenCalledOnce()
      one('#motion').onclick()
      expect(settle()).toBe(1)
      expect(one('.stage').classList.contains('floating')).toBe(false)
      one('#motion').onclick()
      expect(settle()).toBe(1)
      expect(one('.stage').classList.contains('floating')).toBe(true)
      vi.stubGlobal('scrollY', 1400)
      viewport.dispatchEvent(new Event('scroll'))
      expect(settle()).toBeGreaterThan(1)
      expect(one('.stage').classList.contains('ready')).toBe(true)
      expect(route).toHaveBeenCalledTimes(2)
      vi.stubGlobal('scrollY', 2000)
      viewport.dispatchEvent(new Event('scroll'))
      expect(settle()).toBe(0)
    } finally {
      destroy()
    }
  })

  it('avoids the intro for reduced motion and cancels hidden or unmounted work', () => {
    const { settle, destroy, doc, one, frames } = mount(true)
    try {
      expect(settle()).toBe(1)
      expect(one('.stage').classList.contains('floating')).toBe(false)
      one('#next').onclick()
      expect(frames.size).toBe(1)
      doc.hidden = true
      doc.dispatchEvent(new Event('visibilitychange'))
      expect(settle()).toBe(0)
      doc.hidden = false
      doc.dispatchEvent(new Event('visibilitychange'))
      expect(settle()).toBe(1)
      one('#next').onclick()
    } finally {
      destroy()
    }
    expect(frames.size).toBe(0)
  })
})

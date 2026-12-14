import { afterEach, describe, expect, it, vi } from 'vitest'
import { afterDayLayout, isReadingKey, watchDayInteraction } from '../src/lib/dayLanding'

function layout() {
  const viewport = Object.assign(new EventTarget(), { scrollY: 0 })
  vi.stubGlobal('window', viewport)
  let pending: (() => void) | undefined
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { pending = callback; return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => { pending = undefined })
  const box = { top: 0, height: 0 }
  const card = { isConnected: true, getBoundingClientRect: () => box }
  const land = vi.fn()
  const cancel = afterDayLayout(card as unknown as HTMLElement, land)
  function frame(top: number, height: number) {
    Object.assign(box, { top, height })
    const callback = pending
    pending = undefined
    callback?.()
  }
  return { viewport, card, frame, cancel, land }
}

afterEach(() => vi.unstubAllGlobals())

describe('Timeline day navigation', () => {
  it('waits for the old day to fold and for the new day to grow before scrolling once', () => {
    const { frame, land, viewport } = layout()
    frame(850, 100)
    frame(690, 450)
    frame(410, 550)
    frame(410, 750)
    frame(410, 950)
    frame(410, 1150)
    expect(land).not.toHaveBeenCalled()
    viewport.scrollY = 210
    for (let i = 0; i < 5; i++) frame(200, 1150)
    expect(land).toHaveBeenCalledOnce()
  })

  it('lands as soon as two successive measurements agree', () => {
    const { frame, land } = layout()
    frame(200, 900)
    expect(land).not.toHaveBeenCalled()
    frame(200, 900)
    expect(land).toHaveBeenCalledOnce()
  })

  it.each(['pointerdown', 'touchstart', 'wheel', 'keydown'])('respects user navigation via %s', type => {
    const { viewport, frame, land } = layout()
    frame(200, 900)
    viewport.dispatchEvent(new Event(type))
    for (let i = 0; i < 5; i++) frame(200, 900)
    expect(land).not.toHaveBeenCalled()
  })

  it('leaves focus on a stop menu that opened before the next layout sample', () => {
    const { viewport, frame, land } = layout()
    class Control {
      closest(selector: string) { return selector === '.day-section' ? this : null }
      matches() { return false }
    }
    vi.stubGlobal('Element', Control)
    frame(200, 900)
    viewport.dispatchEvent(Object.defineProperty(new Event('focusin'), 'target', { value: new Control() }))
    frame(200, 900)
    expect(land).not.toHaveBeenCalled()
  })

  it('keeps the intended jump when a fold returns focus to the disclosure', () => {
    const { viewport, frame, land } = layout()
    class Disclosure {
      closest() { return this }
      matches(selector: string) { return selector === '.day-collapse' }
    }
    vi.stubGlobal('Element', Disclosure)
    frame(200, 900)
    viewport.dispatchEvent(Object.defineProperty(new Event('focusin'), 'target', { value: new Disclosure() }))
    frame(200, 900)
    expect(land).toHaveBeenCalledOnce()
  })

  it('removes the interaction listeners when a pending stop jump ends', () => {
    const viewport = new EventTarget()
    vi.stubGlobal('window', viewport)
    const cancel = vi.fn()
    const unsubscribe = watchDayInteraction(cancel)
    unsubscribe()
    viewport.dispatchEvent(new Event('pointerdown'))
    expect(cancel).not.toHaveBeenCalled()
  })

  it('releases the ribbon for keyboard scrolling and preserves an explicit selection on Enter', () => {
    for (const key of ['PageDown', 'PageUp', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab', ' ']) {
      expect(isReadingKey(key)).toBe(true)
    }
    for (const key of ['Enter', 'Escape', 'Control', 'Shift']) expect(isReadingKey(key)).toBe(false)
  })

  it('does not focus a detached or superseded day', () => {
    const first = layout()
    first.cancel()
    const second = layout()
    second.card.isConnected = false
    for (const { frame, land } of [first, second]) {
      for (let i = 0; i < 5; i++) frame(0, 500)
      expect(land).not.toHaveBeenCalled()
    }
  })
})
